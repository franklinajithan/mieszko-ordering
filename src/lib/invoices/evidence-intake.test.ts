import {expect,it} from "vitest";
import {validateEvidenceBatch,shopQuery,MAX_EVIDENCE_BYTES} from "./evidence-intake";
const file=(name:string,size=10,type="image/png")=>({name,size,type,lastModified:1});
it("accepts multiple photos and rejects over-size or over-count without losing current selection",()=>{
 const result=validateEvidenceBatch([file("one")],[file("two"),file("three")]);
 expect(result.files).toHaveLength(3);
 expect(validateEvidenceBatch(result.files,[file("four")]).files).toEqual(result.files);
 for(const bad of [file("large",MAX_EVIDENCE_BYTES+1),file("empty",0),file("bad",20,"application/pdf")]){
  expect(validateEvidenceBatch([file("one")],[bad]).error).not.toBe("");
 }
});
it("asks for actual received count rather than asserting a shortage; leaves unknown barcode unfilled",()=>{
 const base={store:"Watford",invoice:"INV-1",supplier:"S1",line:{item_code:"000123",invoiced_units:"12"},reason:"missing",quantity:"2"};
 const missing=shopQuery(base);expect(missing).toContain("ItemCode: 000123");expect(missing).toContain("actual received quantity");expect(missing).toContain("Reported affected quantity: 2 (please confirm)");
 expect(shopQuery({...base,reason:"short_dated",quantity:""})).toContain("date type");
 expect(shopQuery({...base,reason:"damaged"})).toContain("clear photo");
 expect(shopQuery({...base,quantity:"invalid"})).not.toContain("Reported affected quantity:");
});
