import {describe,it,expect,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {observedLifecycleFences,lifecycleFenceAllows} from "./nebula-jobs";

describe("independent observed lifecycle fences",()=>{
  it("discovers old manifest and interrupted detail evidence across jobs, ignores dry runs and valid archive reuses",async()=>{
    const original=process.env.MRMS_NEBULA_DELIVERY_DIR;
    const root=await mkdtemp(path.join(tmpdir(),"mrms-fence-"));
    process.env.MRMS_NEBULA_DELIVERY_DIR=root;
    try{
      const header="store,supplier,delivery_date,delivery_no,dispatch_no,status,file,message,lifecycle,observed_at\n";
      const job=async(name:string,rows:string,dryRun=false)=>{
        const base=path.join(root,"jobs",name.repeat(32));
        await mkdir(path.join(base,"Deliveries"),{recursive:true});
        await writeFile(path.join(base,"request.json"),JSON.stringify({
          owner:"other-account",stores:["WAT","HAY"],storeIds:{WAT:1,HAY:2},start:"2026-12-20",end:"2026-12-23",
          suppliers:[],deliveryIds:[],dryRun,created:"2026-12-23T00:00:00Z",
          closedByStore:{WAT:{"42":{id:"100",supplier:"SUP",date:"2026-12-23",dispatch:"X"}}}
        }));
        await writeFile(path.join(base,"Deliveries","delivery_manifest.csv"),header+rows);
      };
      await job("a","WAT,SUP,2026-12-23,42,X,FAILED,,detail failed,Open,2026-12-23T01:00:00Z\n"
        +"HAY,SUP,2026-12-23,42,X,DOWNLOADED,,ready,Closed,2026-12-23T02:00:00Z\n");
      await job("b","WAT,SUP,2026-12-23,42,X,ARCHIVED_CLOSED,,reuse,Closed,2026-12-23T03:00:00Z\n");
      await job("c","WAT,SUP,2026-12-23,42,X,DOWNLOADED,,dry,Closed,2026-12-23T04:00:00Z\n",true);
      const holds=path.join(root,"lifecycle-holds","1");
      await mkdir(holds,{recursive:true});
      await writeFile(path.join(holds,"42.json"),JSON.stringify({observed_at:"2026-12-23T01:30:00.123456Z"}));
      await writeFile(path.join(holds,"43.json"),JSON.stringify({observed_at:"2026-12-23T01:40:00Z"}));
      const result=await observedLifecycleFences();
      expect(result.available).toBe(true);
      expect(result.rows).toEqual(expect.arrayContaining([
        {store_id:1,delivery:"42",observed_at:"2026-12-23T01:30:00.123Z",job_id:null,lifecycle:"Unknown"},
        {store_id:1,delivery:"43",observed_at:"2026-12-23T01:40:00.000Z",job_id:null,lifecycle:"Unknown"},
        {store_id:2,delivery:"42",observed_at:"2026-12-23T02:00:00.000Z",job_id:"a".repeat(32),lifecycle:"Closed"},
      ]));
      expect(result.rows).toHaveLength(3);
      expect(lifecycleFenceAllows(result,1,"42","2026-12-23T01:30:00.122Z")).toBe(false);
      expect(lifecycleFenceAllows(result,1,"42","2026-12-23T01:30:00.123Z")).toBe(false);
      expect(lifecycleFenceAllows(result,1,"42","2026-12-23T01:30:00.124Z")).toBe(true);
      expect(lifecycleFenceAllows(result,2,"42","2026-12-23T02:00:00.000Z","a".repeat(32))).toBe(true);
      expect(lifecycleFenceAllows(result,2,"42","2026-12-23T02:00:00.000Z","b".repeat(32))).toBe(false);
      expect(lifecycleFenceAllows(result,2,"43","2026-12-23T00:00:00Z")).toBe(true);
      await writeFile(path.join(holds,"42.json"),"bad-json");
      expect(await observedLifecycleFences()).toEqual({available:false,rows:[]});
    }finally{
      if(original===undefined)delete process.env.MRMS_NEBULA_DELIVERY_DIR;else process.env.MRMS_NEBULA_DELIVERY_DIR=original;
      await rm(root,{recursive:true,force:true});
    }
  });
});
