import { NextRequest, NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { loadAccessibleNode } from "@/lib/doc-access";
import { toMirrorNode } from "@/lib/file-mirror";
import { readSheetFirstPage, readSheetPage, readWorkbookIndex } from "@/lib/xlsx-preview";

/**
 * Prepared Excel preview (see src/lib/xlsx-preview.ts):
 *   GET            → { sheets }            the workbook's visible sheet tabs
 *   GET ?sheet=i   → { head, rows }        sheet i, first page of rows
 *   GET ?sheet=i&page=p → { rows }         a further page of rows
 */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const access = await loadAccessibleNode(session, id);
  if (!access.ok) {
    return NextResponse.json({ error: access.status === 404 ? "Document not found" : "Access denied" }, { status: access.status });
  }
  const node = toMirrorNode(access.row);
  const sp = req.nextUrl.searchParams;
  const sheet = sp.get("sheet");
  const page = Number(sp.get("page") || 0);

  let body: unknown;
  if (sheet === null) body = await readWorkbookIndex(node);
  else if (page > 0) {
    const rows = await readSheetPage(node, Number(sheet), page);
    body = rows && { rows };
  }
  else body = await readSheetFirstPage(node, Number(sheet));

  if (!body) return NextResponse.json({ error: "Preview not ready" }, { status: 404 });
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}
