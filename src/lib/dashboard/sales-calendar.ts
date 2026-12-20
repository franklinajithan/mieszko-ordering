import { Decimal } from "@/utils/decimal";
import { addDaysIso } from "@/utils/order-sheet-form";

export function salesCalendar(today: string) {
  const weekday = new Date(today + "T00:00:00Z").getUTCDay();
  const monday = addDaysIso(today, -((weekday + 6) % 7));
  const yesterday = addDaysIso(today,-1);
  const weekly = Array.from({length:4},(_,i)=>({
    from:addDaysIso(monday,-7*(i+1)), until:addDaysIso(monday,-7*i-1),
  }));
  return {
    from:weekly[3].from, until:yesterday, yesterday, weekly,
    rolling:{from:addDaysIso(today,-7),until:yesterday},
    prior:{from:addDaysIso(today,-14),until:addDaysIso(today,-8)},
    weekToDate:{from:monday,until:yesterday},
    daily:Array.from({length:14},(_,i)=>addDaysIso(yesterday,-i)),
  };
}

export type SalesDay = { units:string|null; complete:boolean; partial:boolean };

export function salesDay(day: SalesDay | undefined) {
  if(day?.partial) return {label:"Partial import", units:day.units, verified:false};
  if(day?.complete) return {label:"Verified", units:day.units??"0", verified:true};
  if(day?.units!=null) return {label:"Not verified", units:day.units, verified:false};
  return {label:"Missing", units:null, verified:false};
}

export function salesPeriod(days:ReadonlyMap<string,SalesDay>, range:{from:string;until:string}) {
  let eligible=0,verified=0;
  let total=new Decimal(0);
  for(let date=range.from;date<=range.until;date=addDaysIso(date,1)){
    eligible++;
    const day=salesDay(days.get(date));
    if(day.verified && day.units!==null){ verified++; total=total.plus(day.units); }
  }
  return {eligible,verified,total:eligible>0&&verified===eligible?total.toFixed():null};
}

export function weekChange(current:string|null,previous:string|null) {
  if(current===null||previous===null)return null;
  const base=new Decimal(previous);
  if(base.lte(0))return null;
  return new Decimal(current).minus(base).div(base).times(100).toFixed(1);
}
