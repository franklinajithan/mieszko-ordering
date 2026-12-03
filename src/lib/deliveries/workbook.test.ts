import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { readDeliveryWorkbook, type DeliveryWorkbookMapping } from "./workbook";

const mapping: DeliveryWorkbookMapping = {
  worksheet: "Fixture",
  headerRow: 2,
  columns: {
    deliveryId: "Reference",
    deliveryDate: "Business day",
    store: "Location",
    supplierId: "Vendor ID",
    deliveredQuantity: "Delivered",
    barcode: "Code",
    caseCost: "Cost",
  },
};

function fixture() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(mapping.worksheet);
  sheet.addRow(["Synthetic fixture"]);
  sheet.addRow(["Reference", "Business day", "Location", "Vendor ID", "Delivered", "Code", "Cost"]);
  return { workbook, sheet };
}

describe("mapped delivery workbook", () => {
  it("retains text identifiers, padded numeric identifiers and precise decimal text after an XLSX round trip", async () => {
    const { workbook, sheet } = fixture();
    const row = sheet.addRow(["000012", new Date("2026-10-25T00:00:00Z"), "Hayes", "0005", "3", 123, "17.002300"]);
    row.getCell(6).numFmt = "00000000";
    const decoded = new ExcelJS.Workbook();
    await decoded.xlsx.load(await workbook.xlsx.writeBuffer());

    expect([...readDeliveryWorkbook(decoded, mapping)]).toMatchObject([{
      row: 3,
      values: { deliveryId: "000012", deliveryDate: "2026-10-25", supplierId: "0005", barcode: "00000123", caseCost: "17.002300" },
      raw: { barcode: "123", caseCost: "17.002300" },
    }]);
  });

  it("rejects impossible dates and formula values and skips blank rows", () => {
    const { workbook, sheet } = fixture();
    sheet.addRow([]);
    sheet.addRow(["D1", "2026-02-30", "Hayes", "S1", { formula: "2+2", result: 4 }]);
    expect([...readDeliveryWorkbook(workbook, mapping)]).toMatchObject([{
      row: 4,
      issues: [{ field: "deliveryDate" }, { field: "deliveredQuantity" }],
    }]);
  });

  it("rejects an ambiguous mapped header", () => {
    const { workbook, sheet } = fixture();
    sheet.getRow(2).getCell(8).value = "Reference";
    expect(() => [...readDeliveryWorkbook(workbook, mapping)]).toThrow("missing or ambiguous");
  });
});
