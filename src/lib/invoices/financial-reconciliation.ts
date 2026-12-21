import Decimal from "decimal.js";
const D=Decimal.clone({precision:60,rounding:Decimal.ROUND_HALF_UP});
type Amount=string|null|undefined;
export function unsignedDecimal(value:Amount) {
  return typeof value==="string" && /^\d{1,20}(?:\.\d{1,12})?$/.test(value) ? new D(value):null;
}
export function vatRate(value:Amount) {
  const rate=unsignedDecimal(value?.trim().replace(/%$/,""));
  return rate?.lte(100)?rate:null;
}
export type TaxLine={id:string;net:Amount;rate:Amount};
export type HeaderAdjustment={amount:Amount;rate:Amount;kind:"charge"|"discount"};
export type FinancialInput={lines:TaxLine[];adjustments:HeaderAdjustment[];printed:{net:Amount;vat:Amount;gross:Amount};basisConfirmed:boolean;rounding:"line"|"rate"};
// All line totals are AFTER line discounts; only separately applied header adjustments belong here.
// This is an arithmetic review, not a tax determination or booking approval.
export function reconcileFinancials(input:FinancialInput) {
  const issues:string[]=[];
  if(!input.basisConfirmed)issues.push("Verify net lines after line discounts, all header adjustments and VAT rounding against the original.");
  if(!input.lines.length)issues.push("No invoice lines.");
  const buckets=new Map<string,{net:Decimal;lineVat:Decimal}>();
  const ids=new Set<string>();
  let totalNet=new D(0);
  function add(net:Decimal,rate:Decimal){
    const key=rate.toFixed(),group=buckets.get(key)??{net:new D(0),lineVat:new D(0)};
    group.net=group.net.plus(net);
    group.lineVat=group.lineVat.plus(net.mul(rate).div(100).toDecimalPlaces(2));
    buckets.set(key,group);totalNet=totalNet.plus(net);
  }
  for(const line of input.lines){
    if(ids.has(line.id)){issues.push("Duplicate line "+line.id);continue;}
    ids.add(line.id);
    const net=unsignedDecimal(line.net),rate=vatRate(line.rate);
    if(!net||!rate){issues.push("Missing or invalid net/VAT on line "+line.id);continue;}
    add(net,rate);
  }
  for(const a of input.adjustments){
    const amount=unsignedDecimal(a.amount),rate=vatRate(a.rate);
    if(!amount||(!amount.isZero()&&!rate)){issues.push("Unverified header "+a.kind+" amount or VAT rate.");continue;}
    if(!amount.isZero()&&rate)add(a.kind==="discount"?amount.negated():amount,rate);
  }
  if([...buckets.values()].some(b=>b.net.lt(0)))issues.push("Negative VAT bucket: check header discount allocation.");
  const printed={net:unsignedDecimal(input.printed.net),vat:unsignedDecimal(input.printed.vat),gross:unsignedDecimal(input.printed.gross)};
  if(Object.values(printed).some(v=>v===null))issues.push("Printed totals incomplete.");
  if(issues.length)return {state:"review" as const,issues,buckets:[],totals:null};
  let totalVat=new D(0);
  const rates=[...buckets].sort((a,b)=>new D(a[0]).cmp(b[0])).map(([rate,b])=>{
    const vat=input.rounding==="line"?b.lineVat:b.net.mul(rate).div(100).toDecimalPlaces(2);
    totalVat=totalVat.plus(vat);
    return {rate,net:b.net.toFixed(),vat:vat.toFixed(2),gross:b.net.plus(vat).toFixed()};
  });
  const gross=totalNet.plus(totalVat);
  const delta={net:printed.net!.minus(totalNet).toFixed(),vat:printed.vat!.minus(totalVat).toFixed(),gross:printed.gross!.minus(gross).toFixed()};
  const state=Object.values(delta).every(x=>new D(x).isZero())?"agrees" as const:"differs" as const;
  return {state,issues,buckets:rates,totals:{net:totalNet.toFixed(),vat:totalVat.toFixed(2),gross:gross.toFixed(),delta}};
}
