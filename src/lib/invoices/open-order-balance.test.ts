import {expect,it} from "vitest";
import {openOrderBalance} from "./open-order-balance";
const order=[{itemCode:"0007",quantity:"12",netUnitCost:"2"}];
const a={import_id:"1",delivery_ref:"D1",business_day:"2026-12-17",item_code:"0007",quantity:"6.25"};
const b={import_id:"2",delivery_ref:"D2",business_day:"2026-12-18",item_code:"0007",quantity:"3.75"};
it("sums only after the operator confirms a shared basis",()=>{
  expect(openOrderBalance(order,[a,b],false).state).toBe("verify");
  expect(openOrderBalance(order,[a,b],true)).toMatchObject({state:"ready",rows:[{ordered:"12",received:"10",remaining:"2",excess:null}]});
});
it("detects an overlapping delivery reference within or across imports",()=>{
  expect(openOrderBalance(order,[a,{...b,delivery_ref:"D1"}],true).state).toBe("overlap");
  expect(openOrderBalance(order,[a,{...b,delivery_ref:"D1",import_id:"1"}],true).state).toBe("overlap");
});
it("keeps unverified quantities unknown and separates excess",()=>{
  expect(openOrderBalance(order,[{...a,item_code:null}],true)).toMatchObject({unkeyed:true,rows:[{remaining:null}]});
  expect(openOrderBalance(order,[{...a,quantity:"-1"}],true)).toMatchObject({rows:[{received:null,remaining:null}]});
  expect(openOrderBalance(order,[{...a,quantity:"13.1"}],true)).toMatchObject({rows:[{remaining:"0",excess:"1.1"}]});
});
