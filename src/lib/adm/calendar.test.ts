import {expect,it} from "vitest";
import {todayIso} from "@/utils/order-sheet-form";
import {admDefaultDeliveryDate,admSalesCalendar,admSalesDayState,admSalesQuantity} from "./calendar";

it("advances London business date independently of import and keeps the fixed historic window",()=>{
  const day=todayIso(new Date("2026-06-30T23:10:00Z"));
  expect(day).toBe("2026-07-01");
  expect(admDefaultDeliveryDate(day)).toBe("2026-07-01");
  expect(admDefaultDeliveryDate("2026-07-02")).toBe("2026-07-05");
  expect(admSalesCalendar("2026-07-05",day).dates).toHaveLength(10);
  expect(admSalesCalendar("2026-06-28",day).dates.at(-1)).toBe("2026-06-27");
});
it("infers zero only for a mapped item from a verified complete report",()=>{
  const day="2026-07-01",last="2026-06-30";
  expect(admSalesDayState(last,day,true,true,true)).toBe("partial");
  expect(admSalesDayState(last,day,true,false,false)).toBe("observed");
  expect(admSalesDayState(last,day,false,false,false)).toBe("missing");
  expect(admSalesDayState(last,day,false,true,false)).toBe("verified");
  expect(admSalesDayState(day,day,false,true,false)).toBe("awaiting_close");
  expect(admSalesQuantity(undefined,true,"verified")).toBe("0");
  expect(admSalesQuantity(undefined,false,"verified")).toBeNull();
  expect(admSalesQuantity(undefined,true,"missing")).toBeNull();
  expect(admSalesQuantity("2",true,"partial")).toBe("2");
});
