import {describe,expect,it} from "vitest";
import {paymentBookHandoffTarget} from "./payment-book-handoff-model";

const receipt={import_id:"14",reference:"DEL-001",matches:["00001","00002"]};
const row={
  review:{version:3,refs:["00002","00001"]},
  references:["00001","00002"],
  invoices:[{reference:"00001",invoice_id:"1"},{reference:"00002",invoice_id:"2"}],
  repeated_references:[],
  exact:[receipt],
};
describe("paymentBookHandoffTarget",()=>{
  it("requires one exact delivery and keeps references as recorded",()=>{
    expect(paymentBookHandoffTarget(row)).toEqual({target:receipt,reason:null});
  });
  it("blocks no review, changed source references, and duplicates",()=>{
    expect(paymentBookHandoffTarget({...row,review:null}).target).toBeNull();
    expect(paymentBookHandoffTarget({...row,review:{version:3,refs:["00001"]}}).target).toBeNull();
    expect(paymentBookHandoffTarget({...row,repeated_references:["00002"]}).target).toBeNull();
  });
  it("never upgrades a formatted review candidate into an exact handoff",()=>{
    const candidate = { ...row, references:["008001"], review:{version:3,refs:["008001"]},
      invoices:[{reference:"008001",invoice_id:null}], exact:[],
      formatted_candidate:{reference:"DEL-001",import_id:"14",full_ref:"008001/LON/12/2026",invoice_id:"1"} };
    expect(paymentBookHandoffTarget(candidate).target).toBeNull();
    expect(paymentBookHandoffTarget({...candidate,review:{version:4,refs:["008001/LON/12/2026"]}}).target).toBeNull();
  });
  it("blocks unregistered, missing, split, or partial evidence",()=>{
    expect(paymentBookHandoffTarget({...row,invoices:row.invoices.slice(0,1)}).target).toBeNull();
    expect(paymentBookHandoffTarget({...row,exact:[]}).target).toBeNull();
    expect(paymentBookHandoffTarget({...row,exact:[{...receipt,matches:["00001"]}]}).target).toBeNull();
    expect(paymentBookHandoffTarget({...row,exact:[receipt,{...receipt,reference:"DEL-OTHER"}]}).target).toBeNull();
  });
});
