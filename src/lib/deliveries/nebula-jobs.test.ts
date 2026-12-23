import {describe,it,expect,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {parseManifest,startSchema} from "./nebula-jobs";
describe("Nebula request validation",()=>{
  it("preserves quoted CSV values and ignores incomplete writes",()=>{
    expect(parseManifest('a,b\r\n"one,two","a""b"\r\npartial')).toEqual([["a","b"],["one,two",'a"b']]);
  });
  const input={action:"start",stores:["WAT"],suppliers:[],deliveryIds:["12345"],start:"2026-01-02",end:"2026-01-02",dryRun:false};
  it("requires a real, bounded date range and numeric delivery numbers",()=>{
    expect(startSchema.safeParse(input).success).toBe(true);
    expect(startSchema.safeParse({...input,start:"2026-02-30"}).success).toBe(false);
    expect(startSchema.safeParse({...input,end:"2027-02-01"}).success).toBe(false);
    expect(startSchema.safeParse({...input,deliveryIds:["; rm -rf /"]}).success).toBe(false);
  });
});
