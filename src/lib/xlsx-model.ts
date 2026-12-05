/**
 * Converts an ExcelJS workbook into a light, serialisable model the viewer can
 * render as a styled grid (values with number formats, fonts, fills, borders,
 * alignment, merged cells, column widths, row heights, hidden rows/columns,
 * right-to-left sheets). Runs in a Web Worker in the browser; also unit-tested
 * in Node.
 */
import type ExcelJSNS from "exceljs";
import SSF from "ssf";

type Workbook = ExcelJSNS.Workbook;
type Worksheet = ExcelJSNS.Worksheet;

export interface CellStyle {
  [prop: string]: string | number;
}

export interface SheetCell {
  /** Display text. */
  t: string;
  /** Index into SheetModel.styles. */
  s: number;
  cs?: number;
  rs?: number;
}

export interface SheetModel {
  name: string;
  rtl: boolean;
  showGrid: boolean;
  /** Pixel widths of the visible columns, in order. */
  cols: Array<{ c: number; w: number }>;
  rows: Array<{ r: number; h: number; cells: Array<SheetCell | null> }>;
  styles: CellStyle[];
  totalRows: number;
  truncated: boolean;
}

export interface SheetTab {
  index: number;
  name: string;
}

export const MAX_COLS = 120;

// ------------------------------------------------------------------ colours
const DEFAULT_THEME = [
  "FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47", "0563C1", "954F72",
];

// Excel's legacy indexed palette (0–63).
const INDEXED = [
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF", "000000", "FFFFFF", "FF0000", "00FF00",
  "0000FF", "FFFF00", "FF00FF", "00FFFF", "800000", "008000", "000080", "808000", "800080", "008080", "C0C0C0", "808080",
  "9999FF", "993366", "FFFFCC", "CCFFFF", "660066", "FF8080", "0066CC", "CCCCFF", "000080", "FF00FF", "FFFF00", "00FFFF",
  "800080", "800000", "008080", "0000FF", "00CCFF", "CCFFFF", "CCFFCC", "FFFF99", "99CCFF", "FF99CC", "CC99FF", "FFCC99",
  "3366FF", "33CCCC", "99CC00", "FFCC00", "FF9900", "FF6600", "666699", "969696", "003366", "339966", "003300", "333300",
  "993300", "993366", "333399", "333333",
];

/** Reads the theme colour scheme (Excel theme index order) from the workbook. */
export function themePalette(wb: Workbook): string[] {
  const themes = (wb as unknown as { _themes?: Record<string, string> })._themes;
  const xml = themes ? Object.values(themes)[0] : undefined;
  if (!xml) return DEFAULT_THEME;
  const scheme = /<a:clrScheme[\s\S]*?<\/a:clrScheme>/.exec(xml)?.[0];
  if (!scheme) return DEFAULT_THEME;
  const pick = (tag: string): string | null => {
    const block = new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`).exec(scheme)?.[1];
    if (!block) return null;
    return /srgbClr val="([0-9A-Fa-f]{6})"/.exec(block)?.[1] || /lastClr="([0-9A-Fa-f]{6})"/.exec(block)?.[1] || null;
  };
  const order = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
  return order.map((tag, i) => pick(tag) || DEFAULT_THEME[i]);
}

function applyTint(hex: string, tint: number): string {
  if (!tint) return hex;
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let rr = l;
  let gg = l;
  let bb = l;
  if (s) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    rr = hue(p, q, h + 1 / 3);
    gg = hue(p, q, h);
    bb = hue(p, q, h - 1 / 3);
  }
  const to = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, "0");
  return `${to(rr)}${to(gg)}${to(bb)}`.toUpperCase();
}

type ColorSpec = { argb?: string; theme?: number; tint?: number; indexed?: number } | undefined;

export function resolveColor(color: ColorSpec, palette: string[]): string | null {
  if (!color) return null;
  if (color.argb) {
    const hex = color.argb.length === 8 ? color.argb.slice(2) : color.argb;
    return /^[0-9A-Fa-f]{6}$/.test(hex) ? `#${hex}` : null;
  }
  if (typeof color.theme === "number") {
    const base = palette[color.theme] || DEFAULT_THEME[color.theme] || "000000";
    return `#${applyTint(base, color.tint || 0)}`;
  }
  if (typeof color.indexed === "number") {
    if (color.indexed === 64) return null; // system foreground
    const hex = INDEXED[color.indexed];
    return hex ? `#${hex}` : null;
  }
  return null;
}

// ------------------------------------------------------------------- values
function excelSerial(d: Date): number {
  return (d.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000;
}

function formatNumber(value: number, numFmt: string | undefined): string {
  if (!numFmt || numFmt === "General") {
    if (Number.isInteger(value)) return String(value);
    return String(Number(value.toPrecision(11)));
  }
  try {
    return SSF.format(numFmt, value);
  } catch {
    return String(value);
  }
}

/** Display text for a cell value, honouring its number format. */
export function displayValue(value: unknown, numFmt?: string): { text: string; numeric: boolean } {
  if (value === null || value === undefined) return { text: "", numeric: false };
  if (typeof value === "number") return { text: formatNumber(value, numFmt), numeric: true };
  if (typeof value === "string") return { text: value, numeric: false };
  if (typeof value === "boolean") return { text: value ? "TRUE" : "FALSE", numeric: false };
  if (value instanceof Date) {
    const fmt = numFmt && numFmt !== "General" ? numFmt : "yyyy-mm-dd";
    try {
      return { text: SSF.format(fmt, excelSerial(value)), numeric: true };
    } catch {
      return { text: value.toISOString().slice(0, 10), numeric: true };
    }
  }
  if (typeof value === "object") {
    const v = value as {
      result?: unknown;
      formula?: string;
      sharedFormula?: string;
      richText?: Array<{ text: string }>;
      text?: unknown;
      hyperlink?: string;
      error?: string;
    };
    if (v.richText) return { text: v.richText.map((r) => r.text).join(""), numeric: false };
    if (v.error) return { text: v.error, numeric: false };
    if ("result" in v || v.formula || v.sharedFormula) return displayValue(v.result, numFmt);
    if (v.text !== undefined) return displayValue(v.text, numFmt);
  }
  return { text: String(value), numeric: false };
}

// ------------------------------------------------------------------- styles
const BORDER_STYLES: Record<string, string> = {
  thin: "1px solid",
  hair: "1px solid",
  dotted: "1px dotted",
  dashed: "1px dashed",
  dashDot: "1px dashed",
  dashDotDot: "1px dashed",
  medium: "2px solid",
  mediumDashed: "2px dashed",
  mediumDashDot: "2px dashed",
  mediumDashDotDot: "2px dashed",
  slantDashDot: "2px dashed",
  thick: "3px solid",
  double: "3px double",
};

function cellCss(cell: ExcelJSNS.Cell, numeric: boolean, palette: string[]): CellStyle {
  const css: CellStyle = {};
  const font = cell.font;
  if (font) {
    if (font.bold) css.fontWeight = 700;
    if (font.italic) css.fontStyle = "italic";
    if (font.underline) css.textDecoration = "underline";
    if (font.strike) css.textDecoration = `${css.textDecoration || ""} line-through`.trim();
    if (font.size) css.fontSize = `${Math.round(font.size * 1.333 * 10) / 10}px`;
    const color = resolveColor(font.color as ColorSpec, palette);
    if (color) css.color = color;
  }
  const fill = cell.fill as { type?: string; pattern?: string; fgColor?: ColorSpec; bgColor?: ColorSpec } | undefined;
  if (fill && fill.type === "pattern" && fill.pattern && fill.pattern !== "none") {
    const bg = resolveColor(fill.fgColor, palette) || resolveColor(fill.bgColor, palette);
    if (bg) css.backgroundColor = bg;
  }
  const al = cell.alignment;
  const horizontal = al?.horizontal;
  if (horizontal === "center" || horizontal === "centerContinuous") css.textAlign = "center";
  else if (horizontal === "right") css.textAlign = "right";
  else if (horizontal === "left") css.textAlign = "left";
  else if (horizontal === "justify" || horizontal === "distributed") css.textAlign = "justify";
  else if (numeric) css.textAlign = "right";
  if (al?.vertical === "top") css.verticalAlign = "top";
  else if (al?.vertical === "middle") css.verticalAlign = "middle";
  if (al?.wrapText) css.whiteSpace = "pre-wrap";
  if (al?.indent) css.paddingInlineStart = `${4 + al.indent * 9}px`;
  if (al?.textRotation === "vertical") css.writingMode = "vertical-rl";

  const border = cell.border;
  if (border) {
    for (const side of ["top", "right", "bottom", "left"] as const) {
      const b = border[side];
      if (b?.style && BORDER_STYLES[b.style]) {
        const color = resolveColor(b.color as ColorSpec, palette) || "#000";
        const key = `border${side[0].toUpperCase()}${side.slice(1)}`;
        css[key] = `${BORDER_STYLES[b.style]} ${color}`;
      }
    }
  }
  return css;
}

// ------------------------------------------------------------------- sheets
export function listSheets(wb: Workbook): SheetTab[] {
  const tabs: SheetTab[] = [];
  wb.worksheets.forEach((ws, index) => {
    if (ws.state === "hidden" || ws.state === "veryHidden") return;
    tabs.push({ index, name: ws.name });
  });
  return tabs;
}

function colToNumber(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function parseRef(ref: string): { r: number; c: number } {
  const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref.trim().toUpperCase());
  return m ? { c: colToNumber(m[1]), r: Number(m[2]) } : { c: 1, r: 1 };
}

export function buildSheetModel(wb: Workbook, index: number, maxRows: number): SheetModel {
  const ws: Worksheet = wb.worksheets[index];
  const palette = themePalette(wb);
  const view = (ws.views && ws.views[0]) as { rightToLeft?: boolean; showGridLines?: boolean } | undefined;

  const lastRow = Math.max(ws.actualRowCount ? ws.rowCount : 0, 0);
  let lastCol = Math.min(Math.max(ws.columnCount || 0, 1), MAX_COLS);

  // Merges: "A1:C2" ranges.
  const mergeList: string[] =
    ((ws.model as unknown as { merges?: string[] }).merges as string[] | undefined) ||
    Object.values((ws as unknown as { _merges?: Record<string, { range?: string; shortRange?: string }> })._merges || {}).map(
      (m) => String(m.range || m.shortRange || "")
    );
  const mergeStart = new Map<string, { rs: number; cs: number }>();
  const covered = new Set<string>();
  for (const range of mergeList) {
    const [a, b] = range.split(":");
    if (!a || !b) continue;
    const s = parseRef(a);
    const e = parseRef(b);
    mergeStart.set(`${s.r},${s.c}`, { rs: e.r - s.r + 1, cs: e.c - s.c + 1 });
    for (let r = s.r; r <= e.r; r++) {
      for (let c = s.c; c <= e.c; c++) if (r !== s.r || c !== s.c) covered.add(`${r},${c}`);
    }
    lastCol = Math.min(Math.max(lastCol, e.c), MAX_COLS);
  }

  const defaultColWidth = (ws.properties as { defaultColWidth?: number }).defaultColWidth || 8.43;
  const cols: SheetModel["cols"] = [];
  for (let c = 1; c <= lastCol; c++) {
    const col = ws.getColumn(c);
    if (col.hidden) continue;
    const chars = col.width ?? defaultColWidth;
    cols.push({ c, w: Math.max(12, Math.round(chars * 7 + 5)) });
  }

  const styleKeys = new Map<string, number>();
  const styles: CellStyle[] = [{}];
  styleKeys.set("{}", 0);
  const styleIndex = (css: CellStyle) => {
    const key = JSON.stringify(css);
    let i = styleKeys.get(key);
    if (i === undefined) {
      i = styles.length;
      styles.push(css);
      styleKeys.set(key, i);
    }
    return i;
  };

  const defaultRowHeight = (ws.properties as { defaultRowHeight?: number }).defaultRowHeight || 15;
  const rows: SheetModel["rows"] = [];
  let visibleRows = 0;
  let truncated = false;
  for (let r = 1; r <= lastRow; r++) {
    const row = ws.getRow(r);
    if (row.hidden) continue;
    if (visibleRows >= maxRows) {
      truncated = true;
      break;
    }
    visibleRows++;
    const cells: Array<SheetCell | null> = [];
    for (const { c } of cols) {
      const key = `${r},${c}`;
      if (covered.has(key)) {
        cells.push(null);
        continue;
      }
      const cell = row.getCell(c);
      const { text, numeric } = displayValue(cell.value, cell.numFmt);
      const out: SheetCell = { t: text, s: styleIndex(cellCss(cell, numeric, palette)) };
      const merge = mergeStart.get(key);
      if (merge) {
        if (merge.rs > 1) out.rs = merge.rs;
        // Only count columns that are visible.
        if (merge.cs > 1) out.cs = cols.filter((x) => x.c >= c && x.c < c + merge.cs).length || 1;
      }
      cells.push(out);
    }
    const h = row.height ?? defaultRowHeight;
    rows.push({ r, h: Math.max(14, Math.round(h * 1.333)), cells });
  }

  return {
    name: ws.name,
    rtl: Boolean(view?.rightToLeft),
    showGrid: view?.showGridLines !== false,
    cols,
    rows,
    styles,
    totalRows: lastRow,
    truncated,
  };
}
