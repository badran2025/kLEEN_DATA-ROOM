/**
 * Document byte mirror.
 *
 * Every Drive file is addressed in fixed-size chunks. A chunk is looked up in
 * (1) this instance's memory, then (2) Netlify Blobs (persistent, shared by
 * all instances, same region as the functions), and only then (3) fetched
 * from Google Drive with an HTTP Range request and written back to (1) and (2).
 *
 * So the first person who opens a file pays the Drive download once; after
 * that every open — by anyone, on any instance — is served from Blobs.
 * Chunks are keyed by the file's Drive modified time, so an edited file is
 * fetched again automatically.
 */
import { createHash } from "node:crypto";
import { driveDownloadRange, driveDownloadStream, driveExport, driveJson, getDriveAuth, type DriveProjectAuth } from "./google-drive-rest";

export const CHUNK_SIZE = 2 * 1024 * 1024;
const MEMORY_CAP_BYTES = 160 * 1024 * 1024;
let DRIVE_TIMEOUT_MS = 15_000;

export interface MirrorNode {
  driveFileId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  driveModifiedAt: string;
  dotIndex: string;
  category: string;
  pageCount: number;
  demoContentText: string | null;
}

/** Builds a MirrorNode from a drive_nodes row (as returned by plain()). */
export function toMirrorNode(row: Record<string, unknown>): MirrorNode {
  return {
    driveFileId: String(row.driveFileId),
    name: String(row.name),
    mimeType: String(row.mimeType || ""),
    sizeBytes: Number(row.sizeBytes || 0),
    driveModifiedAt: String(row.driveModifiedAt || ""),
    dotIndex: String(row.dotIndex || ""),
    category: String(row.category || ""),
    pageCount: Number(row.pageCount || 4),
    demoContentText: row.demoContentText ? String(row.demoContentText) : null,
  };
}

export interface FileInfo {
  size: number;
  contentType: string;
  /** Google Docs/Sheets/Slides are served as a PDF export, not chunked from Drive. */
  exported: boolean;
}

const GOOGLE_NATIVE_PREFIX = "application/vnd.google-apps.";

export function isGoogleNative(mimeType: string) {
  return mimeType.startsWith(GOOGLE_NATIVE_PREFIX);
}

export function isDemoNode(project: DriveProjectAuth, node: Pick<MirrorNode, "driveFileId">) {
  return project.driveAuthMode === "demo" || node.driveFileId.startsWith("demo-");
}

// ---------------------------------------------------------------- memory LRU
const memory = new Map<string, Buffer>();
let memoryBytes = 0;

function memGet(key: string): Buffer | undefined {
  const hit = memory.get(key);
  if (hit) {
    memory.delete(key);
    memory.set(key, hit);
  }
  return hit;
}

function memSet(key: string, value: Buffer) {
  const old = memory.get(key);
  if (old) memoryBytes -= old.length;
  memory.set(key, value);
  memoryBytes += value.length;
  for (const [k, v] of memory) {
    if (memoryBytes <= MEMORY_CAP_BYTES) break;
    memory.delete(k);
    memoryBytes -= v.length;
  }
}

// ------------------------------------------------------------ Netlify Blobs
type BlobStore = {
  get(key: string, opts: { type: "arrayBuffer" }): Promise<ArrayBuffer | null>;
  set(key: string, value: ArrayBuffer | Blob, opts?: { metadata?: Record<string, unknown> }): Promise<unknown>;
  getMetadata(key: string): Promise<{ metadata: Record<string, unknown> } | null>;
  list(opts: { prefix: string }): Promise<{ blobs: Array<{ key: string }> }>;
  delete(key: string): Promise<void>;
};
let storePromise: Promise<BlobStore | null> | null = null;

// Netlify Blobs is an optimisation and must never hold up a document. The
// client library retries failed calls 5 times with 5 s pauses, so every call
// is raced against a short timeout, and after a failure the mirror stops
// using Blobs on this instance for a while (Drive is used directly).
let BLOB_READ_TIMEOUT_MS = 2_500;
let BLOB_WRITE_TIMEOUT_MS = 4_000;
const BLOB_BACKOFF_MS = 10 * 60 * 1000;
let blobsDisabledUntil = 0;
let blobFailureLogged = false;
let backgroundMode = false;

/**
 * Called by the background mirror job: there is no user waiting, so Drive and
 * Blobs calls get generous timeouts and a Blobs error is reported to the job
 * instead of switching Blobs off.
 */
export function enableBackgroundMode() {
  backgroundMode = true;
  DRIVE_TIMEOUT_MS = 5 * 60 * 1000;
  BLOB_READ_TIMEOUT_MS = 20_000;
  BLOB_WRITE_TIMEOUT_MS = 60_000;
}

function blobFailed(op: string, reason: unknown) {
  if (backgroundMode) throw reason instanceof Error ? reason : new Error(`Netlify Blobs ${op} failed`);
  blobsDisabledUntil = Date.now() + BLOB_BACKOFF_MS;
  if (!blobFailureLogged) {
    blobFailureLogged = true;
    console.error(`[mirror] Netlify Blobs ${op} failed; using Google Drive directly for ${BLOB_BACKOFF_MS / 60000} min:`, reason);
  }
}

/** fetch for the Blobs client: per-request timeout, and logs the first error status. */
const blobFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, { ...init, signal: AbortSignal.timeout(BLOB_WRITE_TIMEOUT_MS) });
  if (!res.ok && res.status !== 404 && !blobFailureLogged) {
    console.error(`[mirror] Netlify Blobs HTTP ${res.status} ${res.statusText}`);
  }
  return res;
};

function blobStore(): Promise<BlobStore | null> {
  if (Date.now() < blobsDisabledUntil) return Promise.resolve(null);
  if (!storePromise) {
    storePromise = (async () => {
      try {
        const { getStore } = await import("@netlify/blobs");
        return getStore({ name: "kleen-drive-mirror", fetch: blobFetch }) as unknown as BlobStore;
      } catch (err) {
        // Not running on Netlify (local dev), or Blobs not configured: memory cache only.
        if (process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT) blobFailed("setup", err);
        return null;
      }
    })();
  }
  return storePromise;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

export async function blobGet(key: string): Promise<Buffer | null> {
  const store = await blobStore();
  if (!store) return null;
  try {
    const ab = await withTimeout(store.get(key, { type: "arrayBuffer" }), BLOB_READ_TIMEOUT_MS);
    return ab ? Buffer.from(ab) : null;
  } catch (err) {
    blobFailed("read", err);
    return null;
  }
}

export async function blobHas(key: string): Promise<boolean> {
  const store = await blobStore();
  if (!store) return false;
  try {
    return (await withTimeout(store.getMetadata(key), BLOB_READ_TIMEOUT_MS)) !== null;
  } catch (err) {
    blobFailed("metadata", err);
    return false;
  }
}

export async function blobSet(key: string, value: Buffer, metadata?: Record<string, unknown>) {
  const store = await blobStore();
  if (!store) return;
  try {
    const ab = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
    await withTimeout(store.set(key, ab, metadata ? { metadata } : undefined), BLOB_WRITE_TIMEOUT_MS);
  } catch (err) {
    blobFailed("write", err);
  }
}

// ------------------------------------------------------------------- keys
function versionTag(node: MirrorNode) {
  return createHash("sha1").update(`${node.driveModifiedAt}|${node.sizeBytes}`).digest("hex").slice(0, 12);
}

export function baseKey(node: MirrorNode) {
  return `v1/${node.driveFileId}/${versionTag(node)}`;
}

// --------------------------------------------------------------- sources
const inflight = new Map<string, Promise<Buffer>>();

function once(key: string, job: () => Promise<Buffer>): Promise<Buffer> {
  const running = inflight.get(key);
  if (running) return running;
  const p = job().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

function devFilesDir(): string | null {
  // Local testing only: serve files from a folder instead of Google Drive.
  if (process.env.NODE_ENV === "production" && !process.env.KLEEN_ALLOW_DEV_FILES) return null;
  return process.env.KLEEN_DEV_FILES_DIR || null;
}

async function readDevFile(node: MirrorNode): Promise<Buffer | null> {
  const dir = devFilesDir();
  if (!dir) return null;
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  return readFile(path.join(dir, path.basename(node.driveFileId))).catch(() => null);
}

/** Whole-file sources that are not chunked from Drive: demo PDFs, Google exports, dev files. */
async function wholeFile(project: DriveProjectAuth, node: MirrorNode): Promise<{ buf: Buffer; contentType: string } | null> {
  if (isDemoNode(project, node)) {
    const key = `${baseKey(node)}/demo.pdf`;
    const buf = await once(key, async () => {
      const hit = memGet(key);
      if (hit) return hit;
      const { generateDemoPdfBuffer } = await import("./pdf-utils");
      const out = await generateDemoPdfBuffer({
        title: node.name,
        dotIndex: node.dotIndex,
        category: node.category,
        sizeBytes: node.sizeBytes,
        pageCount: node.pageCount || 4,
        bodyText: node.demoContentText,
      });
      memSet(key, out);
      return out;
    });
    return { buf, contentType: "application/pdf" };
  }

  if (isGoogleNative(node.mimeType)) {
    const key = `${baseKey(node)}/export.pdf`;
    const buf = await once(key, async () => {
      const hit = memGet(key) || (await blobGet(key));
      if (hit) {
        memSet(key, hit);
        return hit;
      }
      const auth = await getDriveAuth(project);
      if (!auth) throw new Error("Google Drive credentials are missing.");
      const out = await driveExport(auth, node.driveFileId, "application/pdf", AbortSignal.timeout(DRIVE_TIMEOUT_MS));
      memSet(key, out);
      await blobSet(key, out);
      return out;
    });
    return { buf, contentType: "application/pdf" };
  }
  return null;
}

async function resolveSize(project: DriveProjectAuth, node: MirrorNode): Promise<number> {
  if (node.sizeBytes > 0) return node.sizeBytes;
  const key = `${baseKey(node)}/size`;
  const hit = memGet(key);
  if (hit) return Number(hit.toString());
  const auth = await getDriveAuth(project);
  if (!auth) throw new Error("Google Drive credentials are missing.");
  const meta = await driveJson<{ size?: string }>(auth, `/files/${encodeURIComponent(node.driveFileId)}`, {
    fields: "size",
    supportsAllDrives: true,
  });
  const size = Number(meta.size || 0);
  memSet(key, Buffer.from(String(size)));
  return size;
}

export async function getFileInfo(project: DriveProjectAuth, node: MirrorNode): Promise<FileInfo> {
  const whole = await wholeFile(project, node);
  if (whole) return { size: whole.buf.length, contentType: whole.contentType, exported: true };
  return {
    size: await resolveSize(project, node),
    contentType: node.mimeType || "application/octet-stream",
    exported: false,
  };
}

/** Returns chunk `index` of the file (CHUNK_SIZE bytes; the last one may be shorter). */
export async function getChunk(project: DriveProjectAuth, node: MirrorNode, index: number, size: number): Promise<Buffer> {
  const start = index * CHUNK_SIZE;
  if (start >= size) return Buffer.alloc(0);
  const end = Math.min(size, start + CHUNK_SIZE) - 1;

  const whole = await wholeFile(project, node);
  if (whole) return whole.buf.subarray(start, end + 1);

  const key = `${baseKey(node)}/c${index}`;
  return once(key, async () => {
    const mem = memGet(key);
    if (mem) return mem;
    const stored = await blobGet(key);
    if (stored) {
      memSet(key, stored);
      return stored;
    }
    const dev = await readDevFile(node);
    if (dev) {
      const part = dev.subarray(start, end + 1);
      memSet(key, part);
      await blobSet(key, part);
      return part;
    }
    const auth = await getDriveAuth(project);
    if (!auth) throw new Error("Google Drive credentials are missing.");
    let buf: Buffer;
    const t0 = Date.now();
    try {
      buf = await driveDownloadRange(auth, node.driveFileId, start, end, AbortSignal.timeout(DRIVE_TIMEOUT_MS));
    } catch (err) {
      const name = (err as Error)?.name;
      if (name === "TimeoutError" || name === "AbortError") {
        throw new Error("Google Drive took too long to respond. Please try again.");
      }
      throw err;
    }
    console.log(`[mirror] drive chunk ${index} of ${node.driveFileId}: ${buf.length} B in ${Date.now() - t0} ms (blobs: ${(await blobStore()) ? "on" : "off"})`);
    memSet(key, buf);
    await blobSet(key, buf);
    return buf;
  });
}

/** Reads bytes [start, end] (inclusive), assembling the needed chunks. */
export async function readRange(project: DriveProjectAuth, node: MirrorNode, size: number, start: number, end: number) {
  const first = Math.floor(start / CHUNK_SIZE);
  const last = Math.floor(end / CHUNK_SIZE);
  const parts = await Promise.all(
    Array.from({ length: last - first + 1 }, (_, i) => getChunk(project, node, first + i, size))
  );
  const joined = Buffer.concat(parts);
  const offset = start - first * CHUNK_SIZE;
  return joined.subarray(offset, offset + (end - start + 1));
}

/** Whole file as one buffer (downloads, watermarking). Uses the same chunk cache. */
export async function readWholeFile(project: DriveProjectAuth, node: MirrorNode): Promise<{ buffer: Buffer; contentType: string }> {
  const whole = await wholeFile(project, node);
  if (whole) return { buffer: whole.buf, contentType: whole.contentType };
  const size = await resolveSize(project, node);
  if (size === 0) return { buffer: Buffer.alloc(0), contentType: node.mimeType };
  return { buffer: await readRange(project, node, size, 0, size - 1), contentType: node.mimeType || "application/octet-stream" };
}

/**
 * Pre-fetches the file into the mirror within a time budget. Returns true when
 * every chunk is cached. Safe to call repeatedly: finished chunks are skipped.
 */
export async function warmFile(project: DriveProjectAuth, node: MirrorNode, budgetMs = 10_000): Promise<boolean> {
  const deadline = Date.now() + budgetMs;
  const info = await getFileInfo(project, node);
  if (info.exported) return true;
  const count = Math.ceil(info.size / CHUNK_SIZE);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (next < count && Date.now() < deadline) {
      const i = next++;
      try {
        const key = `${baseKey(node)}/c${i}`;
        if (memory.has(key) || (await blobHas(key))) continue;
        await getChunk(project, node, i, info.size);
      } catch {
        failed = true;
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return !failed && next >= count;
}

/**
 * Copies the whole file into the mirror with one streaming Drive download
 * (no per-chunk round trips), resuming after any chunks already stored.
 * Used by the background mirror job; returns immediately when the file is
 * already complete. Demo files need no copy.
 */
export async function mirrorFile(
  project: DriveProjectAuth,
  node: MirrorNode,
  deadline = Date.now() + DRIVE_TIMEOUT_MS
): Promise<"cached" | "copied" | "skipped"> {
  if (isDemoNode(project, node)) return "skipped";
  const doneKey = `${baseKey(node)}/complete`;
  if (await blobHas(doneKey)) return "cached";
  if (isGoogleNative(node.mimeType)) {
    await wholeFile(project, node);
    await blobSet(doneKey, Buffer.from("1"));
    return "copied";
  }
  const size = await resolveSize(project, node);
  const count = Math.ceil(size / CHUNK_SIZE);
  let first = 0;
  while (first < count && (await blobHas(`${baseKey(node)}/c${first}`))) first++;
  if (first < count) {
    const dev = await readDevFile(node);
    if (dev) {
      for (let i = first; i < count; i++) await blobSet(`${baseKey(node)}/c${i}`, dev.subarray(i * CHUNK_SIZE, Math.min(size, (i + 1) * CHUNK_SIZE)));
    } else {
      const auth = await getDriveAuth(project);
      if (!auth) throw new Error("Google Drive credentials are missing.");
      const t0 = Date.now();
      // Stops at the job's deadline; the parts stored so far are kept and the
      // next run continues from there.
      const body = await driveDownloadStream(
        auth,
        node.driveFileId,
        first * CHUNK_SIZE,
        AbortSignal.timeout(Math.max(30_000, deadline - Date.now()))
      );
      let index = first;
      let pending: Buffer[] = [];
      let pendingBytes = 0;
      const flush = async (part: Buffer) => {
        await blobSet(`${baseKey(node)}/c${index}`, part);
        index++;
      };
      for await (const piece of body) {
        pending.push(Buffer.from(piece));
        pendingBytes += piece.length;
        while (pendingBytes >= CHUNK_SIZE) {
          const all = Buffer.concat(pending);
          await flush(all.subarray(0, CHUNK_SIZE));
          const rest = all.subarray(CHUNK_SIZE);
          pending = rest.length ? [rest] : [];
          pendingBytes = rest.length;
        }
      }
      if (pendingBytes > 0) await flush(Buffer.concat(pending));
      if (index < count) throw new Error(`Google Drive sent an incomplete file (${index} of ${count} parts).`);
      console.log(`[mirror] copied ${node.driveFileId} (${size} B) in ${Date.now() - t0} ms`);
    }
  }
  await blobSet(doneKey, Buffer.from("1"));
  return "copied";
}

/**
 * Deletes every mirrored copy of the given Drive files (all versions), from
 * memory and Netlify Blobs. Called by Drive sync for removed or edited files.
 */
export async function purgeMirror(driveFileIds: string[]): Promise<void> {
  if (driveFileIds.length === 0) return;
  const prefixes = driveFileIds.map((id) => `v1/${id}/`);
  for (const key of [...memory.keys()]) {
    if (prefixes.some((p) => key.startsWith(p))) {
      memoryBytes -= memory.get(key)!.length;
      memory.delete(key);
    }
  }
  const store = await blobStore();
  if (!store) return;
  for (const prefix of prefixes) {
    try {
      const { blobs } = await withTimeout(store.list({ prefix }), BLOB_WRITE_TIMEOUT_MS);
      await withTimeout(Promise.all(blobs.map((b) => store.delete(b.key))), BLOB_WRITE_TIMEOUT_MS);
    } catch (err) {
      console.error("[mirror] purge failed", prefix, err);
    }
  }
}

/** Parses an HTTP Range header against a known size. Returns null for "whole file". */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "invalid";
  let start: number;
  let end: number;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return "invalid";
  return { start, end };
}
