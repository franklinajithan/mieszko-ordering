import {beforeAll,afterAll,expect,it,vi} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {PgDialect} from "drizzle-orm/pg-core";
import type {SQL} from "drizzle-orm";
import {readFile} from "node:fs/promises";
const db=new PGlite(),dialect=new PgDialect();
function executor(conn:Pick<PGlite,"query">){return {execute:async(s:SQL)=>{const q=dialect.sqlToQuery(s);return (await conn.query(q.sql,q.params)).rows;}};}
vi.mock("server-only",()=>({}));
vi.mock("@/db/client",()=>({getDb:()=>({...executor(db),transaction:(task:(tx:ReturnType<typeof executor>)=>Promise<unknown>)=>db.transaction(tx=>task(executor(tx)))})}));
vi.mock("./receiving-issues",()=>({receivingIssuesEnabled:()=>true}));
import {claimFollowupRows,claimFollowupHistory,recordClaimFollowup} from "./claim-followups";
import {followupDate} from "./claim-followup-model";
beforeAll(async()=>{
 await db.exec(`
 CREATE SCHEMA mrms_invoice; CREATE SCHEMA mrms_identity; CREATE SCHEMA mrms_delivery;
 CREATE TABLE mrms_delivery.imports(id bigint PRIMARY KEY,store_id integer,mapping jsonb);
 CREATE TABLE mrms_delivery.observations(import_id bigint,source_row integer,delivery_ref text,business_date date,supplier_ref text);
 CREATE TABLE mrms_delivery.nebula_lifecycle(import_id bigint,recorded_at timestamptz,lifecycle text,observed_at timestamptz,job_id text,manifest_index integer);
 CREATE TABLE mrms_invoice.delivery_scans(store_id integer,file_sha256 text,document_kind text,import_id bigint,source_row integer);
 CREATE TABLE public.stores(id integer PRIMARY KEY,name text);
 CREATE TABLE mrms_identity.users(id bigint PRIMARY KEY,display_name text);
 CREATE TABLE mrms_identity.sessions(token_digest text,user_id bigint);
 CREATE FUNCTION mrms_identity.store_session_allows(digest text,module text,action text,store integer)
 RETURNS boolean LANGUAGE sql AS $$ SELECT store=1 AND(digest='office' OR(digest='viewer' AND action='view')) $$;
 CREATE TABLE mrms_invoice.invoices(id bigint PRIMARY KEY,store_id integer,supplier_ref text,invoice_ref text,file_sha256 text);
 CREATE TABLE mrms_invoice.lines(invoice_id bigint,source_row integer,item_code text,PRIMARY KEY(invoice_id,source_row));
 CREATE TABLE mrms_invoice.receiving_issues(id bigint PRIMARY KEY,invoice_id bigint,line_row integer);
 CREATE TABLE mrms_invoice.receipt_confirmations(id bigint PRIMARY KEY,invoice_id bigint,line_row integer,confirmed_at timestamptz);
 CREATE TABLE mrms_invoice.claim_drafts(issue_id bigint,version integer,confirmation_id bigint,net_value numeric(42,2),vat_value numeric(42,2),PRIMARY KEY(issue_id,version));
 CREATE TABLE mrms_invoice.claim_dispatch_evidence(issue_id bigint,version integer,sent_date date,PRIMARY KEY(issue_id,version));
 CREATE TABLE mrms_invoice.claim_credit_allocations(issue_id bigint,gross_amount numeric(20,2));
 INSERT INTO public.stores VALUES(1,'Hayes'),(2,'Watford');
 INSERT INTO mrms_identity.users VALUES(1,'Reviewer');
 INSERT INTO mrms_identity.sessions VALUES('office',1),('viewer',1);
 INSERT INTO mrms_invoice.invoices VALUES(10,1,'S1','INV1'),(11,2,'S1','INV2');
 INSERT INTO mrms_invoice.lines VALUES(10,2,'A'),(10,3,'B'),(11,2,'X');
 INSERT INTO mrms_invoice.receiving_issues VALUES(20,10,2),(21,10,3),(22,11,2);
 INSERT INTO mrms_invoice.receipt_confirmations VALUES(30,10,2),(31,10,3),(32,11,2);
 INSERT INTO mrms_invoice.claim_drafts VALUES(20,1,30,7.50,0),(21,1,31,4,0),(22,1,32,7,0);
 INSERT INTO mrms_invoice.claim_dispatch_evidence VALUES(20,1,'2026-01-01'),(21,1,'2026-01-01'),(22,1,'2026-01-01');
 INSERT INTO mrms_invoice.claim_credit_allocations VALUES(20,5),(21,4);
 `);
 const migration=await readFile("migrations/manual/2026-12-22-mrms-claim-followups.sql","utf8");await db.exec(migration);await db.exec(migration);
},30000);
afterAll(async()=>{await db.close();});
const input={issue:"20",version:1,expected:0,status:"credit_promised" as const,due:"2026-01-02",note:"Supplier promised remaining credit"};
it("shows an actual partial-credit claim, scopes the queue and excludes fully attributed credit from active",async()=>{
 const queue=await claimFollowupRows("office",null,true);
 expect(queue).toHaveLength(1);
 expect(queue[0]).toMatchObject({issue:"20",store:"Hayes",remaining:"2.50",due_state:"No follow-up date"});
 expect((await claimFollowupRows("office",null,false)).map(x=>x.issue)).toEqual(["20","21"]);
 expect(await claimFollowupRows("office","11",false)).toEqual([]);
});
it("records promised credit without altering settlement; replay is idempotent and conflicts are rejected",async()=>{
 expect(await recordClaimFollowup("office","10",input)).toBe("saved");
 expect(await recordClaimFollowup("office","10",input)).toBe("unchanged");
 expect(await recordClaimFollowup("office","10",{...input,note:"Different note"})).toBe("conflict");
 expect((await claimFollowupRows("office","10",true))[0]).toMatchObject({status:"credit_promised",revision:1,remaining:"2.50",due_state:"Overdue"});
 expect((await claimFollowupHistory("office","10"))).toHaveLength(1);
 expect(await recordClaimFollowup("office","10",{...input,expected:1,status:"disputed",note:"Supplier disputed amount"})).toBe("saved");
 expect((await claimFollowupHistory("office","10")).map(x=>x.revision)).toEqual([2,1]);
});
it("denies restricted users/cross-store and prevents stale claims and invalid due dates",async()=>{
 expect(await recordClaimFollowup("viewer","10",input)).toBe("forbidden");
 expect(await recordClaimFollowup("office","11",{...input,issue:"22"})).toBe("forbidden");
 expect(await recordClaimFollowup("office","10",{...input,expected:2,due:"2025-12-31"})).toBe("date");
 expect(followupDate("2026-02-30")).toBe(false);
 await db.exec("INSERT INTO mrms_invoice.receipt_confirmations VALUES(50,10,2)");
 expect(await recordClaimFollowup("office","10",{...input,expected:2})).toBe("stale");
 expect((await claimFollowupRows("office","10",true))[0].due_state).toBe("Review revised claim");
 expect(await claimFollowupHistory("office","11")).toEqual([]);
});
