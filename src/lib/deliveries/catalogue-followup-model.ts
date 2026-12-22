import Decimal from "decimal.js";
export const catalogueClassifications=["unresolved","existing","additional_barcode","store_outdated","different_variant","genuinely_new","supplier_correction","description_correction"] as const;
export type CatalogueClassification=typeof catalogueClassifications[number];
export const proposalFields=["barcode","description","brand","size","pack","unit","supplierCode","invoiceRef","invoiceQuantity","invoiceLineNet","caseCost","unitCost","vat","department","retail","knownCode","photoRef"] as const;
export type ProposalField=typeof proposalFields[number];
export type CatalogueProposal=Record<ProposalField,string|null>&{classification:CatalogueClassification};
export type Stage="draft"|"approved"|"ho_confirmed"|"download_failed"|"downloaded"|"rescan_verified";
export type CatalogueAction="draft"|"approve"|"ho_confirmed"|"download_failed"|"downloaded"|"verify_rescan"|"reopen";
export function catalogueStage(previous:Stage|null,action:CatalogueAction):Stage|null{
 if(action==="draft")return previous===null||previous==="draft"?"draft":null;
 if(action==="reopen")return previous!==null&&previous!=="draft"?"draft":null;
 if(action==="approve")return previous==="draft"?"approved":null;
 if(action==="ho_confirmed")return previous==="approved"?"ho_confirmed":null;
 if(action==="download_failed"||action==="downloaded")return previous==="ho_confirmed"||previous==="download_failed"?action:null;
 if(action==="verify_rescan")return previous==="downloaded"?"rescan_verified":null;
 return null;
}
const numericFields=new Set<ProposalField>(["invoiceQuantity","invoiceLineNet","caseCost","unitCost","vat","retail","pack"]);
export function validateProposal(p:CatalogueProposal,approve:boolean){
 if(!catalogueClassifications.includes(p.classification))return false;
 for(const k of proposalFields){
  const v=p[k];
  if(v!==null&&(typeof v!=="string"||!v.trim()||v.length>200||/\p{Cc}/u.test(v)))return false;
  if(v!==null&&numericFields.has(k)&&!/^\d{1,15}(?:\.\d{1,6})?$/.test(v))return false;
 }
 if(p.barcode!==null&&!/^\d{8,14}$/.test(p.barcode))return false;
 if(p.vat!==null&&new Decimal(p.vat).gt(100))return false;
 if(p.pack!==null&&new Decimal(p.pack).lte(0))return false;
 if(p.unit!==null&&!["each","case","kg","g"].includes(p.unit))return false;
 if(!approve)return true;
 if(p.classification==="unresolved"||!p.barcode||!p.description||!p.supplierCode||!p.invoiceRef||!p.unit||
 p.invoiceQuantity===null||p.invoiceLineNet===null||p.unitCost===null||p.vat===null||p.pack===null||!p.department)return false;
 if(new Decimal(p.invoiceQuantity).lte(0))return false;
 if(p.classification==="genuinely_new")return p.knownCode===null;
 if(p.classification==="different_variant")return false; // requires reclassification as genuinely new or existing after variant check
 return p.knownCode!==null;
}
export function validNote(v:string,max=1000){return v.trim().length>0&&v.length<=max&&!/\p{Cc}/u.test(v);}

// Retail is entered on the same net unit basis as invoice cost; unknown inputs remain unknown.
export function proposalMargin(p:CatalogueProposal){
 if(p.retail===null||p.unitCost===null||!validateProposal(p,false)||new Decimal(p.retail).lte(0))return null;
 return new Decimal(p.retail).minus(p.unitCost).div(p.retail).times(100).toFixed(2);
}
