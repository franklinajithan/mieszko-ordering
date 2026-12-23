import {expect,test} from "@playwright/test";
import postgres from "postgres";
import {issueSessionToken} from "../../src/lib/auth/credentials";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import path from "node:path";

const origin='http://127.0.0.1:3100';
const db=postgres('postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',{max:1,prepare:false});
const root=process.env.MRMS_TEST_LIFECYCLE_ROOT;
// Explicitly provision a disposable fixture; never inspect an arbitrary
// configured office directory.
test.skip(!root||!/^\/tmp\/mrms-lifecycle-test-[a-zA-Z0-9_-]+$/.test(root)||root!==process.env.MRMS_NEBULA_DELIVERY_DIR,"requires isolated lifecycle fixture");
test.afterAll(()=>db.end());

test("closed archive queue and purchase-history reject a newer unimported observation",async({request})=>{
  await mkdir(root!,{recursive:true});
  await writeFile(path.join(root!,"stores.json"),JSON.stringify({HNS:{name:"Hounslow",url:"https://example.invalid"},HAY:{name:"Hayes",url:"https://example.invalid"}}),{flag:"wx"});
  await writeFile(path.join(root!,"suppliers.json"),"[]",{flag:"wx"});
  const token=issueSessionToken();
  const headers={Cookie:"mrms-local-session="+token.token,Origin:origin};
  const [user]=await db`INSERT INTO mrms_identity.users(username,display_name,password_hash,must_change_password) VALUES('source.fence.fixture','Preview',repeat('x',80),false) RETURNING id`;
  await db`INSERT INTO mrms_identity.user_roles(user_id,role_code) VALUES(${user.id},'super_admin')`;
  await db`INSERT INTO mrms_identity.sessions(user_id,token_digest,expires_at) VALUES(${user.id},${token.digest},now()+interval '1 hour')`;
  const day="2026-12-23";
  const fixture=async(store:number,delivery:string,item:string,key:string)=>{
    const [result]=await db`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
      VALUES(${store},${user.id},${item+".xlsx"},${createHash("sha256").update(item).digest("hex")},decode('504b','hex'),
        ${db.json({nebula:{delivery,supplier:"TEST",date:day,dispatch:"X"}})},1) RETURNING id`;
    await db`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
      VALUES(${result.id},2,${delivery},${day},'TEST',1,${db.json({itemCode:"SOURCE-FENCE-PRODUCT",productName:item,unitCost:"2"})},'{}')`;
    await db`INSERT INTO mrms_delivery.nebula_lifecycle(job_id,manifest_index,import_id,lifecycle,observed_at)
      VALUES(${key.repeat(32)},0,${result.id},'Closed',${day+"T09:00:00Z"})`;
    return String(result.id);
  };
  const id=await fixture(1,"94201","HoldProduct","a");
  const other=await fixture(4,"94201","OtherStoreProduct","b");
  const queue=async()=>{
    const response=await request.post("/api/delivery-imports/nebula",{headers,data:{action:"start",stores:["HNS","HAY"],suppliers:[],deliveryIds:["94201"],start:day,end:day,dryRun:false}});
    expect(response.status()).toBe(202);
    const job=path.join(root!,"jobs",(await response.json()).id);
    const spec=JSON.parse(await readFile(path.join(job,"request.json"),"utf8"));
    // Simulate completion with no open browser; no worker/browser/network.
    await writeFile(path.join(job,"state.json"),JSON.stringify({status:"completed"}));
    return {job,spec};
  };
  const first=await queue();
  expect(first.spec.closedByStore.HNS["94201"].id).toBe(id);
  expect(first.spec.closedByStore.HAY["94201"].id).toBe(other);
  const firstId=path.basename(first.job);
  await mkdir(path.join(first.job,"Deliveries"),{recursive:true});
  await writeFile(path.join(first.job,"Deliveries","delivery_manifest.csv"),
    "store,supplier,delivery_date,delivery_no,dispatch_no,status,file,message,lifecycle,observed_at\n"+
    "HNS,TEST,2026-12-23,94201,X,ARCHIVED_CLOSED,,reused,Closed,2026-12-23T09:30:00Z\n");
  const archived=async()=>(await (await request.get("/api/delivery-imports/nebula?id="+firstId,{headers})).json()).rows[0];
  expect(await archived()).toMatchObject({available:true,archived:true});
  const history=async()=>await (await request.get("/purchase-history?code=SOURCE-FENCE-PRODUCT&store=1",{headers})).text();
  expect(await history()).toContain("HoldProduct");
  const held=path.join(root!,"lifecycle-holds","1");
  await mkdir(held,{recursive:true});
  await writeFile(path.join(held,"94201.json"),JSON.stringify({observed_at:day+"T10:00:00Z",lifecycle:"Open",job_id:first.job.split("/").at(-1)}));
  // No workbook or MRMS DB import after source observation.
  expect(await archived()).toMatchObject({available:false,archived:false,status:"RECHECK_REQUIRED",lifecycle:"Unknown"});
  const stale=await request.post("/api/delivery-imports/nebula",{headers,data:{action:"import",id:firstId,index:0}});
  expect(stale.status()).toBe(400);
  const second=await queue();
  expect(second.spec.closedByStore.HNS["94201"]).toBeUndefined();
  expect(second.spec.closedByStore.HAY["94201"].id).toBe(other);
  expect(await history()).not.toContain("HoldProduct");
  expect(await (await request.get("/purchase-history?code=SOURCE-FENCE-PRODUCT&store=4",{headers})).text()).toContain("OtherStoreProduct");
  // A fresh actual Closed import observation, not merely a downloaded file,
  // releases the fence even if the workbook bytes have not changed.
  await db`INSERT INTO mrms_delivery.nebula_lifecycle(job_id,manifest_index,import_id,lifecycle,observed_at)
    VALUES(${"c".repeat(32)},0,${id},'Closed',${day+"T11:00:00Z"})`;
  expect((await queue()).spec.closedByStore.HNS["94201"].id).toBe(id);
  expect(await history()).toContain("HoldProduct");
});
