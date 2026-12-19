import { Decimal } from "@/utils/decimal";
import { isIsoDateString } from "@/utils/iso-date";
import type { OrderItemSupplierQuote, OrderSheetFormState } from "@/types/orderSheet";

const Exact=Decimal.clone({precision:60});
const day=86_400_000;
export function seasonalSettings(form:Pick<OrderSheetFormState,"orderDate"|"deliveryDate"|"departmentIds">,start:string,end:string,coverageEnd:string,today:string){
  if(!form.departmentIds.length) return {error:"Select at least one department first."} as const;
  if(![form.orderDate,form.deliveryDate,start,end,coverageEnd,today].every(isIsoDateString)) return {error:"Enter valid order, delivery, historical and coverage dates."} as const;
  if(end<start||end>=today||end>=form.orderDate) return {error:"Choose an inclusive historical range ending before both today and the order date."} as const;
  if(form.deliveryDate<form.orderDate||coverageEnd<form.deliveryDate) return {error:"Coverage must end on or after delivery, and delivery must not precede the order."} as const;
  if(Date.parse(end)-Date.parse(start)>=366*day||Date.parse(coverageEnd)-Date.parse(form.deliveryDate)>=366*day) return {error:"Each seasonal window must contain at most 366 days."} as const;
  return {settings:{comparisonPeriods:[{id:"comparison-period-1",startDate:start,endDate:end}],
    shortfallPeriods:[{id:"shortfall-period-1",startDate:form.deliveryDate,endDate:coverageEnd}],includeBookStock:true}};
}

export function wholeCaseEstimate(quotes:readonly OrderItemSupplierQuote[],requested:string){
  if(!/^\d{1,12}(?:\.\d{1,6})?$/.test(requested)) return null;
  const need=new Exact(requested);
  if(!need.gt(0)) return null;
  const offers=quotes.flatMap(quote=>{
    const pack=quote.caseSize?.trim()??"", price=quote.netPrice?.trim()??"";
    if(quote.priceValidationStatus!=="valid"||!quote.supplierProductCode?.trim()||!/^[1-9]\d{0,5}$/.test(pack)||!/^\d{1,12}(?:\.\d{1,6})?$/.test(price)) return [];
    const net=new Exact(price);
    if(!net.gt(0)) return [];
    const cases=need.div(pack).ceil(),units=cases.times(pack);
    return [{quote,pack,cases,units,excess:units.minus(need),cost:units.times(net)}];
  });
  return offers.sort((a,b)=>a.cost.cmp(b.cost)||a.excess.cmp(b.excess)||a.quote.supplierId-b.quote.supplierId)[0]??null;
}
