import Decimal from "decimal.js";
const D=Decimal.clone({precision:70});
export type SplitBill={row:number;item:string;quantity:string;cost:string};
export type SplitReceipt={importId:string;row:number;item:string;available:string;blocked:boolean;reportedCost:string|null};
export type SplitEdge={invoiceRow:number;importId:string;receiptRow:number;quantity:string};
const decimal=(value:string|null|undefined)=>typeof value==="string"&&/^\d{1,20}(?:\.\d{1,12})?$/.test(value)?new D(value):null;
const key=(id:string,row:number)=>id+":"+row;
const sum=(values:Decimal[])=>values.reduce((a,b)=>a.plus(b),new D(0));

// Recalculate from immutable approved links, never inferred matches or drafts.
// An unaffiliated, replaced or over-consumed receipt is unresolved evidence.
// All reported costs are conditional on an explicitly verified comparable basis.
export function reviewSplitFinancials(bills:SplitBill[],receipts:SplitReceipt[],edges:SplitEdge[],basis:boolean,limited=false){
  const receiptMap=new Map(receipts.map(r=>[key(r.importId,r.row),r]));
  const billMap=new Map(bills.map(l=>[l.row,l]));
  const used=new Map<string,Decimal>(),pairs=new Set<string>(),issues:string[]=[];
  if(receiptMap.size!==receipts.length||billMap.size!==bills.length)issues.push("Repeated source identity");
  for(const e of edges){
    const k=key(e.importId,e.receiptRow),pair=e.invoiceRow+":"+k,q=decimal(e.quantity);
    if(!q?.gt(0)||!billMap.has(e.invoiceRow)||pairs.has(pair)){issues.push("Invalid or duplicate approved link "+pair);continue;}
    pairs.add(pair);
    used.set(k,(used.get(k)??new D(0)).plus(q));
  }
  if(issues.length)return {state:"invalid" as const,issues,rows:[],summary:null};
  const rows=bills.map(b=>{
    const qty=decimal(b.quantity),cost=decimal(b.cost);
    const links=edges.filter(e=>e.invoiceRow===b.row);
    const allocated=sum(links.map(e=>decimal(e.quantity)!));
    const remaining=qty?.minus(allocated);
    const invoiceNet=qty&&cost?qty.mul(cost):null;
    const unallocatedNet=remaining&&cost&&remaining.gte(0)?remaining.mul(cost):null;
    const allocatedNet=cost?allocated.mul(cost):null;
    let evidenceUnknown=limited,priceUnknown=false,priceDifferences=0;
    const receiptValues:Decimal[]=[];
    for(const e of links){
      const k=key(e.importId,e.receiptRow),r=receiptMap.get(k),cap=decimal(r?.available),rc=decimal(r?.reportedCost);
      if(!r||r.blocked||r.item!==b.item||!cap||used.get(k)!.gt(cap)){evidenceUnknown=true;continue;}
      if(!rc){priceUnknown=true;continue;}
      if(cost&&!rc.eq(cost))priceDifferences++;
      receiptValues.push(decimal(e.quantity)!.mul(rc));
    }
    // No links means there is no receipt comparison, even though the allocated quantity is known.
    const comparable=basis&&!evidenceUnknown&&!priceUnknown&&links.length>0&&remaining?.gte(0)&&cost!==null;
    const receiptNet=comparable?sum(receiptValues):null;
    const priceEffect=receiptNet&&allocatedNet?allocatedNet.minus(receiptNet):null;
    const difference=receiptNet&&invoiceNet?invoiceNet.minus(receiptNet):null;
    const status=!qty||!cost||!remaining||remaining.lt(0)?"Invalid":evidenceUnknown?"Source review required":
      !links.length?"Unallocated":!basis?"Verify price basis":priceUnknown?"Price unavailable":
      remaining.gt(0)?"Partially allocated":priceDifferences?"Price differs":"Agrees";
    return {row:b.row,item:b.item,quantity:b.quantity,allocated:allocated.toFixed(),remaining:remaining?.toFixed()??null,
      invoiceNet:invoiceNet?.toFixed()??null,allocatedNet:allocatedNet?.toFixed()??null,
      unallocatedNet:unallocatedNet?.toFixed()??null,receiptNet:receiptNet?.toFixed()??null,
      priceEffect:priceEffect?.toFixed()??null,difference:difference?.toFixed()??null,
      priceDifferences:basis&&!evidenceUnknown?priceDifferences:null,status};
  });
  const totals=(field:"invoiceNet"|"allocatedNet"|"unallocatedNet"|"receiptNet"|"priceEffect"|"difference")=>{
    if(!rows.length||rows.some(r=>r[field]===null||r.status==="Invalid"))return null;
    return sum(rows.map(r=>new D(r[field]!))).toFixed();
  };
  const comparable=rows.filter(r=>r.difference!==null);
  const positive=comparable.filter(r=>new D(r.difference!).gt(0));
  const negative=comparable.filter(r=>new D(r.difference!).lt(0));
  const summary={invoiceNet:totals("invoiceNet"),allocatedNet:totals("allocatedNet"),unallocatedNet:totals("unallocatedNet"),
    receiptNet:totals("receiptNet"),priceEffect:totals("priceEffect"),difference:totals("difference"),
    positive:sum(positive.map(r=>new D(r.difference!))).toFixed(),negative:sum(negative.map(r=>new D(r.difference!))).toFixed(),
    positiveLines:positive.length,negativeLines:negative.length,unknownLines:rows.length-comparable.length,
    issueLines:rows.filter(r=>r.status!=="Agrees").length};
  return {state:"review" as const,issues,rows,summary};
}
