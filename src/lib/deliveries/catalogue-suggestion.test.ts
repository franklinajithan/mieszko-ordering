import {expect,it} from "vitest";
import {catalogueSuggestion} from "./catalogue-suggestion";
const seen={code:"00042",import_id:"99",row:2,day:"2026-12-18",reused:false};
it("keeps exact historical evidence and leading zeros",()=>{
  expect(catalogueSuggestion([seen])).toEqual({status:"candidate",evidence:seen});
});
it("withholds absent, conflicting or reused references",()=>{
  expect(catalogueSuggestion([])).toEqual({status:"none"});
  expect(catalogueSuggestion([seen,{...seen,code:"00420"}])).toEqual({status:"conflict"});
  expect(catalogueSuggestion([{...seen,reused:true}])).toEqual({status:"conflict"});
});
