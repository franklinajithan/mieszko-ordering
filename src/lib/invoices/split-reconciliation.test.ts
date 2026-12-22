import {expect,it} from "vitest";
import {reviewSplitFinancials,type SplitBill,type SplitReceipt,type SplitEdge} from "./split-reconciliation";
const b=(row:number,item:string,quantity:string,cost:string):SplitBill=>({row,item,quantity,cost});
const r=(importId:string,item:string,available:string,reportedCost:string|null,blocked=false):SplitReceipt=>({importId,row:2,item,available,reportedCost,blocked});
const e=(invoiceRow:number,importId:string,quantity:string):SplitEdge=>({invoiceRow,importId,receiptRow:2,quantity});
it("recalculates split 20 units, 12 then 8, without counting any receipt twice",()=>{
  const bills=[b(2,"A","20","2.50")],receipts=[r("10","A","12","2.50"),r("11","A","8","2.50")];
  const first=reviewSplitFinancials(bills,receipts,[e(2,"10","12")],true);
  expect(first.rows[0]).toMatchObject({allocated:"12",remaining:"8",invoiceNet:"50",allocatedNet:"30",unallocatedNet:"20",receiptNet:"30",priceEffect:"0",difference:"20",status:"Partially allocated"});
  const next=reviewSplitFinancials(bills,receipts,[e(2,"10","12"),e(2,"11","8")],true);
  expect(next.summary).toMatchObject({invoiceNet:"50",allocatedNet:"50",unallocatedNet:"0",receiptNet:"50",difference:"0",issueLines:0});
});
it("preserves quantity and price effects and opposing signed differences",()=>{
  const review=reviewSplitFinancials([b(2,"A","12","2.50")],[r("10","A","10","2.30")],[e(2,"10","10")],true);
  expect(review.rows[0]).toMatchObject({unallocatedNet:"5",priceEffect:"2",difference:"7"});
  const opposing=reviewSplitFinancials([b(2,"A","5","3"),b(3,"B","5","3")],
    [r("10","A","5","2"),r("11","B","5","4")],[e(2,"10","5"),e(3,"11","5")],true);
  expect(opposing.summary).toMatchObject({difference:"0",positive:"5",negative:"-5",positiveLines:1,negativeLines:1,issueLines:2});
});
it("does not display unverified prices, stale sources, missing costs, or capacity conflicts as known money",()=>{
  for(const [receipts,basis] of [[[],true],[[r("10","A","10",null)],true],[[r("10","A","9","2")],true],[[r("10","A","10","2",true)],true],[[r("10","A","10","2")],false]] as [SplitReceipt[],boolean][]){
    const review=reviewSplitFinancials([b(2,"A","10","2")],receipts,[e(2,"10","10")],basis);
    expect(review.rows[0].difference).toBeNull();
    expect(review.summary?.unknownLines).toBe(1);
  }
});
it("retains decimal weight and separate missing links, never interprets as physical shortages",()=>{
  const review=reviewSplitFinancials([b(2,"A","10.5","4")],[r("10","A","10","4")],[e(2,"10","10")],true);
  expect(review.rows[0]).toMatchObject({remaining:"0.5",unallocatedNet:"2",difference:"2"});
  const absent=reviewSplitFinancials([b(2,"A","10","4")],[],[],true);
  expect(absent.rows[0]).toMatchObject({status:"Unallocated",unallocatedNet:"40",difference:null});
});
it("rejects duplicate links and hides comparison when candidate limit is reached",()=>{
  expect(reviewSplitFinancials([b(2,"A","10","2")],[r("10","A","10","2")],[e(2,"10","5"),e(2,"10","5")],true).state).toBe("invalid");
  const review=reviewSplitFinancials([b(2,"A","10","2")],[r("10","A","10","2")],[e(2,"10","10")],true,true);
  expect(review.rows[0].difference).toBeNull();
});
