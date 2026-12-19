import {expect,it} from "vitest";
import {seasonalSettings,wholeCaseEstimate} from "./seasonal-planning";
import type {OrderItemSupplierQuote} from "@/types/orderSheet";

const form={orderDate:"2026-12-19",deliveryDate:"2026-12-22",departmentIds:[3]};
it("uses exact historical dates and begins coverage at the selected delivery",()=>{
  expect(seasonalSettings(form,"2025-12-23","2025-12-27","2026-12-28","2026-12-19")).toMatchObject({
    settings:{comparisonPeriods:[{startDate:"2025-12-23",endDate:"2025-12-27"}],
      shortfallPeriods:[{startDate:"2026-12-22",endDate:"2026-12-28"}],includeBookStock:true},
  });
  expect(seasonalSettings({...form,departmentIds:[]},"2025-12-23","2025-12-27","2026-12-28","2026-12-19")).toHaveProperty("error");
  expect(seasonalSettings(form,"2026-12-18","2026-12-19","2026-12-28","2026-12-19")).toHaveProperty("error");
});
const quote=(id:number,netPrice:string,caseSize:string):OrderItemSupplierQuote=>({
  supplierId:id,supplierKey:String(id),supplierName:String(id),supplierProductCode:"001",netPrice,caseSize,
  isCheapest:false,priceValidationStatus:"valid",failureReason:null,
});
it("ranks total cost after rounding up, not the price of one unit",()=>{
  const result=wholeCaseEstimate([quote(1,"1","24"),quote(2,"1.10","6")],"15");
  expect([result?.quote.supplierId,result?.cases.toFixed(),result?.units.toFixed(),result?.cost.toFixed(2),result?.excess.toFixed()])
    .toEqual([2,"3","18","19.80","3"]);
});
it("rejects noncomparable pack sizes, invalid quotes and unmapped supplier codes",()=>{
  expect(wholeCaseEstimate([quote(1,"1","6 x 500g"),{...quote(2,"1","6"),priceValidationStatus:"expired"},
    {...quote(3,"1","6"),supplierProductCode:null}],"15")).toBeNull();
});
