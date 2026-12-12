/**
 * Background mirror job.
 *
 * After every Drive sync the site copies each new or edited file from Google
 * Drive into Netlify Blobs once, in a Netlify Background Function (up to
 * 15 minutes, no user waiting), and prepares Excel previews. Viewers are
 * then served from Blobs only and never wait on Drive.
 *
 * The job runs in passes over the project's files; finished files are
 * skipped, so a pass after a small sync is quick. When the time budget runs
 * out the job hands over to a fresh background invocation.
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { getDb, plain } from "./db";
import type { DriveProjectAuth } from "./google-drive-rest";
import {
  blobGet,
  blobSet,
  enableBackgroundMode,
  isDemoNode,
  mirrorFile,
  readWholeFile,
  toMirrorNode,
  type MirrorNode,
} from "./file-mirror";
import { PREVIEW_MAX_BYTES, isXlsxNode, storeWorkbookPreview } from "./xlsx-preview";

export const MIRROR_FUNCTION_PATH = "/.netlify/functions/drive-mirror-background";
const TOKEN_TTL_MS = 5 * 60 * 1000;
const HEARTBEAT_STALE_MS = 3 * 60 * 1000;
const DEFAULT_BUDGET_MS = 13 * 60 * 1000;

export interface MirrorStatus {
  state: "idle" | "running" | "failed";
  runId?: string;
  heartbeatAt?: number;
  requestedAt?: number;
  startedAt?: number;
  finishedAt?: number;
  total: number;
  done: number;
  /** Of `done`: files actually downloaded from Drive in this pass (the rest were already copied). */
  copied?: number;
  failed: number;
  current?: string;
  lastError?: string;
  /** Set when the run stopped reporting before it finished (killed, timed out or replaced). */
  stopped?: boolean;
}

function secret() {
  return process.env.AUTH_SECRET || "kleen-data-room-local-dev-secret-2026";
}

export function signMirrorToken(projectId: string, at = Date.now()) {
  const mac = createHmac("sha256", secret()).update(`mirror|${projectId}|${at}`).digest("hex");
  return `${at}.${mac}`;
}

export function verifyMirrorToken(projectId: string, token: string): boolean {
  const [atRaw, mac] = String(token || "").split(".");
  const at = Number(atRaw);
  if (!at || !mac || Math.abs(Date.now() - at) > TOKEN_TTL_MS) return false;
  const expected = signMirrorToken(projectId, at).split(".")[1];
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const statusKey = (projectId: string) => `jobs/${projectId}/status`;

export async function readMirrorStatus(projectId: string): Promise<MirrorStatus> {
  const buf = await blobGet(statusKey(projectId)).catch(() => null);
  if (!buf) return { state: "idle", total: 0, done: 0, failed: 0 };
  try {
    return JSON.parse(buf.toString("utf8")) as MirrorStatus;
  } catch {
    return { state: "idle", total: 0, done: 0, failed: 0 };
  }
}

async function writeMirrorStatus(projectId: string, status: MirrorStatus) {
  await blobSet(statusKey(projectId), Buffer.from(JSON.stringify(status)));
}

/** A "running" status whose run stopped reporting (killed or timed out) reads as failed. */
export function presentMirrorStatus(status: MirrorStatus): MirrorStatus {
  if (status.state === "running" && !isLive(status)) {
    return { ...status, state: "failed", stopped: true, lastError: "The copy stopped before finishing." };
  }
  return status;
}

function isLive(status: MirrorStatus) {
  return status.state === "running" && !!status.heartbeatAt && Date.now() - status.heartbeatAt < HEARTBEAT_STALE_MS;
}

/**
 * Asks for a mirror pass. On Netlify this starts the background function
 * (or, if one is already running, tells it to do another pass); elsewhere
 * (local development) the job runs inside this process.
 */
export async function requestMirror(projectId: string, origin: string): Promise<void> {
  const status = await readMirrorStatus(projectId);
  status.requestedAt = Date.now();
  await writeMirrorStatus(projectId, status).catch(() => undefined);
  if (isLive(status)) return;
  await startMirrorRun(projectId, origin);
}

/**
 * True when running on Netlify. `NETLIFY` is only set during the build, so
 * the runtime is recognised by the variables Netlify gives functions.
 */
export function onNetlify() {
  return Boolean(
    process.env.NETLIFY ||
      process.env.SITE_ID ||
      process.env.DEPLOY_ID ||
      process.env.NETLIFY_DEV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      (globalThis as { Netlify?: unknown }).Netlify
  );
}

async function startMirrorRun(projectId: string, origin: string) {
  if (!onNetlify()) {
    // Local development only: there is no background function, run here.
    void runMirrorJob(projectId, { origin }).catch((err) => console.error("[mirror-job] failed", err));
    return;
  }
  const base = process.env.URL || origin;
  console.log(`[mirror-job] starting background run for ${projectId} via ${base}${MIRROR_FUNCTION_PATH}`);
  const res = await fetch(`${base}${MIRROR_FUNCTION_PATH}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, token: signMirrorToken(projectId) }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status !== 202 && !res.ok) throw new Error(`Could not start the file copy job (HTTP ${res.status}).`);
}

async function loadProject(projectId: string): Promise<DriveProjectAuth | null> {
  const db = await getDb();
  const row = (await db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId)) as Record<string, unknown> | undefined;
  if (!row) return null;
  const p = plain(row);
  return {
    driveAuthMode: String(p.driveAuthMode || ""),
    driveServiceAccountJson: String(p.driveServiceAccountJson || ""),
    driveOAuthTokensJson: String(p.driveOAuthTokensJson || ""),
    driveApiKey: String(p.driveApiKey || ""),
  };
}

async function loadFiles(projectId: string): Promise<MirrorNode[]> {
  const db = await getDb();
  const rows = (await db
    .prepare("SELECT * FROM drive_nodes WHERE projectId = ? AND isFolder = 0 AND isTrashed = 0 ORDER BY sortOrder")
    .all(projectId)) as Record<string, unknown>[];
  return rows.map((r) => toMirrorNode(plain(r)));
}

/** Copies one file and prepares its preview. */
export async function prepareFile(project: DriveProjectAuth, node: MirrorNode, deadline?: number) {
  const result = await mirrorFile(project, node, deadline);
  if (isXlsxNode(node) && !isDemoNode(project, node) && node.sizeBytes <= PREVIEW_MAX_BYTES) {
    const { hasWorkbookPreview } = await import("./xlsx-preview");
    if (!(await hasWorkbookPreview(node))) {
      const { buffer } = await readWholeFile(project, node);
      await storeWorkbookPreview(node, buffer);
    }
  }
  return result;
}

export async function runMirrorJob(
  projectId: string,
  opts: { origin: string; budgetMs?: number; background?: boolean }
): Promise<void> {
  // Long timeouts only inside the background function, never in the site's
  // request handler where people are waiting.
  if (opts.background) enableBackgroundMode();
  const deadline = Date.now() + (opts.budgetMs ?? DEFAULT_BUDGET_MS);
  const project = await loadProject(projectId);
  if (!project) return;

  const runId = randomUUID();
  let status = await readMirrorStatus(projectId);
  // This run takes over: an older run that is still alive (for example in an
  // instance from a previous deploy) sees the new runId and stops.
  status = { ...status, state: "running", runId, startedAt: Date.now(), heartbeatAt: Date.now(), lastError: undefined, stopped: undefined };
  await writeMirrorStatus(projectId, status);

  try {
    for (;;) {
      const passStart = Date.now();
      const files = await loadFiles(projectId);
      status.total = files.length;
      status.done = 0;
      status.copied = 0;
      status.failed = 0;
      for (const node of files) {
        if (Date.now() > deadline) {
          // Out of time: hand over to a fresh background run.
          status.heartbeatAt = 0;
          await writeMirrorStatus(projectId, status);
          await startMirrorRun(projectId, opts.origin);
          return;
        }
        const latestRun = await readMirrorStatus(projectId);
        if (latestRun.runId && latestRun.runId !== runId) return; // replaced by a newer run
        status.requestedAt = Math.max(status.requestedAt || 0, latestRun.requestedAt || 0);
        status.current = node.name;
        status.heartbeatAt = Date.now();
        await writeMirrorStatus(projectId, status).catch(() => undefined);
        try {
          if ((await prepareFile(project, node, deadline)) === "copied") status.copied = (status.copied || 0) + 1;
          status.done++;
        } catch (err) {
          if (Date.now() >= deadline - 1000) {
            // Ran out of time mid-file (big file, slow Drive): continue in a fresh run.
            status.heartbeatAt = 0;
            await writeMirrorStatus(projectId, status);
            await startMirrorRun(projectId, opts.origin);
            return;
          }
          status.failed++;
          status.lastError = `${node.name}: ${err instanceof Error ? err.message : String(err)}`;
          console.error("[mirror-job] file failed", node.driveFileId, err);
        }
      }
      const latest = await readMirrorStatus(projectId);
      if (latest.runId && latest.runId !== runId) return; // replaced by a newer run
      if ((latest.requestedAt || 0) > passStart) {
        status.requestedAt = latest.requestedAt;
        continue; // a sync happened during this pass
      }
      break;
    }
    status.state = status.failed > 0 ? "failed" : "idle";
  } catch (err) {
    status.state = "failed";
    status.lastError = err instanceof Error ? err.message : String(err);
    console.error("[mirror-job] run failed", err);
  }
  status.current = undefined;
  status.finishedAt = Date.now();
  status.heartbeatAt = Date.now();
  await writeMirrorStatus(projectId, status).catch(() => undefined);
}
