type Receipt = {reference:string;import_id:string;matches:string[]};
type HandoffRow = {
  review:{version:number;refs:string[]}|null;
  references:string[];
  invoices:{reference:string;invoice_id:string|null}[];
  repeated_references:string[];
  exact:Receipt[];
};

export function paymentBookHandoffTarget(row:HandoffRow): {target:Receipt;reason:null} | {target:null;reason:string} {
  const refs=row.review?.refs;
  if(!refs?.length) return {target:null,reason:"Save a working-copy review containing verified invoice references."};
  if(refs.length!==row.references.length || !refs.every(ref=>row.references.includes(ref))){
    return {target:null,reason:"Reviewed references differ from the immutable source. Reverify the source and delivery outside this preview."};
  }
  if(row.repeated_references.some(ref=>refs.includes(ref))){
    return {target:null,reason:"At least one reference appears on more than one source row. Resolve the duplicate before preparing a handoff."};
  }
  if(!refs.every(ref=>row.invoices.some(i=>i.reference===ref&&i.invoice_id))){
    return {target:null,reason:"At least one reviewed reference has no matching invoice register entry."};
  }
  const target=row.exact[0];
  if(!target || row.exact.length!==1 || !refs.every(ref=>target.matches.includes(ref))){
    return {target:null,reason:"One exact delivery must cover all reviewed references. Same-day candidates and split or partial matches are not enough."};
  }
  return {target,reason:null};
}
