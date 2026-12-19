import { describe, expect, it } from "vitest";
import { matchDraftToReceipt, type ReceiptEvidenceLine } from "./draft-receipt-match";
import type { ExtractedInvoice } from "./scan-extraction";

const line: ExtractedInvoice["lines"][number] = {description:"Test",supplierProductCode:"0001",barcode:"00012",
  quantity:"1.5",unit:"kg",netUnitCost:"4.20",vatRate:null,netLineTotal:null};
const evidence:ReceiptEvidenceLine = {row:2,item_code:"M0001",barcode:"00012",supplier_code:"0001",
  quantity:"1500",unit:"g",unit_cost:"0.0042"};
describe("draft v receipt evidence",()=>{
  it("compares only attested numeric bases and converts kg/g without floating-point rounding",()=>{
    expect(matchDraftToReceipt([line],[evidence]).rows[0]).toMatchObject({state:"match",quantityCheck:"Confirm comparable units before comparing"});
    expect(matchDraftToReceipt([line],[evidence],true).rows[0]).toMatchObject({quantityCheck:"Reported quantities agree",costCheck:"Reported costs agree"});
    expect(matchDraftToReceipt([line],[{...evidence,quantity:"1400"}],true).rows[0].quantityCheck).toBe("Reported quantity differs");
    expect(matchDraftToReceipt([{...line,unit:"case"}],[evidence],true).rows[0].quantityCheck).toBe("Unit basis unverified");
  });
  it("does not override conflicting, missing, or ambiguous identifiers",()=>{
    expect(matchDraftToReceipt([{...line,barcode:"12"}],[evidence],true).rows[0].state).toBe("conflict");
    expect(matchDraftToReceipt([line],[{...evidence,supplier_code:null}],true).rows[0].state).toBe("incomplete");
    expect(matchDraftToReceipt([line],[evidence,{...evidence,row:3}],true).rows[0].state).toBe("ambiguous");
    expect(matchDraftToReceipt([{...line,barcode:null,supplierProductCode:null}],[evidence]).rows[0].state).toBe("no_identifier");
  });
  it("never counts a repeated receipt row",()=>{
    const r=matchDraftToReceipt([line,line],[evidence],true);
    expect(r.rows.map(x=>x.state)).toEqual(["repeated","repeated"]);
    expect(r.rows.every(x=>x.quantityCheck===null)).toBe(true);
    expect(r.unpaired).toEqual([evidence]);
  });
});
