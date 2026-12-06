import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// A local Netlify Blobs server, so the mirror really stores chunks.
const dir = mkdtempSync(path.join(tmpdir(), "kleen-blobs-"));
let server: { start(): Promise<{ port: number }>; stop(): Promise<void> };

beforeAll(async () => {
  const { BlobsServer } = await import("@netlify/blobs/server");
  server = new BlobsServer({ directory: dir, token: "tok", port: 3987 }) as unknown as typeof server;
  await server.start();
  process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(
    JSON.stringify({ siteID: "s", token: "tok", edgeURL: "http://localhost:3987", uncachedEdgeURL: "http://localhost:3987" })
  ).toString("base64");
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("background mirror copy", () => {
  it("streams the whole file from Drive once and stores it as fixed-size chunks", async () => {
    const fm = await import("../src/lib/file-mirror");
    const size = fm.CHUNK_SIZE * 2 + 12345;
    const file = Buffer.alloc(size);
    for (let i = 0; i < size; i++) file[i] = (i * 31) % 251;

    const realFetch = globalThis.fetch;
    const driveCalls: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith("https://www.googleapis.com/")) return realFetch(input, init);
      driveCalls.push(url);
      // Deliver the body in odd-sized pieces, like a real network stream.
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let off = 0; off < size; off += 777_777) controller.enqueue(file.subarray(off, Math.min(size, off + 777_777)));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    });

    fm.enableBackgroundMode();
    const project = { driveAuthMode: "api_key", driveApiKey: "k", driveServiceAccountJson: "", driveOAuthTokensJson: "" };
    const node = fm.toMirrorNode({
      driveFileId: "file-abc",
      name: "big.bin",
      mimeType: "application/octet-stream",
      sizeBytes: size,
      driveModifiedAt: "2026-12-01T00:00:00Z",
    });

    expect(await fm.mirrorFile(project, node)).toBe("copied");
    expect(driveCalls).toHaveLength(1);
    const parts = await Promise.all([0, 1, 2].map((i) => fm.blobGet(`${fm.baseKey(node)}/c${i}`)));
    expect(parts.map((p) => p?.length)).toEqual([fm.CHUNK_SIZE, fm.CHUNK_SIZE, 12345]);
    expect(Buffer.concat(parts as Buffer[]).equals(file)).toBe(true);

    // Second call: already complete, Drive is not touched again.
    expect(await fm.mirrorFile(project, node)).toBe("cached");
    expect(driveCalls).toHaveLength(1);
  });
});
