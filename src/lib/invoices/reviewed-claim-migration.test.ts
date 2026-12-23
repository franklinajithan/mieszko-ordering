import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {describe,it,expect} from "vitest";
describe("reviewed claim quantity revision migration",()=>{
 it("is additive and idempotent, with preserved old rows and nonnegative immutable version quantities",async()=>{
  const db=await PGlite.create();
  try{
   await db.exec("CREATE SCHEMA mrms_invoice; CREATE TABLE mrms_invoice.claim_drafts (id bigint PRIMARY KEY, net_value numeric NOT NULL); INSERT INTO mrms_invoice.claim_drafts VALUES (1,10)");
   const migration=await readFile("migrations/manual/2026-12-23-mrms-reviewed-claim-quantity-revisions.sql","utf8");
   await db.exec(migration);await db.exec(migration);
   expect((await db.query("SELECT adjusted_quantity FROM mrms_invoice.claim_drafts WHERE id=1")).rows).toEqual([{adjusted_quantity:null}]);
   await expect(db.exec("INSERT INTO mrms_invoice.claim_drafts VALUES(2,0,-1)")).rejects.toThrow();
   await db.exec("INSERT INTO mrms_invoice.claim_drafts VALUES(2,0,0)");
   expect((await db.query("SELECT net_value::text,adjusted_quantity::text FROM mrms_invoice.claim_drafts ORDER BY id")).rows).toEqual([{net_value:"10",adjusted_quantity:null},{net_value:"0",adjusted_quantity:"0.000000"}]);
   await db.exec("BEGIN; ALTER TABLE mrms_invoice.claim_drafts DROP COLUMN adjusted_quantity; ROLLBACK;");
   expect((await db.query("SELECT adjusted_quantity::text FROM mrms_invoice.claim_drafts WHERE id=2")).rows).toEqual([{adjusted_quantity:"0.000000"}]);
  }finally{await db.close();}
 });
});
