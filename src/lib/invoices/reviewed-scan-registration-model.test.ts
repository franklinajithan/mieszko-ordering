import {describe,it,expect} from "vitest";
import {reviewedScanRegistration} from "./reviewed-scan-registration-model";
import type {ExtractedInvoice} from "./scan-extraction";
const line={description:"Test",supplierProductCode:"001",barcode:"00001234",quantity:"3",unit:"each",netUnitCost:"2.25",vatRate:"0",netLineTotal:"6.75"};
const draft:ExtractedInvoice={supplierName:"Supplier",supplierId:"S1",invoiceNumber:"INV-1",invoiceDate:"2026-12-23",currency:"GBP",netTotal:"6.75",vatTotal:"0",grossTotal:"6.75",lines:[line]};
const receipt={row:2,item_code:"ITEM-1",barcode:"00001234",supplier_code:"001",quantity:"2",unit:"each",unit_cost:"2.25"};
describe("explicit reviewed invoice registration",()=>{
 it("retains invoice quantity not received count",()=>{const r=reviewedScanRegistration(draft,"S1",[receipt],[]);expect(r.errors).toEqual([]);expect(r.rows[0]).toMatchObject({item_code:"ITEM-1",invoiced_units:"3",net_unit_cost:"2.25",origin:"current receipt"});});
 it("accepts a missing item only with unique exact closed historical evidence",()=>{expect(reviewedScanRegistration(draft,"S1",[],[receipt]).rows[0].origin).toBe("verified closed history");expect(reviewedScanRegistration(draft,"S1",[],[{...receipt},{...receipt,row:3,item_code:"DIFFERENT"}]).errors.length).toBeGreaterThan(0);});
 it("never overrides a conflict on current receipt using history",()=>expect(reviewedScanRegistration(draft,"S1",[{...receipt,supplier_code:"BAD"}],[receipt]).errors.length).toBeGreaterThan(0));
 it("requires an explicit matching whole case pack, including historical evidence",()=>{
  const d={...draft,lines:[{...line,unit:"case",packSize:"12"}]};
  const r={...receipt,unit:"case",case_size:"12.0"};
  expect(reviewedScanRegistration(d,"S1",[r],[]).errors).toEqual([]);
  expect(reviewedScanRegistration(d,"S1",[],[r]).errors).toEqual([]);
  for(const pack of [undefined,"6","12 x 300g","0","12.5"])expect(reviewedScanRegistration(d,"S1",[{...r,case_size:pack}],[]).errors.length).toBeGreaterThan(0);
 });
 it("holds weights, split unit basis, currency conflicts, duplicate ItemCodes and inconsistent invoice totals",()=>{for(const d of [{...draft,lines:[{...line,unit:"kg"}]},{...draft,currency:"EUR"},{...draft,supplierId:"S2"},{...draft,netTotal:"7.75"},{...draft,lines:[line,line],netTotal:"13.50"}])expect(reviewedScanRegistration(d,"S1",[receipt],[]).errors.length).toBeGreaterThan(0);expect(reviewedScanRegistration(draft,"S1",[{...receipt,unit:"case"}],[]).errors.length).toBeGreaterThan(0);});
});
