import Decimal from "decimal.js";
import type {OrderItemSupplierQuote} from "@/types/orderSheet";
import {wholeCaseEstimate} from "@/components/order-sheet/seasonal-planning";
const Exact=Decimal.clone({precision:60});

export type ComparedQuote=OrderItemSupplierQuote&{
  currentNet:string|null;currentPack:string|null;active:boolean;effectiveOn:string|null;validUntil:string|null;
};
export type PlanInput={store:string;storeId:number;itemCode:string;description:string;quantity:string;barcode:string|null;
  barcodeDay:string|null;active:boolean;quotes:ComparedQuote[]};
export function buildCasePlan(rows:PlanInput[],deliveryDay:string){
  const groups=new Map<string,{store:string;supplier:string;cases:Decimal;units:Decimal;net:Decimal}>();
  const ready:Array<{store:string;supplier:string;itemCode:string;description:string;barcode:string|null;barcodeDay:string|null;
    supplierCode:string;quantity:string;pack:string;cases:string;units:string;surplus:string;net:string;unitNet:string;validUntil:string;sourceDay:string}>=[];
  const review:Array<{store:string;itemCode:string;description:string;quantity:string;reason:string}>=[];
  for(const row of rows){
    const {store,itemCode,description,quantity}=row;
    const q={store,itemCode,description,quantity};
    const valid=(x:string|null)=>x!==null&&/^\d{1,18}(?:\.\d{1,6})?$/.test(x);
    if(!valid(quantity)){review.push({...q,reason:"Invalid or negative order quantity"});continue;}
    if(new Exact(quantity).isZero())continue;
    if(!row.active){review.push({...q,reason:"Inactive shop or product"});continue;}
    const comparable=row.quotes.filter(quote=>quote.active&&valid(quote.netPrice)&&valid(quote.currentNet)&&
      new Exact(quote.netPrice!).eq(quote.currentNet!)&&quote.caseSize?.trim()===quote.currentPack?.trim()&&
      quote.effectiveOn&&(!quote.validUntil||quote.validUntil>=deliveryDay));
    const best=wholeCaseEstimate(comparable,quantity);
    if(!best){review.push({...q,reason:"No saved whole-case quote matches an active, locally valid price and pack through delivery"});continue;}
    const source=comparable.find(c=>c===best.quote)!;
    ready.push({...q,barcode:row.barcode,barcodeDay:row.barcodeDay,supplier:source.supplierName,
      supplierCode:source.supplierProductCode!,pack:best.pack,cases:best.cases.toFixed(),units:best.units.toFixed(),
      surplus:best.excess.toFixed(),net:best.cost.toFixed(4),unitNet:source.currentNet!,
      sourceDay:source.effectiveOn!,validUntil:source.validUntil??"Not specified"});
    const key=row.storeId+":"+source.supplierId;
    const group=groups.get(key)??{store,supplier:source.supplierName,cases:new Exact(0),units:new Exact(0),net:new Exact(0)};
    group.cases=group.cases.plus(best.cases);group.units=group.units.plus(best.units);group.net=group.net.plus(best.cost);
    groups.set(key,group);
  }
  return {ready,review,summary:[...groups.values()].map(g=>({store:g.store,supplier:g.supplier,cases:g.cases.toFixed(),units:g.units.toFixed(),net:g.net.toFixed(4)}))};
}
