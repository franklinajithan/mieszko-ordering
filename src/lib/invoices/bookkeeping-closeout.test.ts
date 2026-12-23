import {afterAll,beforeAll,expect,it,vi} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {PgDialect} from "drizzle-orm/pg-core";
import type {SQL} from "drizzle-orm";
const db=new PGlite(),dialect=new PgDialect();
vi.mock("server-only",()=>({}));
vi.mock("@/db/client",()=>({getDb:()=>({execute:async(s:SQL)=>{const q=dialect.sqlToQuery(s);return (await db.query(q.sql,q.params)).rows;}})}));
import {pageModule} from "../auth/route-catalog";
import {bookkeepingCloseout} from "./bookkeeping-closeout";
beforeAll(async()=>{
 await db.exec(`
 CREATE SCHEMA mrms_invoice; CREATE SCHEMA mrms_identity; CREATE SCHEMA mrms_delivery;
 CREATE TABLE mrms_delivery.imports(id bigint PRIMARY KEY,store_id integer,mapping jsonb);
 CREATE TABLE mrms_delivery.observations(import_id bigint,source_row integer,delivery_ref text,business_date date,supplier_ref text);
 CREATE TABLE mrms_delivery.nebula_lifecycle(import_id bigint,recorded_at timestamptz,lifecycle text,observed_at timestamptz,job_id text,manifest_index integer);
 CREATE TABLE mrms_invoice.delivery_scans(store_id integer,file_sha256 text,document_kind text,import_id bigint,source_row integer);
 CREATE TABLE public.stores(id int PRIMARY KEY,name text);
 CREATE FUNCTION mrms_identity.store_session_allows(digest text,module text,action text,store int)
 RETURNS boolean LANGUAGE sql AS $$SELECT digest='office' AND store=1$$;
 CREATE TABLE mrms_invoice.invoices(id bigint PRIMARY KEY,store_id int,supplier_ref text,invoice_ref text,invoice_date date,review_version int,file_sha256 text);
 CREATE TABLE mrms_invoice.lines(invoice_id bigint,item_code text,invoiced_units numeric,net_unit_cost numeric);
 CREATE TABLE mrms_invoice.reviews(invoice_id bigint,review_version int,outcome text,verified_basis bool);
 CREATE TABLE mrms_invoice.allocation_revisions(invoice_id bigint,version int,status text);
 CREATE TABLE mrms_invoice.booking_evidence(invoice_id bigint,version int,outcome text,review_version int,external_ref text,gross_amount numeric);
 CREATE TABLE mrms_invoice.settlement_invoice_totals(invoice_id bigint,gross_amount numeric);
 CREATE TABLE mrms_invoice.settlement_allocations(evidence_id bigint,invoice_id bigint,gross_amount numeric);
 CREATE TABLE mrms_invoice.settlement_evidence(id bigint,store_id int,supplier_ref text,evidence_type text);
 CREATE TABLE mrms_invoice.receiving_issues(id bigint,invoice_id bigint,line_row int);
 CREATE TABLE mrms_invoice.receipt_confirmations(id bigint,invoice_id bigint,line_row int,confirmed_at timestamptz);
 CREATE TABLE mrms_invoice.claim_drafts(issue_id bigint,version int,confirmation_id bigint,net_value numeric,vat_value numeric);
 CREATE TABLE mrms_invoice.claim_dispatch_evidence(issue_id bigint,version int);
 CREATE TABLE mrms_invoice.claim_credit_allocations(issue_id bigint,gross_amount numeric);
 INSERT INTO stores VALUES(1,'Hayes'),(2,'Watford');
 INSERT INTO mrms_invoice.invoices VALUES(10,1,'S1','0001','2026-12-21',2),(11,1,'S2','0002','2026-12-22',1),(12,2,'S1','OTHER','2026-12-22',1),(13,1,'S1','OLD','2026-11-21',1);
 INSERT INTO mrms_invoice.lines VALUES(10,'A',20,2.5),(10,'B',5,2),(11,'C',2,3),(12,'SECRET',100,100);
 INSERT INTO mrms_invoice.reviews VALUES(10,2,'reconciled',true),(11,1,'needs_review',false);
 INSERT INTO mrms_invoice.allocation_revisions VALUES(10,2,'approved'),(10,3,'approved');
 INSERT INTO mrms_invoice.booking_evidence VALUES(10,1,'unknown',1,NULL,72),(10,2,'confirmed',1,'EX-01',72),(11,1,'unknown',1,NULL,6);
 INSERT INTO mrms_invoice.settlement_invoice_totals VALUES(10,72),(12,10000);
 INSERT INTO mrms_invoice.settlement_evidence VALUES(1,1,'S1','bank_payment'),(2,1,'S1','credit_note'),(3,2,'S1','bank_payment');
 INSERT INTO mrms_invoice.settlement_allocations VALUES(1,10,30),(2,10,5),(3,12,10000);
 INSERT INTO mrms_invoice.receiving_issues VALUES(20,10,2),(21,11,2),(22,10,3);
 INSERT INTO mrms_invoice.receipt_confirmations VALUES(30,10,2),(31,10,3),(32,10,3);
 INSERT INTO mrms_invoice.claim_drafts VALUES(20,1,30,7.5,0),(22,1,31,10,0);
 INSERT INTO mrms_invoice.claim_dispatch_evidence VALUES(20,1),(22,1);
 INSERT INTO mrms_invoice.claim_credit_allocations VALUES(20,5);
 `);
},30000);
afterAll(async()=>{await db.close();});
const input={digest:"office",store:null,from:"2026-12-01",to:"2026-12-31",search:"",filter:"all" as const,page:0};
it("counts each invoice once across approved split revisions, claim lines and settlement entries",async()=>{
 const result=await bookkeepingCloseout(input);
 expect(result.totals).toMatchObject({invoices:2,gross_missing:1,issues:3,booking_pending:2,booking_unknown:1,review_pending:1});
 expect(Number(result.totals.known_gross)).toBe(72);
 expect(Number(result.totals.booked_gross)).toBe(72);
 expect(Number(result.totals.known_balance)).toBe(37);
 expect(Number(result.totals.paid)).toBe(30);
 expect(Number(result.totals.credits)).toBe(5);
 expect(Number(result.totals.sent_open)).toBe(2.5); // stale second claim excluded, issue stays open
 expect(Number(result.totals.line_net)).toBe(66);
 expect(result.rows[0]).toMatchObject({id:"10",booking:"Booked - review revised",allocation_version:3,payment:"Part settled",issues:2});
 expect(result.rows[1]).toMatchObject({id:"11",gross:null,balance:null,booking:"Unknown - check destination",payment:"Unknown gross"});
});
it("filters work queues while keeping period totals; search and role restrictions apply before totals",async()=>{
 const result=await bookkeepingCloseout({...input,filter:"unknown"});
 expect(result.filtered).toBe(1);expect(result.rows[0].id).toBe("11");expect(result.totals.invoices).toBe(2);
 expect((await bookkeepingCloseout({...input,filter:"gross_missing"})).rows.map(r=>r.id)).toEqual(["11"]);
 expect((await bookkeepingCloseout({...input,filter:"balance"})).rows.map(r=>r.id)).toEqual(["10"]);
 expect((await bookkeepingCloseout({...input,search:"0001"})).totals.invoices).toBe(1);
 expect((await bookkeepingCloseout({...input,search:"SECRET"})).totals.invoices).toBe(0);
 expect((await bookkeepingCloseout({...input,store:2})).rows).toEqual([]);
 expect((await bookkeepingCloseout({...input,digest:"denied"})).rows).toEqual([]);
});

it("registers the closeout page under the invoice module",()=>expect(pageModule("/bookkeeping/closeout")).toBe("invoice"));
