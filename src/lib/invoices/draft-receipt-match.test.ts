import { describe, expect, it } from "vitest";
import { matchDraftToReceipt, ordinaryShortageCandidate, isWeightedDraft, draftDescriptionCheck, draftSupplierCheck, type ReceiptEvidenceLine } from "./draft-receipt-match";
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
  it("explains £7 reported net gap as £5 quantity and £2 cost, not a claim",()=>{
    const billed={...line,unit:"each",quantity:"12",netUnitCost:"2.50",netLineTotal:"30.00"};
    const scan={...evidence,unit:"each",quantity:"10",unit_cost:"2.30"};
    expect(matchDraftToReceipt([billed],[scan],true).rows[0].netEffects).toEqual({
      invoiceNet:"30",scannedNet:"23",gap:"7",quantityEffect:"5",costEffect:"2",residual:"0"});
    expect(matchDraftToReceipt([billed],[scan]).rows[0].netEffects).toBeNull();
    expect(matchDraftToReceipt([{...billed,netLineTotal:null}],[scan],true).rows[0].netEffects).toBeNull();
    expect(matchDraftToReceipt([billed,billed],[scan],true).rows.every(x=>x.netEffects===null)).toBe(true);
  });
  it("preserves decimal weights and printed residual",()=>{
    expect(matchDraftToReceipt([{...line,quantity:"10.5",netUnitCost:"4",netLineTotal:"41.90"}],
      [{...evidence,quantity:"10000",unit_cost:"0.004"}],true).rows[0].netEffects).toMatchObject({
      gap:"1.9",quantityEffect:"2",costEffect:"0",residual:"-0.1"});
  });
  it("separates weight from piece shortages and identifies discrepancies without a readable cost",()=>{
    const kg=matchDraftToReceipt([line],[{...evidence,quantity:"1300"}],true).rows[0];
    expect(isWeightedDraft(kg)).toBe(true);expect(ordinaryShortageCandidate(kg)).toBe(false);
    const piece=matchDraftToReceipt([{...line,unit:"each",quantity:"3",netUnitCost:null}],[{...evidence,unit:"each",quantity:"2",unit_cost:null,product_name:"Other"}],true).rows[0];
    expect(piece.quantityDifference).toBe("1");expect(ordinaryShortageCandidate(piece)).toBe(true);
    expect(draftDescriptionCheck(piece)).toBe("Descriptions differ");expect(draftSupplierCheck(piece)).toBe("Supplier codes agree");
    expect(ordinaryShortageCandidate(matchDraftToReceipt([{...line,unit:"unknown"}],[],true).rows[0])).toBe(false);
  });
  it("converts cases only after the explicit pack check",()=>{
    const billed={...line,unit:"case",packSize:"12",quantity:"2",netUnitCost:"24",netLineTotal:"48"};
    const scan={...evidence,unit:"each",quantity:"24",unit_cost:"2"};
    expect(matchDraftToReceipt([billed],[scan],true).rows[0].netEffects).toBeNull();
    expect(matchDraftToReceipt([billed],[scan],true,true).rows[0]).toMatchObject({quantityCheck:"Reported quantities agree",costCheck:"Reported costs agree",netEffects:{gap:"0",residual:"0"}});
  });
});
