import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CHUNK_SIZE, parseRange, readRange, readWholeFile, toMirrorNode } from "../src/lib/file-mirror";
import { previewKind } from "../src/lib/preview-kind";

describe("parseRange", () => {
  it("handles full, open-ended, suffix and invalid ranges", () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=0-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=200-300", 100)).toBe("invalid");
    expect(parseRange("items=0-1", 100)).toBe("invalid");
  });
});

describe("previewKind", () => {
  it("routes common types", () => {
    expect(previewKind("application/pdf", "a.pdf")).toBe("pdf");
    expect(previewKind("application/vnd.google-apps.document", "Doc")).toBe("pdf");
    expect(previewKind("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "a.xlsx")).toBe("xlsx");
    expect(previewKind("application/octet-stream", "Plan.XLSX")).toBe("xlsx");
    expect(previewKind("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "a.docx")).toBe("docx");
    expect(previewKind("image/png", "a.png")).toBe("image");
    expect(previewKind("application/zip", "a.zip")).toBe("unsupported");
  });
});

describe("chunked reads", () => {
  it("assembles arbitrary ranges across chunk boundaries", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "kleen-"));
    const size = CHUNK_SIZE * 2 + 12345;
    const bytes = Buffer.alloc(size);
    for (let i = 0; i < size; i++) bytes[i] = (i * 31) % 251;
    writeFileSync(path.join(dir, "file1"), bytes);
    process.env.KLEEN_DEV_FILES_DIR = dir;
    const project = { driveAuthMode: "service_account", driveServiceAccountJson: "", driveOAuthTokensJson: "", driveApiKey: "" };
    const node = toMirrorNode({ driveFileId: "file1", name: "x.bin", mimeType: "application/octet-stream", sizeBytes: size, driveModifiedAt: "t" });
    const start = CHUNK_SIZE - 10;
    const end = CHUNK_SIZE * 2 + 5;
    const part = await readRange(project, node, size, start, end);
    expect(part.equals(bytes.subarray(start, end + 1))).toBe(true);
    expect((await readWholeFile(project, node)).buffer.equals(bytes)).toBe(true);
    delete process.env.KLEEN_DEV_FILES_DIR;
  });
});

describe("purgeMirror", () => {
  it("is a no-op without ids and without a blob store", async () => {
    const { purgeMirror } = await import("../src/lib/file-mirror");
    await expect(purgeMirror([])).resolves.toBeUndefined();
    await expect(purgeMirror(["abc"])).resolves.toBeUndefined();
  });
});
