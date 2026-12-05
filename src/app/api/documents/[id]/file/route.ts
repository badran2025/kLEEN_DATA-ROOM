import { NextRequest, NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { loadAccessibleNode } from "@/lib/doc-access";
import { CHUNK_SIZE, getChunk, getFileInfo, parseRange, toMirrorNode } from "@/lib/file-mirror";

/**
 * Streams a document's bytes to the viewer, with HTTP Range support.
 *
 * Browsers' PDF viewers use Range requests to show the first pages before the
 * whole file arrives; the spreadsheet/Word renderers fetch the file in
 * parallel 2 MB parts. Bytes come from the mirror (memory → Netlify Blobs →
 * Google Drive), never buffered whole here, so large files stay well inside
 * the function's time and size limits.
 */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;

  const access = await loadAccessibleNode(session, id);
  if (!access.ok) {
    return NextResponse.json({ error: access.status === 404 ? "Document not found" : "Access denied" }, { status: access.status });
  }
  const project = session.project;
  const node = toMirrorNode(access.row);

  let info;
  try {
    info = await getFileInfo(project, node);
  } catch (err) {
    console.error("[documents/file] info failed", id, err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Could not reach Google Drive" }, { status: 502 });
  }

  const range = parseRange(req.headers.get("range"), info.size);
  if (range === "invalid") {
    return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${info.size}` } });
  }
  const start = range ? range.start : 0;
  const end = range ? range.end : info.size - 1;

  // Fetch the first chunk before answering so a Drive error becomes a clear
  // JSON error instead of a broken stream.
  const firstIndex = Math.floor(start / CHUNK_SIZE);
  const lastIndex = Math.max(firstIndex, Math.floor(end / CHUNK_SIZE));
  let first: Buffer;
  try {
    first = info.size > 0 ? await getChunk(project, node, firstIndex, info.size) : Buffer.alloc(0);
  } catch (err) {
    console.error("[documents/file] chunk failed", id, err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Could not reach Google Drive" }, { status: 502 });
  }

  const slice = (buf: Buffer, index: number) => {
    const chunkStart = index * CHUNK_SIZE;
    const from = Math.max(start, chunkStart) - chunkStart;
    const to = Math.min(end, chunkStart + buf.length - 1) - chunkStart + 1;
    return buf.subarray(from, Math.max(from, to));
  };

  let index = firstIndex;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (index > lastIndex || info.size === 0) {
          controller.close();
          return;
        }
        const buf = index === firstIndex ? first : await getChunk(project, node, index, info.size);
        controller.enqueue(new Uint8Array(slice(buf, index)));
        index++;
      } catch (err) {
        console.error("[documents/file] stream failed", id, err);
        controller.error(err);
      }
    },
  });

  const headers: Record<string, string> = {
    "Content-Type": info.contentType,
    "Content-Length": String(info.size === 0 ? 0 : end - start + 1),
    "Accept-Ranges": "bytes",
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(node.name)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${info.size}`;
  return new NextResponse(stream, { status: range ? 206 : 200, headers });
}
