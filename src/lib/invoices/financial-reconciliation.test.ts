import {describe,it,expect} from "vitest";
import {reconcileFinancials,type FinancialInput} from "./financial-reconciliation";
const fixture:FinancialInput={basisConfirmed:true,rounding:"rate",lines:[{id:"1",net:"20",rate:"0"},{id:"2",net:"50",rate:"20%"},{id:"3",net:"10.50",rate:"5"}],adjustments:[{kind:"discount",amount:"5",rate:"20"},{kind:"charge",amount:"3",rate:"20"}],printed:{net:"78.50",vat:"10.13",gross:"88.63"}};
describe("invoice financial preview",()=>{
  it("reconciles mixed VAT, net discounts and charges, with decimal precision",()=>{
    expect(reconcileFinancials(fixture)).toMatchObject({state:"agrees",totals:{net:"78.5",vat:"10.13",gross:"88.63",delta:{net:"0",vat:"0",gross:"0"}}});
  });
  it("never assumes missing VAT, header adjustment rate, totals, or attestation",()=>{
    for(const input of [{...fixture,basisConfirmed:false},{...fixture,lines:[{id:"1",net:"20",rate:null}]},{...fixture,adjustments:[{kind:"charge" as const,amount:"3",rate:null}]},{...fixture,printed:{...fixture.printed,vat:null}}])
      expect(reconcileFinancials(input)).toMatchObject({state:"review",totals:null});
  });
  it("preserves signed discrepancies, rejects duplicates and excessive discounts",()=>{
    expect(reconcileFinancials({...fixture,printed:{...fixture.printed,gross:"87.63"}})).toMatchObject({state:"differs",totals:{delta:{gross:"-1"}}});
    expect(reconcileFinancials({...fixture,lines:[...fixture.lines,fixture.lines[0]]}).state).toBe("review");
    expect(reconcileFinancials({...fixture,adjustments:[{kind:"discount",amount:"100",rate:"20"}]}).state).toBe("review");
  });
  it("distinguishes explicit line and rate rounding",()=>{
    const input={...fixture,lines:[{id:"1",net:"0.03",rate:"20"},{id:"2",net:"0.03",rate:"20"}],adjustments:[],printed:{net:"0.06",vat:"0.01",gross:"0.07"}};
    expect(reconcileFinancials(input).state).toBe("agrees");
    expect(reconcileFinancials({...input,rounding:"line"}).totals?.delta.vat).toBe("-0.01");
  });
});
