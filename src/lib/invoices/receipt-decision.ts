import Decimal from "decimal.js";

const Value = Decimal.clone({precision:60});
export type ReceiptBasis = "each"|"case"|"kg";
export function receiptDecision(billed:string,actual:string,basis:ReceiptBasis){
  if (![billed,actual].every(x=>/^\d{1,20}(?:\.\d{1,6})?$/.test(x))) return null;
  const expected=new Value(billed), received=new Value(actual);
  if(expected.isZero() || (basis!=="kg"&&(!expected.isInteger()||!received.isInteger()))) return null;
  const delta=received.minus(expected);
  const values={billed:expected.toFixed(),actual:received.toFixed(),difference:delta.abs().toFixed()};
  if(delta.isZero()) return {...values,status:"agrees",sameInvoiceValue:true} as const;
  if(delta.gt(0)) return {...values,status:basis==="kg"?"uncharged_weight":"free_quantity",sameInvoiceValue:true} as const;
  if(basis==="kg"&&delta.abs().lte("0.100")) return {...values,status:"within_tolerance",sameInvoiceValue:true} as const;
  return {...values,status:"shortage_review",sameInvoiceValue:false} as const;
}
