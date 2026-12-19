export type ExactSupplierObservation={code:string;import_id:string;row:number;day:string;reused:boolean};
export function catalogueSuggestion(matches:ExactSupplierObservation[]){
  if(!matches.length)return {status:"none" as const};
  if(matches.length!==1||matches[0].reused)return {status:"conflict" as const};
  return {status:"candidate" as const,evidence:matches[0]};
}
