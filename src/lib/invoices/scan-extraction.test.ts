import { describe, expect, it } from "vitest";
import { invoiceResponseSchema, invoiceScanRequest, parseInvoiceResponse, scanMime } from "./scan-extraction";

const synthetic = {
  supplierName: "Fixture Supplier", supplierId: "0004", invoiceNumber: "00027", invoiceDate: "2026-12-18", currency: "GBP",
  netTotal: "10.00", vatTotal: null, grossTotal: "10.00",
  lines: [{ description: "Fixture item", supplierProductCode: "00008", barcode: "0000123", quantity: "2", unit: null,
    netUnitCost: "5.00", vatRate: null, netLineTotal: "10.00" }],
};
const response = (status: string, text: string) => ({status, output:[{ content: [{type:"output_text", text}] }]});

describe("supplier invoice extraction", () => {
  it("keeps exact identifiers and nulls from the provider", () => {
    expect(parseInvoiceResponse(response("completed", JSON.stringify(synthetic)))).toEqual(synthetic);
  });
  it("reads optional legacy-compatible pack, discount and page fields, and requests them on new scans",()=>{
    const extended={...synthetic,deliveryAddress:null,orderReference:"00002",deliveryReference:"00003",
      discountTotal:"1.00",deliveryCharge:null,lines:[{...synthetic.lines[0],packSize:"12 × 300 g",discount:"5%",sourcePage:"2"}]};
    expect(parseInvoiceResponse(response("completed",JSON.stringify(extended)))).toEqual(extended);
    expect(invoiceResponseSchema.required).toContain("discountTotal");
    expect(invoiceResponseSchema.properties.lines.items.required).toContain("packSize");
    expect(invoiceResponseSchema.properties.lines.items.required).toContain("sourcePage");
  });
  it("rejects incomplete, refused and nonconforming replies", () => {
    expect(() => parseInvoiceResponse(response("incomplete", JSON.stringify(synthetic)))).toThrow();
    expect(() => parseInvoiceResponse({status:"completed", output:[{content:[{type:"refusal"}]}]})).toThrow();
    expect(() => parseInvoiceResponse(response("completed", JSON.stringify({...synthetic, supplierId: 4})))).toThrow();
  });
  it("uses file bytes to select the format and disables API response storage", () => {
    expect(scanMime(Buffer.from("%PDF-1.4"))).toBe("application/pdf");
    expect(scanMime(Buffer.from("89504e470d0a1a0a", "hex"))).toBe("image/png");
    expect(scanMime(Buffer.from("ffd8ff", "hex"))).toBe("image/jpeg");
    expect(scanMime(Buffer.from("not an invoice"))).toBeNull();
    expect(invoiceScanRequest(Buffer.from("%PDF-1.4"), "application/pdf", "fixture-model")).toMatchObject({store:false,
      input:[{content:[{type:"input_file", file_data:expect.stringMatching(/^data:application\/pdf;base64,/)}]}]});
  });
});
