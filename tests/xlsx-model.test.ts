import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildSheetModel, displayValue, listSheets, resolveColor } from "../src/lib/xlsx-model";

async function roundTrip(wb: ExcelJS.Workbook) {
  const out = new ExcelJS.Workbook();
  await out.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  return out;
}

describe("xlsx model", () => {
  it("keeps values, number formats, styles, merges and RTL", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("الاهداف", { views: [{ rightToLeft: true }] });
    wb.addWorksheet("Hidden").state = "hidden";
    ws.getColumn(2).width = 30;
    ws.mergeCells("A1:C1");
    ws.getCell("A1").value = "الاهداف الاستراتيجية";
    ws.getCell("A1").font = { bold: true, color: { argb: "FFFF0000" } };
    ws.getCell("A2").value = 8591717;
    ws.getCell("A2").numFmt = "#,##0";
    ws.getCell("B2").value = 0.348;
    ws.getCell("B2").numFmt = "0.0%";
    ws.getCell("B2").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9EAD3" } };
    ws.getCell("C2").value = { formula: "A2*2", result: 17183434 };
    ws.getCell("C2").numFmt = "#,##0";
    ws.getCell("A2").border = { bottom: { style: "medium", color: { argb: "FF000000" } } };

    const model = buildSheetModel(await roundTrip(wb), 0, 100);
    expect(model.rtl).toBe(true);
    expect(model.cols.find((c) => c.c === 2)!.w).toBe(215);
    const [r1, r2] = model.rows;
    expect(r1.cells[0]).toMatchObject({ t: "الاهداف الاستراتيجية", cs: 3 });
    expect(r1.cells[1]).toBeNull();
    expect(model.styles[r1.cells[0]!.s]).toMatchObject({ fontWeight: 700, color: "#FF0000" });
    expect(r2.cells.map((c) => c!.t)).toEqual(["8,591,717", "34.8%", "17,183,434"]);
    expect(model.styles[r2.cells[1]!.s]).toMatchObject({ backgroundColor: "#D9EAD3", textAlign: "right" });
    expect(model.styles[r2.cells[0]!.s]).toMatchObject({ borderBottom: "2px solid #000000" });
  });

  it("lists only visible sheets", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("A");
    wb.addWorksheet("B").state = "hidden";
    wb.addWorksheet("C");
    expect(listSheets(await roundTrip(wb)).map((s) => s.name)).toEqual(["A", "C"]);
  });

  it("truncates long sheets and reports it", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Big");
    for (let i = 1; i <= 50; i++) ws.addRow([i]);
    const model = buildSheetModel(await roundTrip(wb), 0, 20);
    expect(model.rows).toHaveLength(20);
    expect(model.truncated).toBe(true);
    expect(model.totalRows).toBe(50);
  });

  it("formats dates, errors and rich text", () => {
    expect(displayValue(new Date(Date.UTC(2025, 0, 31)), "dd/mm/yyyy").text).toBe("31/01/2025");
    expect(displayValue({ error: "#DIV/0!" }).text).toBe("#DIV/0!");
    expect(displayValue({ richText: [{ text: "a" }, { text: "b" }] }).text).toBe("ab");
    expect(displayValue(0.1 + 0.2).text).toBe("0.3");
  });

  it("resolves theme colours with tint", () => {
    const palette = ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4"];
    expect(resolveColor({ theme: 4 }, palette)).toBe("#4472C4");
    expect(resolveColor({ theme: 0, tint: -0.5 }, palette)).toBe("#808080");
    expect(resolveColor({ indexed: 2 }, palette)).toBe("#FF0000");
  });
});
