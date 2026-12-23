export type RefreshRow={index:number;store:string;delivery:string;lifecycle:string;status:string;available:boolean;observedAt:string|null};
export function refreshResult(rows:RefreshRow[],store:string,delivery:string){
 const exact=rows.filter(r=>r.store===store&&r.delivery===delivery);if(exact.length!==1)return null;
 const r=exact[0];return r.available&&r.status==='DOWNLOADED'&&r.observedAt&&['Open','Closed'].includes(r.lifecycle)?r:null;
}
