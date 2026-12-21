import Decimal from "decimal.js";
import {unsignedDecimal} from "./financial-reconciliation";
const D=Decimal.clone({precision:60});
export type Unit="each"|"case"|"kg"|"g";
export type QuantityBasis={unit:Unit;pack?:string|null;packVerified?:boolean};
export function quantityFactor(basis:QuantityBasis):{dimension:"count"|"weight";factor:Decimal}|null{
  if(basis.unit==="each")return {dimension:"count",factor:new D(1)};
  if(basis.unit==="kg")return {dimension:"weight",factor:new D(1)};
  if(basis.unit==="g")return {dimension:"weight",factor:new D("0.001")};
  const pack=unsignedDecimal(basis.pack);
  return basis.packVerified&&pack?.isInteger()&&pack.gt(0)&&pack.lte(100000)?{dimension:"count",factor:pack}:null;
}
export type AllocationLine={id:string;store:string;supplier:string;item:string;quantity:string;basis:QuantityBasis};
export type Allocation={invoiceLine:string;receiptLine:string;invoiceQuantity:string;receiptQuantity:string};
export function reviewLineAllocations(invoices:AllocationLine[],receipts:AllocationLine[],allocations:Allocation[]){
  const errors:string[]=[];
  const bill=new Map(invoices.map(x=>[x.id,x])),received=new Map(receipts.map(x=>[x.id,x]));
  const billedUsed=new Map<string,Decimal>(),receiptUsed=new Map<string,Decimal>(),pairs=new Set<string>();
  if(bill.size!==invoices.length||received.size!==receipts.length)errors.push("Repeated source identity");
  for(const x of [...invoices,...receipts]){
    if(!x.id||!x.store||!x.supplier||!x.item||!unsignedDecimal(x.quantity)||!quantityFactor(x.basis))errors.push("Unverified source line "+x.id);
  }
  for(const a of allocations){
    const i=bill.get(a.invoiceLine),r=received.get(a.receiptLine),iq=unsignedDecimal(a.invoiceQuantity),rq=unsignedDecimal(a.receiptQuantity);
    if(!i||!r||i.store!==r.store||i.supplier!==r.supplier||i.item!==r.item||!iq?.gt(0)||!rq?.gt(0)){errors.push("Allocation has unmatched scope, item or quantity");continue;}
    const f=quantityFactor(i.basis),g=quantityFactor(r.basis);
    if(!f||!g||f.dimension!==g.dimension||!iq.mul(f.factor).eq(rq.mul(g.factor))){errors.push("Allocation unit conversion not verified");continue;}
    const pair=JSON.stringify([i.id,r.id]);
    if(pairs.has(pair)){errors.push("Duplicate allocation pair");continue;}pairs.add(pair);
    billedUsed.set(i.id,(billedUsed.get(i.id)??new D(0)).plus(iq));
    receiptUsed.set(r.id,(receiptUsed.get(r.id)??new D(0)).plus(rq));
  }
  const balance=(lines:AllocationLine[],used:Map<string,Decimal>)=>lines.map(x=>{
    const qty=unsignedDecimal(x.quantity),allocated=used.get(x.id)??new D(0),remaining=qty?.minus(allocated);
    if(remaining?.lt(0))errors.push("Overallocated source line "+x.id);
    return {id:x.id,allocated:allocated.toFixed(),remaining:remaining?.toFixed()??null};
  });
  const invoiceBalances=balance(invoices,billedUsed),receiptBalances=balance(receipts,receiptUsed);
  return errors.length?{state:"review" as const,errors,invoiceBalances:[],receiptBalances:[]}:
    {state:"preview" as const,errors,invoiceBalances,receiptBalances};
}
