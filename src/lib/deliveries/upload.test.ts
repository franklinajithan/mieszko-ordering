import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { decodeDeliveryUpload, parseDeliveryMapping } from "./upload";

const sourceMapping = {
  worksheet: "Fixture", headerRow: 1,
  columns: { deliveryId: "Delivery", deliveryDate: "Day", store: "Store", supplierId: "Supplier", deliveredQuantity: "Qty" },
};
const selectedStore = { code: "0365", name: "Hounslow" };

async function fixture(store: string) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sourceMapping.worksheet);
  sheet.addRow(["Delivery", "Day", "Store", "Supplier", "Qty"]);
  sheet.addRow(["0003", "2026-11-30", store, "007", "4.25"]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe("delivery workbook upload", () => {
  it("preserves identifiers and accepts the selected store's current code", async () => {
    const mapping = parseDeliveryMapping(JSON.stringify(sourceMapping));
    const rows = await decodeDeliveryUpload(await fixture("0365"), mapping, selectedStore);
    expect(rows).toMatchObject([{ delivery_ref: "0003", supplier_ref: "007", delivered_quantity: "4.25" }]);
  });

  it("rejects another store and requires an explicit mapping", async () => {
    await expect(decodeDeliveryUpload(await fixture("Another shop"), sourceMapping, selectedStore))
      .rejects.toThrow("does not match the selected store");
    expect(() => parseDeliveryMapping(JSON.stringify({ worksheet: "Fixture", headerRow: 1, columns: {} }))).toThrow();
  });

  it("rejects out-of-range dimensions before XLSX decoding", async () => {
    const zip = await JSZip.loadAsync(await fixture("Hounslow"));
    const path = "xl/worksheets/sheet1.xml";
    const xml = await zip.file(path)!.async("string");
    zip.file(path, xml.replace("<sheetData>", '<cols><col min="1" max="257"/></cols><sheetData>'));
    const bytes = await zip.generateAsync({ type: "nodebuffer" });
    await expect(decodeDeliveryUpload(bytes, sourceMapping, selectedStore)).rejects.toThrow("exceeds the workbook limits");
  });
});
