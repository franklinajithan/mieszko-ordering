import Decimal from "decimal.js";
import {quantityFactor} from "./line-allocation";
import type { ExtractedInvoice } from "./scan-extraction";

type DraftLine = ExtractedInvoice["lines"][number];
export type ReceiptEvidenceLine = {
  row:number; item_code:string|null; barcode:string|null; supplier_code:string|null;
  product_name?:string|null; quantity:string; unit:string|null; unit_cost:string|null; case_size?:string|null;
};
const D = Decimal.clone({ precision:60 });
function decimal(value:string|null) {
  return value!==null && /^\d{1,20}(?:\.\d{1,12})?$/.test(value) ? new D(value) : null;
}
function basis(value:string|null) {
  const unit=value?.trim().toLowerCase();
  if(unit && ["each","ea","piece","pieces","pcs","szt","unit","units"].includes(unit)) return "each";
  if(unit && ["case","cases","carton","cartons"].includes(unit)) return "case";
  if(unit && ["kg","kilogram","kilograms"].includes(unit)) return "kg";
  if(unit && ["g","gram","grams"].includes(unit)) return "g";
  return null;
}
const label = {
  no_identifier:"No exact identifier on the draft line",
  not_found:"No matching receipt evidence",
  conflict:"Barcode and supplier code do not agree",
  incomplete:"Only one identifier checked; review the other",
  ambiguous:"Multiple receipt rows match",
  repeated:"The same receipt row matched more than one invoice line",
  match:"Exact identifier match",
} as const;
type State = keyof typeof label;
type NetEffects = { invoiceNet:string; scannedNet:string; gap:string; quantityEffect:string; costEffect:string; residual:string };
export type DraftMatch = { invoiceRow:number; line:DraftLine; receipt:ReceiptEvidenceLine|null; state:State; label:string;
  quantityCheck:string|null; costCheck:string|null; netEffects:NetEffects|null; quantityDifference:string|null; quantityDimension:"count"|"weight"|null };

function indexed(list:ReceiptEvidenceLine[], key:"barcode"|"supplier_code") {
  const map=new Map<string,ReceiptEvidenceLine[]>();
  for(const line of list) {
    const value=line[key]?.trim();
    if(value) {
      const rows=map.get(value);
      if(rows) rows.push(line); else map.set(value,[line]);
    }
  }
  return map;
}
export function matchDraftToReceipt(lines: DraftLine[], evidence:ReceiptEvidenceLine[], confirmedBasis = false, confirmedPacks = false) {
  const barcodes=indexed(evidence,"barcode"), supplier=indexed(evidence,"supplier_code");
  const matches:DraftMatch[]=lines.map((line,index)=>{
    const barcode=line.barcode?.trim(), code=line.supplierProductCode?.trim();
    const b=(barcode?barcodes.get(barcode):null)??[], s=(code?supplier.get(code):null)??[];
    let state:State="not_found";
    let candidate:ReceiptEvidenceLine|null=null;
    if(!barcode&&!code) state="no_identifier";
    else if(barcode&&code) {
      if(b.length&&s.length) {
        const rows=new Set(s.map(x=>x.row)), both=b.filter(x=>rows.has(x.row));
        if(both.length===1) {candidate=both[0];state="match";}
        else state=both.length?"ambiguous":"conflict";
      } else if(b.length||s.length) {
        const found=b.length?b:s;
        if(found.length===1) {
          candidate=found[0];
          state=(b.length?candidate.supplier_code:candidate.barcode)?"conflict":"incomplete";
        } else state="ambiguous";
      }
    } else {
      const found=barcode?b:s;
      if(found.length===1) {candidate=found[0];state="match";}
      else if(found.length>1) state="ambiguous";
    }
    return {invoiceRow:index+1,line,receipt:candidate,state,label:label[state],quantityCheck:null,costCheck:null,netEffects:null,quantityDifference:null,quantityDimension:null};
  });
  const uses=new Map<number,number>();
  for(const m of matches) if(m.receipt && m.state==="match") uses.set(m.receipt.row,(uses.get(m.receipt.row)??0)+1);
  const used=new Set<number>();
  for(const m of matches) {
    const r=m.receipt;
    if(!r||m.state!=="match") continue;
    if((uses.get(r.row)??0)>1) {m.state="repeated";m.label=label.repeated;continue;}
    used.add(r.row);
    if(!confirmedBasis) {
      m.quantityCheck="Confirm comparable units before comparing";
      m.costCheck="Confirm comparable units and net prices";
      continue;
    }
    const a=basis(m.line.unit), b=basis(r.unit), iq=decimal(m.line.quantity), rq=decimal(r.quantity);
    const invoiceCost=decimal(m.line.netUnitCost), receiptCost=decimal(r.unit_cost);
    const af=a&&quantityFactor({unit:a,pack:m.line.packSize,packVerified:confirmedPacks}), bf=b&&quantityFactor({unit:b,pack:r.case_size,packVerified:confirmedPacks});
    if(!af||!bf||af.dimension!==bf.dimension) {
      m.quantityCheck="Unit basis unverified";
      m.costCheck="Unit basis unverified";
      continue;
    }
    const asQty=(qty:Decimal, factor:Decimal)=>qty.mul(factor);
    if(iq&&rq){m.quantityDifference=asQty(iq,af.factor).minus(asQty(rq,bf.factor)).toFixed();m.quantityDimension=af.dimension;}
    m.quantityCheck=!iq||!rq?"Quantity unreadable or absent":asQty(iq,af.factor).eq(asQty(rq,bf.factor))?"Reported quantities agree":"Reported quantity differs";
    const perUnit=(cost:Decimal,factor:Decimal)=>cost.div(factor);
    m.costCheck=!invoiceCost||!receiptCost?"Reported cost unavailable":
      perUnit(invoiceCost,af.factor).eq(perUnit(receiptCost,bf.factor))?"Reported costs agree":"Reported cost differs";
    // Don't invent a printed net line total or imply a confirmed physical shortage.
    const printedNet=decimal(m.line.netLineTotal);
    if(iq&&rq&&invoiceCost&&receiptCost&&printedNet) {
      const billed=asQty(iq,af.factor), scanned=asQty(rq,bf.factor), invoiceRate=perUnit(invoiceCost,af.factor), scanRate=perUnit(receiptCost,bf.factor);
      const scannedNet=scanned.mul(scanRate), gap=printedNet.minus(scannedNet);
      const quantityEffect=billed.minus(scanned).mul(invoiceRate);
      const costEffect=scanned.mul(invoiceRate.minus(scanRate));
      m.netEffects={invoiceNet:printedNet.toFixed(),scannedNet:scannedNet.toFixed(),gap:gap.toFixed(),
        quantityEffect:quantityEffect.toFixed(),costEffect:costEffect.toFixed(),
        residual:gap.minus(quantityEffect).minus(costEffect).toFixed()};
    }
  }
  return { rows:matches, unpaired:evidence.filter(line=>!used.has(line.row)) };
}


// Present discrepancies per verified unit dimension, independently of whether the price was readable.
export function isWeightedDraft(m:DraftMatch){return basis(m.line.unit)==="kg"||basis(m.line.unit)==="g"||basis(m.receipt?.unit??null)==="kg"||basis(m.receipt?.unit??null)==="g";}
export function ordinaryShortageCandidate(m:DraftMatch){
  if(isWeightedDraft(m))return false;
  const u=basis(m.line.unit);
  return (m.state==="not_found"&&(u==="each"||u==="case"))||(m.state==="match"&&m.quantityDimension==="count"&&m.quantityDifference!==null&&new D(m.quantityDifference).gt(0));
}
export function draftDescriptionCheck(m:DraftMatch){
  if(m.state!=="match"||!m.receipt)return "Verify product identity first";
  const normal=(x:string|null|undefined)=>x?.trim().replace(/\s+/g," ").toLowerCase()??"";
  const a=normal(m.line.description),b=normal(m.receipt.product_name);
  return !a||!b?"Description missing":a===b?"Descriptions agree":"Descriptions differ";
}
export function draftSupplierCheck(m:DraftMatch){
  if(!m.receipt||m.state!=="match")return m.label;
  const a=m.line.supplierProductCode?.trim(),b=m.receipt.supplier_code?.trim();
  return !a||!b?"Supplier code missing":a===b?"Supplier codes agree":"Supplier codes differ";
}
