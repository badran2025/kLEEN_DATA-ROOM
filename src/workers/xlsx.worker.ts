/// <reference lib="webworker" />
import ExcelJS from "exceljs";
import { buildSheetModel, listSheets } from "@/lib/xlsx-model";

let workbook: ExcelJS.Workbook | null = null;

type Msg = { type: "load"; buffer: ArrayBuffer } | { type: "sheet"; index: number; maxRows: number };

self.onmessage = async (event: MessageEvent<Msg>) => {
  const msg = event.data;
  try {
    if (msg.type === "load") {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(msg.buffer);
      workbook = wb;
      self.postMessage({ type: "loaded", sheets: listSheets(wb) });
    } else if (msg.type === "sheet") {
      if (!workbook) throw new Error("Workbook not loaded");
      self.postMessage({ type: "sheet", index: msg.index, model: buildSheetModel(workbook, msg.index, msg.maxRows) });
    }
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
