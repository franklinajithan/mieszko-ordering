import {beforeAll,afterAll,expect,it,vi} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {PgDialect} from "drizzle-orm/pg-core";
import type {SQL} from "drizzle-orm";
import {readFile,mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
const db=new PGlite(),dialect=new PgDialect();
function executor(conn:Pick<PGlite,"query">){return {execute:async(s:SQL)=>{const q=dialect.sqlToQuery(s);return (await conn.query(q.sql,q.params)).rows;}};}
vi.mock("server-only",()=>({}));
vi.mock("@/db/client",()=>({getDb:()=>({...executor(db),transaction:(task:(tx:ReturnType<typeof executor>)=>Promise<unknown>)=>db.transaction(tx=>task(executor(tx)))})}));
vi.mock("./register",()=>({invoicesEnabled:()=>true}));
import {saveTaxReview,taxReviewView,parseAdjustments} from "./invoice-tax-review";
import {prepareBooking} from "./booking-preflight";
import {bookingEvidenceView,recordBookingEvidence} from "./booking-evidence";
beforeAll(async()=>{
 await db.exec(`
 CREATE SCHEMA mrms_invoice; CREATE SCHEMA mrms_identity; CREATE SCHEMA mrms_delivery;
 CREATE TABLE public.stores(id integer PRIMARY KEY);
 CREATE TABLE mrms_identity.users(id bigint PRIMARY KEY,display_name text);
 CREATE TABLE mrms_identity.sessions(token_digest text,user_id bigint);
 CREATE FUNCTION mrms_identity.store_session_allows(digest text,module text,action text,store integer)
 RETURNS boolean LANGUAGE sql AS $$ SELECT store=1 AND(digest='office' OR(digest='viewer' AND action='view')) $$;
 CREATE TABLE mrms_invoice.invoices(id bigint PRIMARY KEY,store_id integer,supplier_ref text,invoice_ref text,review_version integer,file_sha256 text);
 CREATE TABLE mrms_invoice.delivery_scans(store_id integer,file_sha256 text,document_kind text,import_id bigint,source_row integer);
 CREATE TABLE mrms_invoice.reviews(invoice_id bigint,review_version integer,delivery_import_id bigint,outcome text,verified_basis boolean,PRIMARY KEY(invoice_id,review_version));
 CREATE TABLE mrms_invoice.settlement_invoice_totals(invoice_id bigint PRIMARY KEY,gross_amount numeric);
 CREATE TABLE mrms_invoice.lines(invoice_id bigint,source_row integer,item_code text,invoiced_units numeric,net_unit_cost numeric,PRIMARY KEY(invoice_id,source_row));
 CREATE TABLE mrms_delivery.imports(id bigint PRIMARY KEY,store_id integer,mapping jsonb);
 CREATE TABLE mrms_delivery.nebula_lifecycle(import_id bigint,recorded_at timestamptz,lifecycle text,observed_at timestamptz,job_id text,manifest_index integer);
 CREATE TABLE mrms_delivery.observations(import_id bigint,source_row integer,delivery_ref text,business_date date,supplier_ref text,delivered_quantity numeric,normalised_values jsonb,PRIMARY KEY(import_id,source_row));
 CREATE TABLE mrms_invoice.allocation_revisions(invoice_id bigint,version integer,review_version integer,status text,PRIMARY KEY(invoice_id,version));
 CREATE TABLE mrms_invoice.allocation_lines(invoice_id bigint,version integer,invoice_row integer,import_id bigint,receipt_row integer,quantity numeric);
 CREATE TABLE mrms_invoice.receiving_issues(id bigint PRIMARY KEY,invoice_id bigint,line_row integer,affected_qty numeric,reason text);
 CREATE TABLE mrms_invoice.receipt_confirmations(id bigint PRIMARY KEY,invoice_id bigint,line_row integer,outcome text,same_invoice_value boolean,confirmed_at timestamptz);
 CREATE TABLE mrms_invoice.claim_drafts(issue_id bigint,version integer,confirmation_id bigint,net_value numeric,vat_value numeric);
 CREATE TABLE mrms_invoice.claim_dispatch_evidence(issue_id bigint,version integer);
 CREATE TABLE mrms_invoice.claim_credit_allocations(issue_id bigint,gross_amount numeric);
 INSERT INTO public.stores VALUES(1),(2);
 INSERT INTO mrms_identity.users VALUES(1,'Reviewer');
 INSERT INTO mrms_identity.sessions VALUES('office',1),('viewer',1);
 INSERT INTO mrms_invoice.invoices VALUES(10,1,'S','I1',1),(11,1,'S','I2',1),(12,2,'S','I3',1);
 INSERT INTO mrms_invoice.reviews VALUES(10,1,20,'reconciled',true),(11,1,NULL,'needs_review',false),(12,1,NULL,'needs_review',false);
 INSERT INTO mrms_invoice.settlement_invoice_totals VALUES(10,12),(11,60);
 INSERT INTO mrms_invoice.lines VALUES(10,2,'A',2,5),(11,2,'B',20,2.5);
 INSERT INTO mrms_delivery.imports VALUES(20,1),(21,1),(22,1);
 INSERT INTO mrms_delivery.observations VALUES(20,2,'D1','2026-12-21','S',2,'{"invoiceNumber":"I1","itemCode":"A","unitCost":"5"}'),
 (21,2,'D2','2026-12-21','S',12,'{"itemCode":"B","unitCost":"2.5"}'),(22,2,'D3','2026-12-21','S',8,'{"itemCode":"B","unitCost":"2.5"}');
 INSERT INTO mrms_invoice.allocation_revisions VALUES(11,2,0,'approved');
 INSERT INTO mrms_invoice.allocation_lines VALUES(11,2,2,21,2,12),(11,2,2,22,2,8);
 `);
 for(const name of ["2026-12-21-mrms-manual-booking-evidence.sql","2026-12-22-mrms-booking-preflight.sql","2026-12-22-mrms-booking-preflight.sql","2026-12-22-mrms-invoice-tax-review.sql","2026-12-22-mrms-invoice-tax-review.sql"])await db.exec(await readFile("migrations/manual/"+name,"utf8"));
},30000);
afterAll(async()=>{vi.unstubAllEnvs();await db.close();});
const prepare={expected:0,review:1,net:"10",vat:"2",gross:"12",adjustment:"0",claimPolicy:"none" as const,note:"Original verified"};
const evidence={review:1,version:0,preflight:1,outcome:"unknown" as const,ref:null,gross:"12",note:"Destination uncertainty"};
it("requires scoped explicit approval, exact financial totals and fresh preflight after checked absence",async()=>{
 expect(await prepareBooking("viewer","10",prepare)).toBe("forbidden");
 expect(await prepareBooking("office","12",prepare)).toBe("forbidden");
 expect((await bookingEvidenceView("office","12"))).toBeUndefined();
 expect(await recordBookingEvidence("office","10",evidence)).toBe("conflict");
 expect(await prepareBooking("office","10",{...prepare,gross:"13"})).toBe("invalid");
 expect(await prepareBooking("office","10",prepare)).toBe("saved");
 expect((await bookingEvidenceView("office","10"))?.ready).toBe(true);
 expect(await recordBookingEvidence("office","10",evidence)).toBe("saved");
 expect(await recordBookingEvidence("office","10",{...evidence,version:1})).toBe("conflict");
 await db.exec("INSERT INTO mrms_invoice.reviews VALUES(10,2,20,'needs_review',false);UPDATE mrms_invoice.invoices SET review_version=2 WHERE id=10");
 expect((await bookingEvidenceView("office","10"))?.recovery).toBe(true);
 expect(await recordBookingEvidence("office","10",{...evidence,review:2,version:1,outcome:"not_found"})).toBe("saved");
 expect(await recordBookingEvidence("office","10",{...evidence,review:2,version:2,outcome:"confirmed",ref:"B-1"})).toBe("conflict");
 await db.exec("INSERT INTO mrms_invoice.reviews VALUES(10,3,20,'reconciled',true);UPDATE mrms_invoice.invoices SET review_version=3 WHERE id=10");
 expect(await prepareBooking("office","10",{...prepare,review:3,expected:1})).toBe("saved");
 expect(await recordBookingEvidence("office","10",{...evidence,review:3,version:2,preflight:2,outcome:"confirmed",ref:"B-1"})).toBe("saved");
 expect(await recordBookingEvidence("office","10",{...evidence,version:3,outcome:"confirmed",ref:"B-2"})).toBe("conflict");
 expect((await bookingEvidenceView("office","10"))?.events.map(e=>e.outcome)).toEqual(["confirmed","not_found","unknown"]);
 expect((await bookingEvidenceView("office","10"))?.closed).toBe(true);
 await db.exec("INSERT INTO mrms_invoice.reviews VALUES(10,4,20,'reconciled',true);UPDATE mrms_invoice.invoices SET review_version=4 WHERE id=10");
 expect((await bookingEvidenceView("office","10"))?.closed).toBe(false);
 expect(await prepareBooking("office","10",{...prepare,review:4,expected:2,net:"11",gross:"13"})).toBe("conflict");
 expect(await prepareBooking("office","10",{...prepare,review:4,expected:2})).toBe("saved");
 expect((await bookingEvidenceView("office","10"))?.closed).toBe(true);
 expect((await bookingEvidenceView("office","10"))?.history.map(p=>p.version)).toEqual([3,2,1]);
});
it("validates split receipts and invalidates preflight when claims or source deliveries change",async()=>{
 const split={...prepare,net:"50",vat:"10",gross:"60"};
 expect((await bookingEvidenceView("office","11"))?.snapshot).toMatchObject({allocation_version:2,different_lines:0,bad_receipts:0});
 expect(await prepareBooking("office","11",split)).toBe("saved");
 await db.exec("INSERT INTO mrms_invoice.receiving_issues VALUES(40,11,2,1,'damaged')");
 vi.stubEnv("MRMS_BOOKING_ALLOW_PENDING_CLAIMS","0");
 expect((await bookingEvidenceView("office","11"))?.ready).toBe(false);
 expect(await prepareBooking("office","11",{...split,expected:1})).toBe("blocked");
 vi.stubEnv("MRMS_BOOKING_ALLOW_PENDING_CLAIMS","1");
 expect(await prepareBooking("office","11",{...split,expected:1})).toBe("invalid");
 expect(await prepareBooking("office","11",{...split,expected:1,claimPolicy:"approved_pending"})).toBe("saved");
 expect((await bookingEvidenceView("office","11"))?.ready).toBe(true);
 await db.exec(`INSERT INTO mrms_delivery.imports VALUES(23,1);INSERT INTO mrms_delivery.observations VALUES(23,2,'D2','2026-12-21','S',12,'{"itemCode":"B","unitCost":"2.5"}')`);
 expect((await bookingEvidenceView("office","11"))?.ready).toBe(false);
 expect(await recordBookingEvidence("office","11",{...evidence,preflight:2,gross:"60",outcome:"confirmed",ref:"B-3"})).toBe("conflict");
});
it("blocks a receipt already used by a booked direct invoice and unreviewed physical shortages",async()=>{
 await db.exec(`
 INSERT INTO mrms_invoice.invoices VALUES(13,1,'S','I4',1);
 INSERT INTO mrms_invoice.reviews VALUES(13,1,NULL,'needs_review',false);
 INSERT INTO mrms_invoice.lines VALUES(13,2,'A',2,5);
 INSERT INTO mrms_invoice.allocation_revisions VALUES(13,2,0,'approved');
 INSERT INTO mrms_invoice.allocation_lines VALUES(13,2,2,20,2,2);
 INSERT INTO mrms_invoice.receipt_confirmations VALUES(99,13,2,'shortage_review',false);
 `);
 const v=await bookingEvidenceView("office","13");
 expect(v?.snapshot.bad_receipts).toBeGreaterThan(0);
 expect(v?.snapshot.unresolved_counts).toBe(1);
 expect(await prepareBooking("office","13",prepare)).toBe("blocked");
});

it("requires exact current mixed-rate review for strict booking, including adjustments and revision history",async()=>{
 vi.stubEnv("MRMS_BOOKING_REQUIRE_TAX_REVIEW","1");
 vi.stubEnv("MRMS_INVOICE_TAX_REVIEW_ENABLED","1");
 vi.stubEnv("MRMS_INVOICES_ENABLED","1");
 await db.exec(`
 INSERT INTO mrms_invoice.invoices VALUES(14,1,'S','I5',1);
 INSERT INTO mrms_invoice.reviews VALUES(14,1,30,'reconciled',true);
 INSERT INTO mrms_invoice.settlement_invoice_totals VALUES(14,88.88);
 INSERT INTO mrms_invoice.lines VALUES(14,2,'X',1,20),(14,3,'Y',1,50),(14,4,'Z',1,10.5);
 INSERT INTO mrms_delivery.imports VALUES(30,1);
 INSERT INTO mrms_delivery.observations VALUES
 (30,2,'D5','2026-12-21','S',1,'{"invoiceNumber":"I5","itemCode":"X","unitCost":"20"}'),
 (30,3,'D5','2026-12-21','S',1,'{"invoiceNumber":"I5","itemCode":"Y","unitCost":"50"}'),
 (30,4,'D5','2026-12-21','S',1,'{"invoiceNumber":"I5","itemCode":"Z","unitCost":"10.5"}');
 `);
 const mixed={...prepare,net:"78.50",vat:"10.38",gross:"88.88",adjustment:"-2.00"};
 const input={expected:0,review:1,rates:{2:"0",3:"20",4:"5"},adjustments:parseAdjustments("discount 0 2.00\ndiscount 20 3.00\ncharge 5 1.00\ncharge 20 2.00")!,
 printed:{net:"78.50",vat:"10.38",gross:"88.88"},rounding:"rate" as const,basis:true,note:"Verified printed invoice basis"};
 expect(parseAdjustments("discount 101 3")).toBeNull();
 expect(await saveTaxReview("viewer","14",input)).toBe("forbidden");
 expect(await saveTaxReview("office","12",input)).toBe("forbidden");
 expect(await prepareBooking("office","14",mixed)).toBe("blocked");
 expect(await saveTaxReview("office","14",{...input,rates:{2:"0"}})).toBe("invalid");
 expect(await saveTaxReview("office","14",{...input,printed:{...input.printed,gross:"89.88"}})).toBe("saved");
 expect((await taxReviewView("office","14"))?.current.state).toBe("differs");
 expect(await prepareBooking("office","14",mixed)).toBe("blocked");
 expect(await saveTaxReview("office","14",{...input,expected:1})).toBe("saved");
 expect((await taxReviewView("office","14"))?.current.result.totals).toMatchObject({net:"78.5",vat:"10.38",gross:"88.88"});
 expect(await prepareBooking("office","14",mixed)).toBe("saved");
 expect((await bookingEvidenceView("office","14"))?.ready).toBe(true);
 expect(await saveTaxReview("office","14",{...input,expected:2})).toBe("saved");
 expect((await bookingEvidenceView("office","14"))?.ready).toBe(false);
 const confirmation={...evidence,gross:"88.88",outcome:"confirmed" as const,ref:"B-MIXED"};
 expect(await recordBookingEvidence("office","14",confirmation)).toBe("conflict");
 expect(await prepareBooking("office","14",{...mixed,expected:1})).toBe("saved");
 expect(await recordBookingEvidence("office","14",{...confirmation,preflight:2})).toBe("saved");
 expect((await taxReviewView("office","14"))?.revisions.map(r=>r.version)).toEqual([3,2,1]);
 vi.stubEnv("MRMS_BOOKING_REQUIRE_TAX_REVIEW","0");
});

it("blocks a reviewed scan's booking preflight when the worker observes a newer unimported lifecycle",async()=>{
 const root=await mkdtemp("/tmp/mrms-booking-test-");
 try{
  vi.stubEnv("MRMS_NEBULA_DELIVERY_DIR",root);
  await db.exec(`
   INSERT INTO mrms_invoice.invoices VALUES(900,1,'S','I13',1,'scan-hash');
   INSERT INTO mrms_invoice.reviews VALUES(900,1,901,'reconciled',true);
   INSERT INTO mrms_invoice.settlement_invoice_totals VALUES(900,12);
   INSERT INTO mrms_invoice.lines VALUES(900,2,'C',2,5);
   INSERT INTO mrms_delivery.imports VALUES(901,1,'{"nebula":{"delivery":"83001","supplier":"S","date":"2026-12-21"}}');
   INSERT INTO mrms_delivery.observations VALUES(901,2,'83001','2026-12-21','S',2,'{"invoiceNumber":"I13","itemCode":"C","unitCost":"5"}');
   INSERT INTO mrms_invoice.delivery_scans VALUES(1,'scan-hash','invoice',901,2);
   INSERT INTO mrms_delivery.nebula_lifecycle VALUES(901,'2026-12-21T10:01:00Z','Open','2026-12-21T10:00:00Z',repeat('a',32),0);
  `);
  expect((await bookingEvidenceView("office","900"))?.snapshot.review_ok).toBe(true);
  await mkdir(root+"/lifecycle-holds/1",{recursive:true});
  await writeFile(root+"/lifecycle-holds/1/83001.json",JSON.stringify({job_id:"b".repeat(32),observed_at:"2026-12-21T11:00:00Z",lifecycle:"Open"}));
  expect((await bookingEvidenceView("office","900"))?.snapshot.review_ok).toBe(false);
  expect(await prepareBooking("office","900",prepare)).toBe("blocked");
 }finally{vi.stubEnv("MRMS_NEBULA_DELIVERY_DIR",undefined);await rm(root,{recursive:true,force:true});}
});
