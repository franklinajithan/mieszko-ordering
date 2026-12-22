import {expect,test} from "@playwright/test";
import ExcelJS from "exceljs";
import postgres from "postgres";
import {issueSessionToken} from "../../src/lib/auth/credentials";
import {addDaysIso,todayIso} from "../../src/utils/order-sheet-form";

const sql=postgres("postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable",{max:1,prepare:false});
const origin="http://127.0.0.1:3100";
async function fixture(name:string,role:string,store:number){
  const token=issueSessionToken();
  const [u]=await sql`INSERT INTO mrms_identity.users(username,display_name,password_hash,must_change_password)
    VALUES(${name},'Requirement fixture',repeat('x',80),false) RETURNING id`;
  await sql`INSERT INTO mrms_identity.user_roles(user_id,role_code) VALUES(${u.id},${role})`;
  await sql`INSERT INTO mrms_identity.user_stores(user_id,store_id) VALUES(${u.id},${store})`;
  await sql`INSERT INTO mrms_identity.sessions(user_id,token_digest,expires_at) VALUES(${u.id},${token.digest},now()+interval '1 hour')`;
  return {id:u.id,headers:{origin,cookie:`mrms-local-session=${token.token}`}};
}
test.afterAll(()=>sql.end());
test("whole-case workbook rechecks local prices without changing saved orders",async({request})=>{
  const admin=await fixture("case-audit-admin","super_admin",1);
  const noExport=await fixture("case-audit-read","store_manager",1);
  const today=todayIso(), delivery=addDaysIso(today,3);
  const [order]=await sql`INSERT INTO orders(order_date,delivery_date,book_stock_date,store_ids,supplier_ids)
    VALUES(${today},${delivery},${today},'[1]','[1,2]') RETURNING id`;
  const quote=(id:number,code:string,net:string,pack:string)=>({supplierId:id,supplierKey:String(id),supplierName:"Fixture",
    supplierProductCode:code,netPrice:net,caseSize:pack,priceValidationStatus:"valid",isCheapest:id===1,failureReason:null});
  await sql`INSERT INTO supplier_prices(supplier_id,supplier_product_id,supplier_code,net_price,case_size,effective_date,valid_until) VALUES
    (1,11,'P1-S1',1,'24',${today},${delivery}),(2,12,'P1-S2',1.10,'6',${today},${delivery})`;
  await sql`INSERT INTO order_items(order_id,store_product_id,final_order_qty,supplier_quotes)
    VALUES(${order.id},11,15,${sql.json([quote(1,"P1-S1","1.00","24"),quote(2,"P1-S2","1.10","6")])})`;
  const closedDay=addDaysIso(today,-2);
  async function receipt(status:string,barcode:string,day:string,ref:string,sha:string){
    const [file]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
      VALUES(1,${admin.id},'order-status-fixture.xlsx',${sha},decode('504b','hex'),'{}',1) RETURNING id`;
    await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
      VALUES(${file.id},2,${ref},${day},'ORDER-STATUS',1,${sql.json({itemCode:"10001",barcode,status})},'{}')`;
  }
  await receipt("Closed","000876540001",closedDay,"ORDER-CLOSED","a6".repeat(32));
  await receipt("Open","000876540002",addDaysIso(today,-1),"ORDER-OPEN","a7".repeat(32));
  const endpoint=`/api/orders/${order.id}/whole-case-review`;
  expect((await request.post(endpoint,{headers:noExport.headers,data:{sameBasis:true}})).status()).toBe(403);
  expect((await request.post(endpoint,{headers:admin.headers,data:{sameBasis:false}})).status()).toBe(400);
  const result=await request.post(endpoint,{headers:admin.headers,data:{sameBasis:true}});
  const payload=await result.json();
  expect(result.status(),JSON.stringify(payload)).toBe(200);
  const book=new ExcelJS.Workbook();
  const bytes=Buffer.from(payload.data.base64,"base64");
  await book.xlsx.load(bytes as unknown as Parameters<typeof book.xlsx.load>[0]);
  const plan=book.getWorksheet("Comparable case lines")!;
  expect(plan.getCell("E2").value).toBe("000876540001");
  expect(plan.getCell("G2").value).toBe("P1-S2");
  expect(plan.getCell("J2").value).toBe("3");
  expect(plan.getCell("N2").value).toBe("19.8000");
  await receipt("Suspended","000876540001",closedDay,"ORDER-CLOSED","a8".repeat(32));
  const after=await request.post(endpoint,{headers:admin.headers,data:{sameBasis:true}});
  expect(after.status()).toBe(200);
  const afterBook=new ExcelJS.Workbook();
  await afterBook.xlsx.load(Buffer.from((await after.json()).data.base64,"base64") as unknown as Parameters<typeof afterBook.xlsx.load>[0]);
  expect(afterBook.getWorksheet("Comparable case lines")!.getCell("E2").value??"").toBe("");
  const [unchanged]=await sql`SELECT final_order_qty::text AS units FROM order_items WHERE order_id=${order.id}`;
  expect(unchanged.units).toBe("15.0000");
});
test("ADM verified zeros are separate from missing sales",async({request})=>{
  const admin=await fixture("adm-zero-audit","super_admin",1);
  const today=todayIso(), yesterday=addDaysIso(today,-1),prior=addDaysIso(today,-2),late=addDaysIso(today,-3);
  await sql`INSERT INTO adm_shop_catalogs(store_id,items) VALUES(1,'[{"name":"Synthetic ADM Milk","code":"10001","barcode":null,"salesUnit":"each","previousQty":null}]') ON CONFLICT(store_id) DO UPDATE SET items=excluded.items`;
  await sql`DELETE FROM daily_sales WHERE store_product_id=11 AND sales_date IN (${yesterday},${prior},${late})`;
  const verified=(day:string)=>sql`INSERT INTO data_import_runs(store_id,source_type,trigger_type,status,source_start_date,source_end_date,imported_at,imported_row_count)
    VALUES(1,'normal_sales','manual','success',${day},${day},now(),0)`;
  await verified(yesterday);
  async function load(){
    const result=await request.get("/api/adm-order?storeId=1&deliveryDate="+today,{headers:admin.headers});
    const body=await result.json();
    expect(result.status(),JSON.stringify(body)).toBe(200);
    return body.data;
  }
  const first=await load();
  expect(first.dates).toHaveLength(10);
  expect(first.dates.at(-1)).toBe(yesterday);
  expect(first.salesCoverage[yesterday]).toBe("verified");
  expect(first.items[0].sales[first.dates.indexOf(yesterday)]).toBe("0");
  expect(first.salesCoverage[prior]).toBe("missing");
  expect(first.items[0].sales[first.dates.indexOf(prior)]).toBeNull();
  await verified(late);
  const refreshed=await load();
  expect(refreshed.salesCoverage[late]).toBe("verified");
  expect(refreshed.items[0].sales[refreshed.dates.indexOf(late)]).toBe("0");
});
test("historical supplier-code review withholds conflicts and crosses no stores",async({request})=>{
  const office=await fixture("code-audit-office","office_manager",1);
  const other=await fixture("code-audit-other","office_manager",2);
  const [workbook]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
    VALUES(1,${office.id},'catalogue-audit.xlsx',repeat('a5',32),decode('504b','hex'),'{}',3) RETURNING id`;
  const item={itemCode:"00093",barcode:"0000000039",caseSize:"6"};
  const append=(row:number,day:string,attrs:Record<string,string>)=>sql`
    INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES(${workbook.id},${row},${row===5?'CAT-AUDIT-OPEN':'CAT-AUDIT'},${day},'AUDIT-SUPP',1,${sql.json(attrs)},'{}')`;
  await append(2,"2026-12-17",{...item,status:"Closed",supplierProductCode:"00042"});
  await append(5,"2026-12-17",{...item,status:"Open",supplierProductCode:"00099"});
  await append(3,"2026-12-18",item);
  const [issue]=await sql`INSERT INTO mrms_delivery.quality_issues(import_id,source_row,rule,severity,evidence)
    VALUES(${workbook.id},3,'missing_supplier_code','medium','{}') RETURNING id`;
  const endpoint=`/delivery-quality/${issue.id}`;
  const first=await request.get(endpoint,{headers:office.headers});
  expect(first.status()).toBe(200);
  expect(await first.text()).toContain("Review supplier code <strong>00042</strong>");
  expect((await request.get(endpoint,{headers:other.headers})).status()).toBe(404);
  await append(4,"2026-12-19",{...item,itemCode:"00094",supplierProductCode:"00042"});
  const conflict=await request.get(endpoint,{headers:office.headers});
  expect(await conflict.text()).toContain("Conflicting or reused supplier codes observed");
});
