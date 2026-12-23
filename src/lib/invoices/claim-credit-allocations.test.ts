import {beforeAll,afterAll,expect,it,vi} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {PgDialect} from "drizzle-orm/pg-core";
import type {SQL} from "drizzle-orm";
import {readFile} from "node:fs/promises";
const db=new PGlite(),dialect=new PgDialect();
function executor(conn:Pick<PGlite,"query">){
 return {execute:async(statement:SQL)=>{const q=dialect.sqlToQuery(statement);return (await conn.query(q.sql,q.params)).rows;}};
}
vi.mock("server-only",()=>({}));
vi.mock("@/db/client",()=>({getDb:()=>({...executor(db),transaction:(task:(tx:ReturnType<typeof executor>)=>Promise<unknown>)=>db.transaction(tx=>task(executor(tx)))})}));
vi.mock("./receiving-issues",()=>({receivingIssuesEnabled:()=>true}));
import {claimCreditView,recordClaimCredit} from "./claim-credit-allocations";

beforeAll(async()=>{
 await db.exec(`
 CREATE SCHEMA mrms_invoice; CREATE SCHEMA mrms_identity; CREATE SCHEMA mrms_delivery;
 CREATE TABLE mrms_delivery.imports(id bigint PRIMARY KEY,store_id integer,mapping jsonb);
 CREATE TABLE mrms_delivery.observations(import_id bigint,source_row integer,delivery_ref text,business_date date,supplier_ref text);
 CREATE TABLE mrms_delivery.nebula_lifecycle(import_id bigint,recorded_at timestamptz,lifecycle text,observed_at timestamptz,job_id text,manifest_index integer);
 CREATE TABLE mrms_invoice.delivery_scans(store_id integer,file_sha256 text,document_kind text,import_id bigint,source_row integer);
 CREATE TABLE mrms_identity.users(id bigint PRIMARY KEY,display_name text);
 CREATE TABLE mrms_identity.sessions(token_digest text,user_id bigint);
 CREATE FUNCTION mrms_identity.store_session_allows(digest text,module text,action text,store integer)
 RETURNS boolean LANGUAGE sql AS $$ SELECT store=1 AND(digest='office' OR(digest='viewer' AND action='view')) $$;
 CREATE TABLE mrms_invoice.invoices(id bigint PRIMARY KEY,store_id integer,supplier_ref text,file_sha256 text);
 CREATE TABLE mrms_invoice.lines(invoice_id bigint,source_row integer,item_code text,PRIMARY KEY(invoice_id,source_row));
 CREATE TABLE mrms_invoice.receiving_issues(id bigint PRIMARY KEY,invoice_id bigint,line_row integer,reason text);
 CREATE TABLE mrms_invoice.receipt_confirmations(id bigint PRIMARY KEY,invoice_id bigint,line_row integer,confirmed_at timestamptz);
 CREATE TABLE mrms_invoice.claim_drafts(issue_id bigint,version integer,confirmation_id bigint,net_value numeric(42,2),vat_value numeric(42,2),PRIMARY KEY(issue_id,version));
 CREATE TABLE mrms_invoice.claim_dispatch_evidence(issue_id bigint,version integer,PRIMARY KEY(issue_id,version));
 CREATE TABLE mrms_invoice.settlement_evidence(id bigint PRIMARY KEY,store_id integer,supplier_ref text,evidence_type text,source_ref text);
 CREATE TABLE mrms_invoice.settlement_allocations(evidence_id bigint,invoice_id bigint,gross_amount numeric(20,2),PRIMARY KEY(evidence_id,invoice_id));
 INSERT INTO mrms_identity.users VALUES(1,'Reviewer');
 INSERT INTO mrms_identity.sessions VALUES('office',1),('viewer',1);
 INSERT INTO mrms_invoice.invoices VALUES(10,1,'S1'),(11,2,'S1');
 INSERT INTO mrms_invoice.lines VALUES(10,2,'A'),(10,3,'B'),(11,2,'X');
 INSERT INTO mrms_invoice.receiving_issues VALUES(20,10,2,'missing'),(21,10,3,'damaged'),(22,11,2,'missing');
 INSERT INTO mrms_invoice.receipt_confirmations VALUES(30,10,2),(31,10,3),(32,11,2);
 INSERT INTO mrms_invoice.claim_drafts VALUES(20,1,30,7.50,0),(21,1,31,4,0),(22,1,32,7,0);
 INSERT INTO mrms_invoice.claim_dispatch_evidence VALUES(20,1),(21,1),(22,1);
 INSERT INTO mrms_invoice.settlement_evidence VALUES(40,1,'S1','credit_note','CN1'),(41,1,'S1','credit_note','CN2'),(42,1,'S1','bank_payment','PAY'),(43,2,'S1','credit_note','PRIVATE');
 INSERT INTO mrms_invoice.settlement_allocations VALUES(40,10,5),(41,10,9),(42,10,20),(43,11,7);
 `);
 const migration=await readFile("migrations/manual/2026-12-22-mrms-claim-credit-allocations.sql","utf8");
 await db.exec(migration);await db.exec(migration);
},30000);
afterAll(async()=>{await db.close();});
const input={issue:"20",version:1,evidence:"40",gross:"5",note:"Verified note"};
it("allocates a £5 credit to £7.50 sent claim exactly once with £2.50 outstanding",async()=>{
 expect(await recordClaimCredit("office","10",input)).toBe("saved");
 expect(await recordClaimCredit("office","10",input)).toBe("duplicate");
 const view=await claimCreditView("office","10");
 expect(view!.claims[0]).toMatchObject({id:"20",gross:"7.50",attributed:"5.00",remaining:"2.50",current:true});
 expect(view!.credits.map(c=>c.id)).toEqual(["40","41"]);
 expect(view!.credits[0].remaining).toBe("0.00");
 expect(view!.history).toHaveLength(1);
 expect((await db.query("SELECT sum(gross_amount)::text AS value FROM mrms_invoice.settlement_allocations WHERE invoice_id=10")).rows[0]).toEqual({value:"34.00"});
});
it("rejects over-attribution, different invoice issue, bank payment and restricted account",async()=>{
 expect(await recordClaimCredit("office","10",{...input,issue:"21",gross:"1"})).toBe("exceeds");
 expect(await recordClaimCredit("office","10",{...input,evidence:"41",gross:"2.51"})).toBe("exceeds");
 expect(await recordClaimCredit("office","10",{...input,evidence:"42"})).toBe("stale");
 expect(await recordClaimCredit("office","10",{...input,issue:"22"})).toBe("invalid");
 expect(await recordClaimCredit("viewer","10",{...input,evidence:"41",gross:"1"})).toBe("forbidden");
 expect(await claimCreditView("office","11")).toBeUndefined();
});
it("preserves credited history but blocks superseded claim/current count",async()=>{
 await db.exec("INSERT INTO mrms_invoice.receipt_confirmations VALUES(50,10,2)");
 expect(await recordClaimCredit("office","10",{...input,evidence:"41",gross:"2.50"})).toBe("stale");
 const view=await claimCreditView("office","10");
 expect(view!.claims[0]).toMatchObject({remaining:"2.50",current:false});
 expect(view!.history).toHaveLength(1);
});
