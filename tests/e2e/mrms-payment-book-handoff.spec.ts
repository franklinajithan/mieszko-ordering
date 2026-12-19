import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { issueSessionToken } from "../../src/lib/auth/credentials";

const sql = postgres("postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable", {max:1,prepare:false});
const headers=(token:string)=>({origin:"http://127.0.0.1:3100",cookie:"mrms-local-session="+token});
test.afterAll(()=>sql.end());

async function account(username:string,store:number) {
  const credential=issueSessionToken();
  const [p]=await sql`INSERT INTO mrms_identity.users(username,display_name,password_hash,must_change_password)
    VALUES (${username},'Handoff reviewer',repeat('x',80),false) RETURNING id`;
  await sql`INSERT INTO mrms_identity.user_roles(user_id,role_code) VALUES (${p.id},'office_manager')`;
  await sql`INSERT INTO mrms_identity.user_stores(user_id,store_id) VALUES (${p.id},${store})`;
  await sql`INSERT INTO mrms_identity.sessions(user_id,token_digest,expires_at)
    VALUES(${p.id},${credential.digest},clock_timestamp()+interval '1 hour')`;
  return {id:p.id, token:credential.token};
}

test("prepares only a current, exact internal Payment Book handoff and never changes sources",async({request})=>{
  const operator=await account("handoff.office.fixture",1);
  const other=await account("handoff.foreign.fixture",2);
  const day="2026-12-19";
  const [delivery]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
    VALUES (1,${operator.id},'handoff-delivery.xlsx',repeat('1a',32),decode('504b','hex'),'{}',1) RETURNING id`;
  await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES (${delivery.id},2,'DEL-HANDOFF',${day},'0004',1,'{"invoiceNumber":"00001","itemCode":"0002"}','{}')`;
  await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
    VALUES (1,${operator.id},'0004','00001',${day},'handoff-invoice.xlsx',repeat('2b',32),decode('504b','hex'))`;
  const source=[{row:3,supplier:"0004",day,reference:"00001",references:["00001"],gross:"180.00",reported_status:null}];
  const [book]=await sql`INSERT INTO mrms_invoice.payment_book_imports(store_id,imported_by,file_name,file_sha256,original_file,mapping,rows)
    VALUES (1,${operator.id},'handoff-payment-book.xlsx',repeat('3c',32),decode('504b','hex'),'{}',${sql.json(source)}) RETURNING id`;
  const endpoint="/api/bookkeeping/payment-book/"+book.id;
  const review=(version:string,booking:string)=>request.post(endpoint+"/review",{headers:headers(operator.token),
    multipart:{row:"3",version,invoiceRef:"00001",booking,claim:"2.75",note:"Fixture review approved",confirm:"yes"}});
  const submit=(token:string,overrides:Record<string,string>={})=>request.post(endpoint+"/handoff",{headers:headers(token),
    multipart:{row:"3",version:"1",deliveryRef:"DEL-HANDOFF",deliveryImportId:String(delivery.id),confirm:"yes",...overrides}});
  expect((await submit(operator.token)).status()).toBe(409);
  expect((await review("0","171.30")).status()).toBe(201);
  expect((await submit(other.token)).status()).toBe(404);
  expect((await submit(operator.token,{confirm:"no"})).status()).toBe(400);
  expect((await submit(operator.token,{deliveryRef:"OTHER"})).status()).toBe(409);
  const accepted=await submit(operator.token);
  expect(accepted.status()).toBe(201);
  expect(await accepted.json()).toEqual({saved:true,changed:true,mieszkoWritten:false,paymentBookWritten:false});
  expect((await submit(operator.token)).status()).toBe(200);
  const view=await request.get("/bookkeeping/payment-book?import="+book.id+"&row=3",{headers:headers(operator.token)});
  expect(await view.text()).toContain("Payment Book and Mieszko remain not submitted.");
  expect((await review("1","170.30")).status()).toBe(201);
  expect((await submit(operator.token)).status()).toBe(409);
  const [saved]=await sql`SELECT invoice_refs,booking_gbp::text,claim_gbp::text,delivery_ref
    FROM mrms_invoice.payment_book_handoffs WHERE import_id=${book.id}`;
  expect(saved).toEqual({invoice_refs:["00001"],booking_gbp:"171.30",claim_gbp:"2.75",delivery_ref:"DEL-HANDOFF"});
  const [still]=await sql`SELECT rows AS payload FROM mrms_invoice.payment_book_imports WHERE id=${book.id}`;
  expect(still.payload).toEqual(source);
});
