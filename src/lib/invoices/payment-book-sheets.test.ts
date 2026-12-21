import {describe,it,expect,vi} from "vitest";
import {sheetsProfiles,sheetSnapshot} from "./payment-book-sheets";
import {paymentBookDefaultMapping} from "./payment-book-workbook";
const config={storeCode:"0665",sheetId:10,spreadsheetId:"fixture-000000",mapping:paymentBookDefaultMapping,endColumn:"F",endRow:20};
const profile=sheetsProfiles(JSON.stringify([config]))[0];
const source={majorDimension:"ROWS",values:[["Store code","Supplier ID","Date","Invoice number","Gross","Payment status"],["0665","0004","2026-12-21","000002","7.50","Paid"]]};
function request(sheet:{sheetId:number;title:string;hidden?:boolean}={sheetId:10,title:"Payment Book"},data=source){
  return vi.fn<typeof fetch>().mockImplementation(async url=>new Response(JSON.stringify(String(url).includes("/values/")?data:{sheets:[{properties:sheet}]})));
}
describe("read-only Sheets Payment Book adapter",()=>{
  it("uses only fixed-host GET, preserves identifiers and creates a reproducible existing-import snapshot",async()=>{
    const fetch=request(),a=await sheetSnapshot(profile,"fixture",fetch),b=await sheetSnapshot(profile,"fixture",request());
    expect(a.rows[0]).toMatchObject({reference:"000002",supplier:"0004",gross:"7.50",reported_status:"Paid"});
    expect(a.bytes.equals(b.bytes)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    for(const [url,init] of fetch.mock.calls){expect(String(url)).toMatch(/^https:\/\/sheets.googleapis.com\//);expect(init?.method).toBe("GET");expect(init?.redirect).toBe("error");}
  });
  it("rejects hidden/mismatched sheets and unauthorized store content",async()=>{
    await expect(sheetSnapshot(profile,"fixture",request({sheetId:11,title:"Payment Book"}))).rejects.toThrow();
    await expect(sheetSnapshot(profile,"fixture",request({...{sheetId:10,title:"Payment Book"},hidden:true}))).rejects.toThrow();
    await expect(sheetSnapshot(profile,"fixture",request(undefined,{...source,values:[source.values[0],["0602","0004","2026-12-21","000002","7.50","Paid"]]}))).rejects.toThrow();
  });
  it("rejects duplicate profiles and overlong ranges",()=>{
    expect(()=>sheetsProfiles(JSON.stringify([config,config]))).toThrow();
    expect(()=>sheetsProfiles(JSON.stringify([{...config,endRow:600}]))).toThrow();
  });
});
