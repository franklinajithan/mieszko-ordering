import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { invoiceColumns, readInvoiceWorkbook } from "./workbook";

const store = { name: "Hounslow", code: "0365" };
const row = ["0365", "0004", "INV-001", "2026-12-01", "00012", "2.500001", "0"];

async function workbook(rows: ExcelJS.CellValue[][]) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Invoice");
  sheet.addRow([...invoiceColumns]);
  rows.forEach(values => sheet.addRow(values));
  return Buffer.from(await book.xlsx.writeBuffer());
}

describe("MRMS invoice workbook", () => {
  it("preserves textual codes and exact decimal strings including zero cost", async () => {
    const invoice = await readInvoiceWorkbook(await workbook([row]), store);
    expect(invoice.header).toEqual({ supplier: "0004", reference: "INV-001", date: "2026-12-01" });
    expect(invoice.lines).toEqual([{ source_row: 2, item_code: "00012", invoiced_units: "2.500001", net_unit_cost: "0" }]);
  });

  it("rejects repeated items and mixed invoice references", async () => {
    await expect(readInvoiceWorkbook(await workbook([row, row]), store)).rejects.toThrow("repeats an ItemCode");
    await expect(readInvoiceWorkbook(await workbook([row, ["0365", "0004", "INV-002", "2026-12-01", "00013", "1", "1"]]), store))
      .rejects.toThrow("does not belong to the same invoice");
  });

  it("rejects numeric code cells and over-precision before any rounding", async () => {
    await expect(readInvoiceWorkbook(await workbook([["0365", "0004", "INV-001", "2026-12-01", 12, "2", "0"]]), store))
      .rejects.toThrow("needs text identifiers");
    await expect(readInvoiceWorkbook(await workbook([["0365", "0004", "INV-001", "2026-12-01", "00012", "2", "0.0000001"]]), store))
      .rejects.toThrow("at most six decimal places");
  });
});
