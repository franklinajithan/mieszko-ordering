import Decimal from "decimal.js";
import type {OrderEvidenceLine} from "./order-evidence-input";

const Exact=Decimal.clone({precision:60});
export type ReceiptBalanceLine={import_id:string;delivery_ref:string;business_day?:string;item_code:string|null;quantity:string};
export function openOrderBalance(lines:OrderEvidenceLine[],receipts:ReceiptBalanceLine[],verified:boolean){
  if(!verified)return {state:"verify" as const,rows:[]};
  const sources=new Map<string,string>();
  for(const row of receipts){
    const source=row.import_id+":"+(row.business_day??""), prior=sources.get(row.delivery_ref);
    if(prior!==undefined&&prior!==source)return {state:"overlap" as const,rows:[]};
    sources.set(row.delivery_ref,source);
  }
  if(!receipts.length)return {state:"empty" as const,rows:[]};
  const totals=new Map<string,Decimal>(),invalid=new Set<string>();
  for(const row of receipts){
    if(row.item_code===null)continue;
    if(!/^\d{1,30}(?:\.\d{1,6})?$/.test(row.quantity)){invalid.add(row.item_code);continue;}
    totals.set(row.item_code,(totals.get(row.item_code)??new Exact(0)).plus(row.quantity));
  }
  const rows=lines.map(line=>{
    const received=invalid.has(line.itemCode)?undefined:totals.get(line.itemCode);
    const remaining=received===undefined?null:new Exact(line.quantity).minus(received);
    return {itemCode:line.itemCode,ordered:line.quantity,received:received?.toFixed()??null,
      remaining:remaining===null?null:(remaining.gt(0)?remaining.toFixed():"0"),
      excess:remaining?.lt(0)?remaining.negated().toFixed():null};
  });
  return {state:"ready" as const,rows,unkeyed:receipts.some(row=>row.item_code===null)};
}
