import {WorkbookGrid} from "@/components/grid/workbook-grid";
import {followupStatuses} from "@/lib/invoices/claim-followup-model";
import type {FollowupRow} from "@/lib/invoices/claim-followups";

export function ClaimFollowupGrid({rows,canExport=false}:{rows:FollowupRow[];canExport?:boolean}){
 return <>
  {rows.length>100&&<p role="status">More than 100 claims match this view. Only the first 100 are displayed.</p>}
  <WorkbookGrid title="Sent claims and follow-up dates" scopeLabel="First 100 matching claims · verified credit attribution only" canExport={canExport}
   columns={[{key:"store",label:"Store"},{key:"supplier",label:"Supplier"},{key:"invoice",label:"Invoice"},{key:"item",label:"ItemCode"},{key:"claim",label:"Claim"},
    {key:"sent",label:"Sent date",kind:"date"},{key:"gross",label:"Sent gross GBP",kind:"number"},{key:"credited",label:"Credit attributed GBP",kind:"number"},
    {key:"remaining",label:"Remaining GBP",kind:"number"},{key:"status",label:"Supplier response"},{key:"due",label:"Follow-up due",kind:"date"},{key:"state",label:"Action"},{key:"note",label:"Latest note"}]}
   rows={rows.slice(0,100).map(r=>({id:r.issue,cells:{store:{text:r.store},supplier:{text:r.supplier},invoice:{text:r.reference,href:"/invoices/"+r.invoice+"/claim-followups"},item:{text:r.item},claim:{text:r.issue+" / v"+r.claim_version},
    sent:{text:r.sent_date},gross:{text:r.gross},credited:{text:r.credited},remaining:{text:r.remaining},status:{text:r.status?followupStatuses[r.status]:"No response recorded"},
    due:{text:r.due??""},state:{text:r.due_state},note:{text:r.note??""}}}))}/>
 </>;
}
