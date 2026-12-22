import {beforeAll,afterAll,expect,it,vi} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {PgDialect} from "drizzle-orm/pg-core";
import type {SQL} from "drizzle-orm";
import {readFile} from "node:fs/promises";
const db=new PGlite(),dialect=new PgDialect();
function executor(conn:Pick<PGlite,"query">){return {execute:async(s:SQL)=>{const q=dialect.sqlToQuery(s);return (await conn.query(q.sql,q.params)).rows;}};}
vi.mock("server-only",()=>({}));
vi.mock("@/db/client",()=>({getDb:()=>({...executor(db),transaction:(task:(tx:ReturnType<typeof executor>)=>Promise<unknown>)=>db.transaction(tx=>task(executor(tx)))})}));
import {catalogueFollowupView,catalogueFollowupQueue,catalogueFollowupStatuses,saveCatalogueFollowup} from "./catalogue-followups";
import {catalogueStage,validateProposal,proposalMargin,type CatalogueProposal} from "./catalogue-followup-model";
import {pageModule,apiRule} from "../auth/route-catalog";
beforeAll(async()=>{
 await db.exec(`
 CREATE SCHEMA mrms_delivery;CREATE SCHEMA mrms_identity;
 CREATE TABLE public.stores(id integer PRIMARY KEY,name text);
 CREATE TABLE mrms_identity.users(id bigint PRIMARY KEY,display_name text);
 CREATE TABLE mrms_identity.sessions(token_digest text,user_id bigint);
 CREATE FUNCTION mrms_identity.store_session_allows(digest text,module text,action text,store integer)
 RETURNS boolean LANGUAGE sql AS $$ SELECT store=1 AND(digest='office' OR(digest='shop' AND action IN ('view','create') AND NOT(module='invoice' AND action='create'))) $$;
 CREATE TABLE mrms_delivery.imports(id bigint PRIMARY KEY,store_id integer,original_name text);
 CREATE TABLE mrms_delivery.observations(import_id bigint,source_row integer,supplier_ref text,delivery_ref text,business_date date,delivered_quantity numeric,normalised_values jsonb,PRIMARY KEY(import_id,source_row));
 INSERT INTO public.stores VALUES(1,'Hayes'),(2,'Watford');
 INSERT INTO mrms_identity.users VALUES(1,'Office'),(2,'Shop');
 INSERT INTO mrms_identity.sessions VALUES('office',1),('shop',2);
 INSERT INTO mrms_delivery.imports VALUES(10,1,'Original.xlsx'),(11,2,'Foreign.xlsx'),(12,1,'History.xlsx');
 INSERT INTO mrms_delivery.observations VALUES
 (10,2,'S1','D1','2026-12-21',3,'{"barcode":"0012345678901","productName":"New item","supplierProductCode":"0001","invoiceNumber":"0010"}'),
 (10,4,'S1','D3','2026-12-21',1,'{"barcode":"0012345678901","productName":"Duplicate candidate"}'),
 (10,3,'S1','D2','2026-12-21',1,'{"barcode":"0012345678902","productName":"Existing item","supplierProductCode":"0002"}'),
 (11,2,'S1','D1','2026-12-21',3,'{"barcode":"0012345678901","itemCode":"FOREIGN"}'),
 (12,2,'S2','OTHER','2026-12-20',1,'{"barcode":"0012345678902","itemCode":"EX001","productName":"Existing item"}');
 `);
 const migration=await readFile("migrations/manual/2026-12-22-mrms-catalogue-followups.sql","utf8");await db.exec(migration);await db.exec(migration);
},30000);
afterAll(async()=>{await db.close();});
const proposal:CatalogueProposal={classification:"genuinely_new",barcode:"0012345678901",description:"New item",brand:null,size:null,pack:"1",unit:"each",supplierCode:"0001",invoiceRef:"0010",invoiceQuantity:"3",invoiceLineNet:"6",caseCost:null,unitCost:"2",vat:"0",department:"Grocery",retail:null,knownCode:null,photoRef:null};
const note="Verified original evidence";
it("checks source scope, draft fields, permissions, approval and stale revisions",async()=>{
 expect(validateProposal({...proposal,vat:"101"},false)).toBe(false);
 expect(proposalMargin({...proposal,retail:"4"})).toBe("50.00");expect(proposalMargin(proposal)).toBeNull();
 expect(validateProposal({...proposal,barcode:null},false)).toBe(true);
 expect(validateProposal({...proposal,barcode:null},true)).toBe(false);
 expect(catalogueStage("draft","verify_rescan")).toBeNull();
 expect(await saveCatalogueFollowup("shop","11",2,{expected:0,action:"draft",proposal,note})).toBe("forbidden");
 expect(await catalogueFollowupView("office","11",2)).toBeUndefined();
 expect(await saveCatalogueFollowup("shop","10",2,{expected:0,action:"draft",proposal,note})).toBe("saved");
 expect(await saveCatalogueFollowup("shop","10",2,{expected:1,action:"approve",note})).toBe("forbidden");
 expect(await saveCatalogueFollowup("office","10",2,{expected:0,action:"approve",note})).toBe("conflict");
 expect(await saveCatalogueFollowup("office","10",2,{expected:1,action:"approve",note})).toBe("saved");
 expect(await saveCatalogueFollowup("office","10",4,{expected:0,action:"draft",proposal,note})).toBe("saved");
 expect(await saveCatalogueFollowup("office","10",4,{expected:1,action:"approve",note})).toBe("blocked");
 expect(await saveCatalogueFollowup("office","10",2,{expected:2,action:"ho_confirmed",assignedCode:"000123",reference:"HO-1",note})).toBe("saved");
 expect(await saveCatalogueFollowup("office","10",2,{expected:3,action:"download_failed",reference:"DL-1",note})).toBe("saved");
 expect((await catalogueFollowupQueue("office",null,true,null))[0]).toMatchObject({stage:"download_failed"});
 expect(await saveCatalogueFollowup("office","10",2,{expected:4,action:"downloaded",reference:"DL-2",note})).toBe("saved");
});
it("blocks old, ambiguous, incorrect and foreign imports; verifies exact newer rescan and reopens revised source",async()=>{
 expect(await saveCatalogueFollowup("office","10",2,{expected:5,action:"verify_rescan",note})).toBe("blocked");
 await db.exec(`INSERT INTO mrms_delivery.imports VALUES(20,1,'Rescan1.xlsx');
 INSERT INTO mrms_delivery.observations VALUES (20,2,'S1','D1','2026-12-21',3,'{"barcode":"0012345678901","itemCode":"WRONG","supplierProductCode":"0001"}')`);
 expect(await saveCatalogueFollowup("office","10",2,{expected:5,action:"verify_rescan",note})).toBe("blocked");
 await db.exec(`INSERT INTO mrms_delivery.imports VALUES(21,1,'Duplicate.xlsx');
 INSERT INTO mrms_delivery.observations VALUES (21,2,'S1','D1','2026-12-21',3,'{"barcode":"0012345678901","itemCode":"000123","supplierProductCode":"0001"}'),(21,3,'S1','D1','2026-12-21',3,'{"barcode":"0012345678901","itemCode":"000123","supplierProductCode":"0001"}')`);
 expect(await saveCatalogueFollowup("office","10",2,{expected:5,action:"verify_rescan",note})).toBe("blocked");
 await db.exec(`INSERT INTO mrms_delivery.imports VALUES(22,1,'Verified.xlsx');
 INSERT INTO mrms_delivery.observations VALUES (22,2,'S1','D1','2026-12-21',3,'{"barcode":"0012345678901","itemCode":"000123","supplierProductCode":"0001"}')`);
 expect(await saveCatalogueFollowup("office","10",2,{expected:5,action:"verify_rescan",note})).toBe("saved");
 expect((await catalogueFollowupView("office","10",2))?.current).toMatchObject({stage:"rescan_verified",assigned_code:"000123",rescan_import:"22",rescan_row:2});
 expect((await catalogueFollowupQueue("office",null,true,null)).map(r=>r.source_row)).toEqual([4]);
 expect(await catalogueFollowupStatuses("office","10")).toEqual(expect.arrayContaining([{row:2,stage:"rescan_verified",stale:false}]));
 expect(await catalogueFollowupStatuses("office","11")).toEqual([]);
 expect((await catalogueFollowupQueue("office",null,false,null))).toHaveLength(2);
 expect((await catalogueFollowupQueue("office",2,false,null))).toEqual([]);
 await db.exec(`INSERT INTO mrms_delivery.imports VALUES(23,1,'Changed.xlsx');INSERT INTO mrms_delivery.observations VALUES (23,2,'S1','D1','2026-12-21',3,'{"barcode":"0012345678901"}')`);
 expect((await catalogueFollowupQueue("office",null,true,null))[0].stale).toBe(true);
 expect((await catalogueFollowupStatuses("office","10"))[0].stale).toBe(true);
 expect(await saveCatalogueFollowup("office","10",2,{expected:6,action:"reopen",note})).toBe("saved");
 expect((await catalogueFollowupView("office","10",2))?.revisions.map(r=>r.version)).toEqual([7,6,5,4,3,2,1]);
});
it("finds existing barcode across same-store suppliers, blocks duplicate creation, accepts known code proposal",async()=>{
 const next={...proposal,barcode:"0012345678902",supplierCode:"0002",description:"Existing item"};
 const v=await catalogueFollowupView("office","10",3);
 expect(v?.candidates[0]).toMatchObject({item:"EX001",supplier:"S2"});
 expect(await saveCatalogueFollowup("office","10",3,{expected:0,action:"draft",proposal:next,note})).toBe("saved");
 expect(await saveCatalogueFollowup("office","10",3,{expected:1,action:"approve",note})).toBe("blocked");
 expect(await saveCatalogueFollowup("office","10",3,{expected:1,action:"draft",proposal:{...next,classification:"existing",knownCode:"EX001"},note})).toBe("saved");
 expect(await saveCatalogueFollowup("office","10",3,{expected:2,action:"approve",note})).toBe("saved");
 expect(await saveCatalogueFollowup("office","10",3,{expected:3,action:"ho_confirmed",assignedCode:"OTHER",reference:"HO-2",note})).toBe("invalid");
 expect(pageModule("/deliveries/10/catalogue/3")).toBe("delivery");
 expect(pageModule("/bookkeeping/catalogue")).toBe("invoice");
 expect(apiRule("/api/delivery-imports/10/catalogue/3","POST",new URLSearchParams())).toEqual({module:"delivery",action:"view"});
});
