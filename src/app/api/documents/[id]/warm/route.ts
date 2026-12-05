import { NextRequest, NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { loadAccessibleNode } from "@/lib/doc-access";
import { toMirrorNode, warmFile } from "@/lib/file-mirror";

/**
 * Copies a document into the mirror ahead of time (hover prefetch, and the
 * background mirroring that runs after a Drive sync). Resumable: chunks that
 * are already mirrored are skipped, so repeated calls finish large files.
 */
export async function POST(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (!session) return new NextResponse(null, { status: 401 });
  const { id } = await context.params;
  const access = await loadAccessibleNode(session, id);
  if (!access.ok) return new NextResponse(null, { status: access.status });
  try {
    const complete = await warmFile(session.project, toMirrorNode(access.row));
    return NextResponse.json({ complete });
  } catch (err) {
    return NextResponse.json({ complete: false, error: err instanceof Error ? err.message : "warm failed" });
  }
}

export const GET = POST;
