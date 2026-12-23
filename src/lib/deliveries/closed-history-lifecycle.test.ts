import {describe,it,expect} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {PgDialect} from "drizzle-orm/pg-core";
import {readFile} from "node:fs/promises";
import {closedHistoryPredicate} from "./closed-history";

describe("Verified Nebula lifecycle and ordering history",()=>{
  it("uses the latest actual lifecycle even when workbook bytes are unchanged",async()=>{
    const db=new PGlite();
    try{
      await db.exec(`CREATE SCHEMA mrms_delivery;
        CREATE TABLE mrms_delivery.imports(id bigint primary key,store_id int,created_at timestamptz);
        CREATE TABLE mrms_delivery.observations(import_id bigint,supplier_ref text,delivery_ref text,business_date date,normalised_values jsonb);
        INSERT INTO mrms_delivery.imports VALUES(1,1,'2026-12-01'),(2,1,'2026-12-02'),(3,2,'2026-12-02');
        INSERT INTO mrms_delivery.observations VALUES
          (1,'supplier','delivery','2026-12-01','{"status":"Closed","itemCode":"A"}'),
          (2,'changed supplier','delivery','2026-12-02','{"status":"Open","itemCode":"B","supplierProductCode":"SUP1","productName":"Product"}'),
          (3,'supplier','delivery','2026-12-02','{"status":"Closed","itemCode":"OTHER"}');`);
      const migration=await readFile("migrations/manual/2026-12-23-mrms-nebula-lifecycle.sql","utf8");
      await db.exec(migration);await db.exec(migration);
      const predicate=new PgDialect().sqlToQuery(closedHistoryPredicate("i")).sql;
      const query=async()=> (await db.query<{id:number;code:string;supplier:string;name:string}>(
        "SELECT o.import_id::int AS id,o.normalised_values->>'itemCode' AS code,o.normalised_values->>'supplierProductCode' AS supplier,o.normalised_values->>'productName' AS name FROM mrms_delivery.observations o JOIN mrms_delivery.imports i ON i.id=o.import_id WHERE i.store_id=1 "+predicate)).rows;
      const event=(key:string,status:string,day:string)=>db.query("INSERT INTO mrms_delivery.nebula_lifecycle(job_id,manifest_index,import_id,lifecycle,observed_at) VALUES ($1,1,2,$2,$3)",[key.repeat(32),status,day]);
      expect(await query()).toEqual([]);
      const other=await db.query("SELECT o.import_id::int AS id FROM mrms_delivery.observations o JOIN mrms_delivery.imports i ON i.id=o.import_id WHERE i.store_id=2 "+predicate);
      expect(other.rows).toEqual([{id:3}]);
      await event("a","Closed","2026-12-03");
      expect(await query()).toEqual([{id:2,code:"B",supplier:"SUP1",name:"Product"}]);
      await event("b","Open","2026-12-04");expect(await query()).toEqual([]);
      await event("c","Closed","2026-12-05");expect(await query()).toHaveLength(1);
      await event("d","Suspended","2026-12-06");expect(await query()).toEqual([]);
      await event("e","Closed","2026-12-05T12:00:00Z");expect(await query()).toEqual([]);
      await event("f","Unknown","2026-12-07");expect(await query()).toEqual([]);
    }finally{await db.close();}
  });
  it("fails Closed-history reuse while a newer source fence is not covered by an imported observation",async()=>{
    const db=new PGlite();
    try{
      await db.exec(`CREATE SCHEMA mrms_delivery;
        CREATE TABLE mrms_delivery.imports(id bigint primary key,store_id int,created_at timestamptz,mapping jsonb);
        CREATE TABLE mrms_delivery.observations(import_id bigint,supplier_ref text,delivery_ref text,business_date date,normalised_values jsonb);
        INSERT INTO mrms_delivery.imports VALUES(1,1,'2026-12-01','{"nebula":{}}'),(2,2,'2026-12-01','{"nebula":{}}'),(3,1,'2026-12-01','{}');
        INSERT INTO mrms_delivery.observations VALUES
          (1,'supplier','42','2026-12-01','{"status":"Closed"}'),(2,'supplier','42','2026-12-01','{"status":"Closed"}'),
          (3,'supplier','43','2026-12-01','{"status":"Closed"}');`);
      await db.exec(await readFile("migrations/manual/2026-12-23-mrms-nebula-lifecycle.sql","utf8"));
      await db.exec("INSERT INTO mrms_delivery.nebula_lifecycle(job_id,manifest_index,import_id,lifecycle,observed_at) VALUES ('"+'a'.repeat(32)+"',1,1,'Closed','2026-12-02')");
      const fences={available:true,rows:[{store_id:1,delivery:"42",observed_at:"2026-12-03T00:00:00.000Z",job_id:"b".repeat(32),lifecycle:"Closed"}]};
      const query=async(fence:typeof fences)=>{
        const q=new PgDialect().sqlToQuery(closedHistoryPredicate("i",fence));
        return (await db.query("SELECT i.id::int FROM mrms_delivery.observations o JOIN mrms_delivery.imports i ON i.id=o.import_id WHERE TRUE "+q.sql+" ORDER BY i.id",q.params)).rows;
      };
      expect(await query(fences)).toEqual([{id:2},{id:3}]);
      expect(await query({available:false,rows:[]})).toEqual([{id:3}]);
      await db.exec("INSERT INTO mrms_delivery.nebula_lifecycle(job_id,manifest_index,import_id,lifecycle,observed_at) VALUES ('"+'b'.repeat(32)+"',1,1,'Closed','2026-12-03')");
      expect(await query(fences)).toEqual([{id:1},{id:2},{id:3}]);
    }finally{await db.close();}
  });

});
