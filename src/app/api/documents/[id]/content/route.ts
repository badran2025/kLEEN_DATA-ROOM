import { NextRequest, NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { getDb, nowIso, uid } from "@/lib/db";
import { loadAccessibleNode } from "@/lib/doc-access";
import { CHUNK_SIZE, isDemoNode, isGoogleNative, toMirrorNode } from "@/lib/file-mirror";
import { previewKind } from "@/lib/preview-kind";
import { hasWorkbookPreview, isXlsxNode } from "@/lib/xlsx-preview";

/**
 * Opens a document for viewing: records the view and returns what the viewer
 * needs to fetch and render it. It does not touch Google Drive, so it answers
 * immediately; the bytes come from /file.
 */
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const access = await loadAccessibleNode(session, id);
  if (!access.ok) {
    return NextResponse.json({ error: access.status === 404 ? "Document not found" : "Access denied" }, { status: access.status });
  }
  const node = access.row;
  const mirror = toMirrorNode(node);
  const db = await getDb();
  const servedAsPdf = isDemoNode(session.project, mirror) || isGoogleNative(mirror.mimeType);
  // Excel files prepared by the background mirror open sheet by sheet.
  const previewReady =
    !servedAsPdf && isXlsxNode(mirror) ? hasWorkbookPreview(mirror).catch(() => false) : Promise.resolve(false);

  const logId = uid("log");
  const now = nowIso();
  await db.prepare(
    "INSERT INTO activity_logs (id, projectId, userId, groupId, nodeId, actorName, actorEmail, groupName, category, action, description, durationSeconds, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    logId,
    session.project.id,
    session.user.id,
    session.effectiveGroup.id,
    id,
    `${session.user.firstName} ${session.user.lastName}`.trim(),
    session.user.email,
    session.effectiveGroup.name,
    "Documents",
    "Document viewed",
    `${node.dotIndex} ${node.name}`,
    15,
    now
  );
  await db.prepare("UPDATE project_participants SET status = 'Engaged', updatedAt = ? WHERE projectId = ? AND userId = ?").run(
    now,
    session.project.id,
    session.user.id
  );

  const sheetsReady = await previewReady;
  return NextResponse.json(
    {
      logId,
      kind: servedAsPdf ? "pdf" : previewKind(mirror.mimeType, mirror.name),
      // Size is only known up front for binary Drive files; 0 = unknown.
      size: servedAsPdf ? 0 : mirror.sizeBytes,
      chunkSize: CHUNK_SIZE,
      fileUrl: `/api/documents/${id}/file`,
      sheetsUrl: sheetsReady ? `/api/documents/${id}/sheets` : null,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const logId = body.logId ? String(body.logId) : null;
  const addSeconds = Math.max(1, Math.min(60, Number(body.seconds || 10)));

  const db = await getDb();
  if (logId) {
    await db.prepare("UPDATE activity_logs SET durationSeconds = durationSeconds + ? WHERE id = ? AND projectId = ? AND nodeId = ?").run(
      addSeconds,
      logId,
      session.project.id,
      id
    );
  }
  return NextResponse.json({ ok: true });
}
