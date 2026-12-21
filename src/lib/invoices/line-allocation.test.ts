import {it,expect} from "vitest";
import {reviewLineAllocations,type AllocationLine} from "./line-allocation";
const make=(id:string,quantity:string,store="Hayes"):AllocationLine=>({id,store,supplier:"0004",item:"000123",quantity,basis:{unit:"each"}});
it("allocates two invoices across split deliveries without double counting",()=>{
  const invoices=[make("A:1","12"),make("B:1","10")],receipts=[make("D1:1","15"),make("D2:1","5")];
  const allocations=[{invoiceLine:"A:1",receiptLine:"D1:1",invoiceQuantity:"12",receiptQuantity:"12"},{invoiceLine:"B:1",receiptLine:"D1:1",invoiceQuantity:"3",receiptQuantity:"3"},{invoiceLine:"B:1",receiptLine:"D2:1",invoiceQuantity:"5",receiptQuantity:"5"}];
  expect(reviewLineAllocations(invoices,receipts,allocations)).toMatchObject({state:"preview",invoiceBalances:[{id:"A:1",remaining:"0"},{id:"B:1",remaining:"2"}]});
  expect(reviewLineAllocations(invoices,receipts,[...allocations,{...allocations[2],invoiceLine:"A:1"}]).state).toBe("review");
  expect(reviewLineAllocations(invoices,receipts,[...allocations,allocations[0]]).state).toBe("review");
});
it("rejects cross-store or nonmatching products, requires attested packs, and preserves decimal weights",()=>{
  const invoice={...make("A","2","Watford"),basis:{unit:"case" as const,pack:"12",packVerified:true}},receipt=make("D","24","Watford");
  const a={invoiceLine:"A",receiptLine:"D",invoiceQuantity:"2",receiptQuantity:"24"};
  expect(reviewLineAllocations([invoice],[receipt],[a]).state).toBe("preview");
  expect(reviewLineAllocations([{...invoice,basis:{...invoice.basis,packVerified:false}}],[receipt],[a]).state).toBe("review");
  expect(reviewLineAllocations([invoice],[{...receipt,store:"Hayes"}],[a]).state).toBe("review");
  expect(reviewLineAllocations([invoice],[{...receipt,item:"unknown-barcode"}],[a]).state).toBe("review");
  expect(reviewLineAllocations([{...invoice,quantity:"10.5",basis:{unit:"kg"}}],[{...receipt,quantity:"10000",basis:{unit:"g"}}],[{...a,invoiceQuantity:"10",receiptQuantity:"10000"}]).invoiceBalances[0]?.remaining).toBe("0.5");
});
