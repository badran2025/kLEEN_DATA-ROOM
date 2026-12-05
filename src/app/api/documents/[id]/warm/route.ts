import { NextRequest, NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { getDb, plain } from "@/lib/db";
import { getNodeContentBuffer } from "@/lib/drive-sync";
import { canAccessNode, resolveEffectivePermission } from "@/lib/permissions";

async function resolvePermissionForNode(projectId: string, groupId: string, groupRole: string, nodeId: string) {
  const db = await getDb();
  const rawNodes = (await db
    .prepare("SELECT id, driveFileId, parentDriveId FROM drive_nodes WHERE projectId = ? AND isTrashed = 0")
    .all(projectId)) as Array<{ id: string; driveFileId: string; parentDriveId: string | null }>;
  const permRows = (await db
    .prepare("SELECT nodeId, level FROM document_permissions WHERE projectId = ? AND groupId = ?")
    .all(projectId, groupId)) as Array<{ nodeId: string; level: string }>;

  const nodeMap = new Map(rawNodes.map((n) => [n.id, n]));
  const driveIdToNodeId = new Map(rawNodes.map((n) => [n.driveFileId, n.id]));
  const permMap = new Map(permRows.map((p) => [p.nodeId, p.level]));
  return resolveEffectivePermission(nodeId, groupRole, nodeMap, driveIdToNodeId, permMap);
}

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (!session) return new NextResponse(null, { status: 401 });
  const { id } = await context.params;
  const db = await getDb();
  const nodeRow = (await db
    .prepare("SELECT * FROM drive_nodes WHERE id = ? AND projectId = ? AND isTrashed = 0")
    .get(id, session.project.id)) as Record<string, unknown> | undefined;
  if (!nodeRow) return new NextResponse(null, { status: 404 });
  const node = plain(nodeRow);
  const eff = await resolvePermissionForNode(session.project.id, session.effectiveGroup.id, session.effectiveGroup.role, id);
  if (!canAccessNode(eff)) return new NextResponse(null, { status: 403 });
  try {
    await getNodeContentBuffer(
      session.project,
      {
        driveFileId: String(node.driveFileId),
        name: String(node.name),
        mimeType: String(node.mimeType),
        dotIndex: String(node.dotIndex),
        category: String(node.category),
        sizeBytes: Number(node.sizeBytes || 0),
        pageCount: Number(node.pageCount || 4),
        demoContentText: node.demoContentText ? String(node.demoContentText) : null,
      },
      true,
      true
    );
  } catch {
    /* warming is best-effort */
  }
  return new NextResponse(null, { status: 204 });
}
