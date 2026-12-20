import {describe,expect,it} from "vitest";
import {salesCalendar,salesDay,salesPeriod,weekChange} from "./sales-calendar";

describe("store sales periods and coverage",()=>{
  it("distinguishes rolling periods from Monday to Sunday weeks",()=>{
    const p=salesCalendar("2026-12-20");
    expect(p.yesterday).toBe("2026-12-19");
    expect(p.rolling).toEqual({from:"2026-12-13",until:"2026-12-19"});
    expect(p.weekly[0]).toEqual({from:"2026-12-07",until:"2026-12-13"});
    expect(p.daily).toHaveLength(14);
    const monday=salesCalendar("2026-12-21");
    expect(salesPeriod(new Map(),monday.weekToDate)).toEqual({eligible:0,verified:0,total:null});
    expect(monday.weekly[0]).toEqual({from:"2026-12-14",until:"2026-12-20"});
  });
  it("never displays a missing or partial day as a verified zero",()=>{
    expect(salesDay(undefined)).toEqual({label:"Missing",units:null,verified:false});
    expect(salesDay({units:null,complete:true,partial:false}).units).toBe("0");
    expect(salesDay({units:"2",complete:true,partial:true}).verified).toBe(false);
    const days=new Map([["2026-12-18",{units:"2.3500",complete:true,partial:false}]]);
    const range={from:"2026-12-18",until:"2026-12-19"};
    expect(salesPeriod(days,range)).toEqual({eligible:2,verified:1,total:null});
    days.set("2026-12-19",{units:"1.75",complete:true,partial:false});
    expect(salesPeriod(days,range).total).toBe("4.1");
  });
  it("compares like periods only with both totals and a positive baseline",()=>{
    expect(weekChange("4.1","4")).toBe("2.5");
    expect(weekChange(null,"4")).toBeNull();
    expect(weekChange("2","0")).toBeNull();
  });
});
