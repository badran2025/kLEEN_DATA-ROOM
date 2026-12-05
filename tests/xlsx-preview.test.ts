import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { xlsxToHtmlPreview } from "../src/lib/drive-sync";

describe("xlsx preview", () => {
  it("renders sheets as escaped HTML tables", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Budget <2026>");
    ws.addRow(["Item", "Cost"]);
    ws.addRow(["<script>x</script>", 42]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const html = (await xlsxToHtmlPreview(buf, "t")).toString("utf8");
    expect(html).toContain("Budget &lt;2026&gt;");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("<td>42</td>");
  });
});
