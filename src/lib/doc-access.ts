import type { getCurrentSession } from "@/lib/auth";
import { getDb, plain } from "@/lib/db";
import { canAccessNode, resolveEffectivePermission, type PermissionLevel } from "@/lib/permissions";

type Session = NonNullable<Awaited<ReturnType<typeof getCurrentSession>>>;

export async function resolvePermissionForNode(projectId: string, groupId: string, groupRole: string, nodeId: string) {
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

// Short memo so the many Range requests of one viewing session don't each
// re-walk the folder tree. Keyed by group, so a permission change applies
// within the TTL.
const PERM_TTL_MS = 30_000;
const permMemo = new Map<string, { at: number; level: PermissionLevel }>();

/**
 * Loads a document the session may open.
 * Returns the node row and its effective permission, or an HTTP status.
 */
export async function loadAccessibleNode(
  session: Session,
  nodeId: string
): Promise<{ ok: true; row: Record<string, unknown>; level: PermissionLevel } | { ok: false; status: 403 | 404 }> {
  const db = await getDb();
  const nodeRow = (await db
    .prepare("SELECT * FROM drive_nodes WHERE id = ? AND projectId = ? AND isTrashed = 0")
    .get(nodeId, session.project.id)) as Record<string, unknown> | undefined;
  if (!nodeRow) return { ok: false, status: 404 };
  const row = plain(nodeRow);

  const memoKey = `${session.project.id}|${session.effectiveGroup.id}|${session.effectiveGroup.role}|${nodeId}`;
  const hit = permMemo.get(memoKey);
  let level: PermissionLevel;
  if (hit && Date.now() - hit.at < PERM_TTL_MS) {
    level = hit.level;
  } else {
    level = (await resolvePermissionForNode(
      session.project.id,
      session.effectiveGroup.id,
      session.effectiveGroup.role,
      nodeId
    )) as PermissionLevel;
    permMemo.set(memoKey, { at: Date.now(), level });
    if (permMemo.size > 5000) permMemo.clear();
  }
  if (!canAccessNode(level)) return { ok: false, status: 403 };
  return { ok: true, row, level };
}
