import {addDaysIso} from "@/utils/order-sheet-form";
export function admDefaultDeliveryDate(londonDay:string){
  const weekday=new Date(londonDay+"T00:00:00Z").getUTCDay();
  return addDaysIso(londonDay,Math.min((7-weekday)%7,(10-weekday)%7));
}
export function admSalesCalendar(deliveryDate:string,londonDay:string){
  const end=deliveryDate<londonDay?deliveryDate:londonDay;
  const dates=Array.from({length:10},(_,i)=>addDaysIso(end,i-10));
  const weekday=new Date(deliveryDate+"T00:00:00Z").getUTCDay();
  const comparisonDates=Array.from({length:weekday===0?3:weekday===3?4:0},(_,i)=>addDaysIso(deliveryDate,i-14));
  return {dates,comparisonDates};
}
export type AdmSalesDayState="verified"|"observed"|"partial"|"missing"|"awaiting_close";
export function admSalesDayState(day:string,londonDay:string,observed:boolean,verified:boolean,partial:boolean):AdmSalesDayState{
  if(day>=londonDay)return "awaiting_close";
  if(partial)return "partial";
  if(verified)return "verified";
  return observed?"observed":"missing";
}
export function admSalesQuantity(soldQty:string|undefined,mapped:boolean,state:AdmSalesDayState|undefined){
  if(!mapped||state==="awaiting_close")return null;
  return soldQty??(state==="verified"?"0":null);
}
