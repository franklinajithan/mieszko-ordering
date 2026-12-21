import {expect,it} from "vitest";
import {previewDraft,displayUnits} from "./draft-preview";

const bills=[2,3].map(row=>({row,item:"A",quantity:"12",cost:"1.25"}));
const receipts=["10","11"].map(importId=>({importId,row:2,item:"A",day:"2026-12-21",
  delivery:"D"+importId,available:importId==="10"?"15":"5",blocked:false}));
const preview=(rows:string)=>previewDraft(rows,bills,receipts);

it("splits an invoice across imports without floating point drift",()=>{
  const result=preview("2 10 2 7.000001\n2 11 2 4.999999");
  expect(result.error).toBe("");
  expect(displayUnits(result.invoice.get(2)!)).toBe("0");
  expect(displayUnits(result.available.get("11:2")!)).toBe("0.000001");
});

it("checks shared capacity, invoice totals and duplicate links",()=>{
  expect(preview("2 10 2 12\n3 10 2 3.000001").error).toContain("Receipt quantity exceeded");
  expect(preview("2 10 2 8\n2 11 2 5").error).toContain("Invoice quantity exceeded");
  expect(preview("2 10 2 1\n2 10 2 2").error).toContain("Duplicate");
});

it("rejects stale, blocked and unrelated receipt rows",()=>{
  expect(preview("2 99 2 1").error).toContain("current receipt");
  for(const change of [{blocked:true},{item:"B"}]){
    expect(previewDraft("2 10 2 1",bills,[{...receipts[0],...change}]).error).toContain("current receipt");
  }
});
