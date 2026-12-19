import {describe,expect,it} from "vitest";
import {previewSettlementCsv,settlementCsvTemplate} from "./settlement-preview";

describe("local settlement evidence preview",()=>{
  it("retains precise amounts and reference text without inferring settlement",()=>{
    expect(previewSettlementCsv(settlementCsvTemplate+'bank_payment,"BANK A,00009",75.10\r\ncredit_note,00012,5.00'))
      .toEqual([{type:"bank_payment",reference:"BANK A,00009",amount:"75.10"},{type:"credit_note",reference:"00012",amount:"5.00"}]);
  });
  it("rejects repeats and invalid, negative or foreign-basis amounts",()=>{
    for(const body of ["bank_payment,00001,-1.00","credit_note,REF,£10","bank_payment,ref,0.00",
      "bank_payment,Ref,5\nbank_payment,REF,6","refund,001,5","bank_payment,,5","bank_payment,overprecise,1.005"]){
      expect(()=>previewSettlementCsv(settlementCsvTemplate+body)).toThrow();
    }
  });
  it("rejects unreviewed headers, oversized input and raw statements",()=>{
    expect(()=>previewSettlementCsv("Date,Payee,Amount\n2026-12-01,Name,100")).toThrow();
    expect(()=>previewSettlementCsv(settlementCsvTemplate+"x".repeat(70000))).toThrow();
    expect(()=>previewSettlementCsv(settlementCsvTemplate+Array.from({length:101},(_,i)=>"credit_note,r"+i+",1").join("\n"))).toThrow();
  });
});
