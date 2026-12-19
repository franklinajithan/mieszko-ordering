import {expect,it} from "vitest";
import {receiptDecision} from "./receipt-decision";

it("keeps actual weight and invoice value at the inclusive 100 g boundary",()=>{
  expect(receiptDecision("52.000","51.900","kg")).toEqual({billed:"52",actual:"51.9",difference:"0.1",status:"within_tolerance",sameInvoiceValue:true});
  expect(receiptDecision("52","51.899","kg")).toMatchObject({status:"shortage_review",sameInvoiceValue:false});
});
it("separates uncharged weight from free packs",()=>{
  expect(receiptDecision("52","54","kg")).toMatchObject({status:"uncharged_weight",actual:"54",difference:"2",sameInvoiceValue:true});
  expect(receiptDecision("10","12","case")).toMatchObject({status:"free_quantity",actual:"12",difference:"2"});
});
it("requires an explicitly confirmed, valid quantity and never turns a blank into zero",()=>{
  expect(receiptDecision("10","","each")).toBeNull();
  expect(receiptDecision("10","0","each")).toMatchObject({status:"shortage_review"});
  expect(receiptDecision("10","9.5","each")).toBeNull();
});
