import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildSheetModel, listSheets, type SheetModel } from "../src/lib/xlsx-model";
import { buildWorkbookPreview } from "../src/lib/xlsx-preview";
import { signMirrorToken, verifyMirrorToken } from "../src/lib/mirror-job";

async function sampleWorkbook() {
  const wb = new ExcelJS.Workbook();
  // Added out of sheetId order on purpose, plus a hidden sheet in the middle.
  const a = wb.addWorksheet("الاهداف", { views: [{ rightToLeft: true }] });
  a.mergeCells("A1:C1");
  a.getCell("A1").value = "الاهداف الاستراتيجية";
  a.getCell("A1").font = { bold: true };
  a.getColumn(2).width = 30;
  for (let r = 2; r <= 40; r++) a.addRow([r, `فرع ${r}`, r * 1000]);
  wb.addWorksheet("Hidden").state = "hidden";
  const b = wb.addWorksheet("Data");
  b.getCell("B2").value = 0.348;
  b.getCell("B2").numFmt = "0.0%";
  b.getCell("B2").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9EAD3" } };
  b.getCell("A1").value = "shared text";
  a.getCell("D2").value = "shared text";
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("server-side workbook preview", () => {
  it("builds each sheet on its own, identical to loading the whole workbook", async () => {
    const buf = await sampleWorkbook();
    const full = new ExcelJS.Workbook();
    await full.xlsx.load(buf as unknown as ArrayBuffer);

    const got = new Map<number, SheetModel>();
    const tabs = await buildWorkbookPreview(buf, async (tab, model) => {
      got.set(tab.index, model);
    });

    expect(tabs).toEqual(listSheets(full));
    expect(tabs.map((t) => t.name)).toEqual(["الاهداف", "Data"]);
    for (const tab of tabs) {
      expect(got.get(tab.index)).toEqual(buildSheetModel(full, tab.index, 15_000));
    }
    expect(got.get(tabs[0].index)!.rows.length).toBe(40);
  });
});

describe("mirror job token", () => {
  it("accepts its own fresh token only", () => {
    const token = signMirrorToken("prj_1");
    expect(verifyMirrorToken("prj_1", token)).toBe(true);
    expect(verifyMirrorToken("prj_2", token)).toBe(false);
    expect(verifyMirrorToken("prj_1", token.replace(/.$/, (c) => (c === "0" ? "1" : "0")))).toBe(false);
    expect(verifyMirrorToken("prj_1", signMirrorToken("prj_1", Date.now() - 10 * 60 * 1000))).toBe(false);
    expect(verifyMirrorToken("prj_1", "")).toBe(false);
  });
});
