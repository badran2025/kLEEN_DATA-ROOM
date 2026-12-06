/**
 * Server-side Excel preview, prepared ahead of time by the background mirror.
 *
 * Opening a big workbook in the browser meant downloading every byte and
 * parsing all sheets before the first one could show. Instead the mirror job
 * converts each sheet once into the viewer's SheetModel and stores it in
 * pages, so the viewer only fetches the sheet (and page) it is showing.
 *
 * ExcelJS keeps the whole workbook in memory (≈1 GB for an 18 MB, 100-sheet
 * file), more than a function has. So each sheet is loaded on its own: the
 * other sheets' XML is swapped for an empty sheet before ExcelJS sees the
 * file, which keeps memory to one sheet plus the shared strings and styles.
 */
import { gunzipSync, gzipSync } from "node:zlib";
import type { SheetModel, SheetTab } from "./xlsx-model";
import { baseKey, blobGet, blobHas, blobSet, type MirrorNode } from "./file-mirror";

/** Rows per stored page (the viewer's "show more" step). */
export const SHEET_PAGE_ROWS = 1500;
/** Rows kept per sheet in the preview; the rest is reachable by downloading. */
export const SHEET_MAX_ROWS = 15_000;
/** Workbooks above this size are previewed the old way (in the browser). */
export const PREVIEW_MAX_BYTES = 80 * 1024 * 1024;

const PREVIEW_VERSION = "p1";

const EMPTY_SHEET =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>';

export type SheetHead = Omit<SheetModel, "rows"> & { pages: number };

export function isXlsxNode(node: Pick<MirrorNode, "name" | "mimeType">) {
  return (
    node.mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    node.mimeType === "application/vnd.ms-excel.sheet.macroEnabled.12" ||
    /\.xls[xm]$/i.test(node.name)
  );
}

function previewKey(node: MirrorNode, name: string) {
  return `${baseKey(node)}/xlsx-${PREVIEW_VERSION}/${name}`;
}

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:]+)="([^"]*)"/g)) out[m[1]] = m[2];
  return out;
}

/** Maps each sheetId in workbook.xml to its worksheet XML path in the zip. */
function sheetPathsById(workbookXml: string, relsXml: string): Map<number, string> {
  const targets = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const a = attrs(m[0]);
    if (!a.Id || !a.Target) continue;
    const t = a.Target.replace(/^\//, "");
    targets.set(a.Id, t.startsWith("xl/") ? t : `xl/${t}`);
  }
  const out = new Map<number, string>();
  for (const m of workbookXml.matchAll(/<sheet\b[^>]*>/g)) {
    const a = attrs(m[0]);
    const path = targets.get(a["r:id"]);
    if (path && a.sheetId) out.set(Number(a.sheetId), path);
  }
  return out;
}

/**
 * Builds every visible sheet's model, one sheet in memory at a time, calling
 * `onSheet` for each. Returns the sheet tabs in workbook order.
 */
export async function buildWorkbookPreview(
  buffer: Buffer,
  onSheet: (tab: SheetTab, model: SheetModel) => Promise<void>
): Promise<SheetTab[]> {
  const [{ default: JSZip }, { default: ExcelJS }, { buildSheetModel, listSheets }] = await Promise.all([
    import("jszip"),
    import("exceljs"),
    import("./xlsx-model"),
  ]);
  const zip = await JSZip.loadAsync(buffer);
  const workbookXml = (await zip.file("xl/workbook.xml")?.async("string")) || "";
  const relsXml = (await zip.file("xl/_rels/workbook.xml.rels")?.async("string")) || "";
  const pathById = sheetPathsById(workbookXml, relsXml);
  const sheetPaths = [...new Set(pathById.values())].filter((p) => zip.file(p));
  const original = new Map<string, Uint8Array>();
  for (const p of sheetPaths) original.set(p, await zip.file(p)!.async("uint8array"));

  const load = async (keep: string | null) => {
    for (const p of sheetPaths) zip.file(p, p === keep ? original.get(p)! : EMPTY_SHEET);
    const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    return wb;
  };

  const skeleton = await load(null);
  const tabs = listSheets(skeleton);
  const ids = skeleton.worksheets.map((ws) => ws.id);
  for (const tab of tabs) {
    const path = pathById.get(ids[tab.index]);
    const wb = path ? await load(path) : skeleton;
    await onSheet(tab, buildSheetModel(wb, tab.index, SHEET_MAX_ROWS));
  }
  return tabs;
}

function packJson(value: unknown) {
  return gzipSync(Buffer.from(JSON.stringify(value)));
}

async function readJson<T>(key: string): Promise<T | null> {
  const buf = await blobGet(key);
  return buf ? (JSON.parse(gunzipSync(buf).toString("utf8")) as T) : null;
}

/** Converts the workbook and stores the preview. Skips work already done. */
export async function storeWorkbookPreview(node: MirrorNode, buffer: Buffer): Promise<void> {
  if (await blobHas(previewKey(node, "index"))) return;
  const tabs = await buildWorkbookPreview(buffer, async (tab, model) => {
    const pages = Math.max(1, Math.ceil(model.rows.length / SHEET_PAGE_ROWS));
    const { rows, ...rest } = model;
    const head: SheetHead = { ...rest, pages };
    await blobSet(previewKey(node, `s${tab.index}`), packJson({ head, rows: rows.slice(0, SHEET_PAGE_ROWS) }));
    for (let p = 1; p < pages; p++) {
      await blobSet(
        previewKey(node, `s${tab.index}-p${p}`),
        packJson(rows.slice(p * SHEET_PAGE_ROWS, (p + 1) * SHEET_PAGE_ROWS))
      );
    }
  });
  // Written last: its presence means the whole preview is ready.
  await blobSet(previewKey(node, "index"), packJson({ sheets: tabs }));
}

export function hasWorkbookPreview(node: MirrorNode) {
  return blobHas(previewKey(node, "index"));
}

export function readWorkbookIndex(node: MirrorNode) {
  return readJson<{ sheets: SheetTab[] }>(previewKey(node, "index"));
}

export function readSheetFirstPage(node: MirrorNode, index: number) {
  return readJson<{ head: SheetHead; rows: SheetModel["rows"] }>(previewKey(node, `s${index}`));
}

export function readSheetPage(node: MirrorNode, index: number, page: number) {
  return readJson<SheetModel["rows"]>(previewKey(node, `s${index}-p${page}`));
}
