export const followupStatuses={
 awaiting_response:"Awaiting supplier response",follow_up_sent:"Follow-up sent externally",acknowledged:"Supplier acknowledged",
 credit_promised:"Credit promised (not received)",disputed:"Disputed",rejected:"Supplier rejected",
 replacement_promised:"Replacement promised",replacement_reported:"Replacement reported (verify)"
} as const;
export type FollowupStatus=keyof typeof followupStatuses;
export function followupStatus(value:unknown):FollowupStatus|null{
 return typeof value==="string"&&Object.hasOwn(followupStatuses,value)?value as FollowupStatus:null;
}
export function followupDate(value:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith("0000"))return false;
 const day=new Date(value+"T00:00:00Z");
 return Number.isFinite(day.getTime())&&day.toISOString().slice(0,10)===value;
}
