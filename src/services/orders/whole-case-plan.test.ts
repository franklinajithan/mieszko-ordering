import {expect,it} from "vitest";
import {buildCasePlan,type ComparedQuote,type PlanInput} from "./whole-case-plan";

const quote=(id:number,pack:string,net:string):ComparedQuote=>({supplierId:id,supplierKey:String(id),supplierName:"Vendor "+id,
  supplierProductCode:"0002",netPrice:net,caseSize:pack,priceValidationStatus:"valid",isCheapest:false,failureReason:null,
  currentNet:net,currentPack:pack,active:true,effectiveOn:"2026-12-17",validUntil:"2026-12-29"});
const row:PlanInput={store:"Hayes",storeId:1,itemCode:"00009",description:"Soda",quantity:"15",barcode:"0000000009",barcodeDay:"2026-12-18",
  active:true,quotes:[quote(1,"24","1.00"),quote(2,"6","1.10")]};
it("groups whole-case plans by store and supplier after comparing total cost",()=>{
  const plan=buildCasePlan([row,{...row,store:"Watford",storeId:2}], "2026-12-27");
  expect(plan.ready[0]).toMatchObject({itemCode:"00009",barcode:"0000000009",supplierCode:"0002",supplier:"Vendor 2",cases:"3",units:"18",surplus:"3",net:"19.8000"});
  expect(plan.summary.map(g=>g.store)).toEqual(["Hayes","Watford"]);
  expect(plan.review).toHaveLength(0);
});
it("withholds repriced, expired, inactive or repacked lines without replacing the saved draft",()=>{
  const plan=buildCasePlan([{...row,quotes:[{...quote(1,"24","1.00"),currentNet:"1.01"},
    {...quote(2,"6","1.10"),validUntil:"2026-12-24"},{...quote(3,"6","1.00"),currentPack:"12"},{...quote(4,"6","0.99"),active:false}]}],"2026-12-27");
  expect(plan.ready).toHaveLength(0);
  expect(plan.review).toHaveLength(1);
});
