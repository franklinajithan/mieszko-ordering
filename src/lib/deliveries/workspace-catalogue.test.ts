import {beforeAll,afterAll,describe,expect,it,vi} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {PgDialect} from "drizzle-orm/pg-core";
import type {SQL} from "drizzle-orm";

const db=new PGlite();
const dialect=new PgDialect();
vi.mock("server-only",()=>({}));
vi.mock("@/db/client",()=>({getDb:()=>({execute:async(statement:SQL)=>{
  const query=dialect.sqlToQuery(statement);
  return (await db.query(query.sql,query.params)).rows;
}})}));
import {deliveryCatalogueReview} from "./workspace-catalogue";

beforeAll(async()=>{
  await db.exec(`
    CREATE SCHEMA mrms_delivery; CREATE SCHEMA mrms_identity;
    CREATE TABLE mrms_delivery.imports(id bigint PRIMARY KEY,store_id integer);
    CREATE TABLE mrms_delivery.observations(import_id bigint,source_row integer,supplier_ref text,
      delivery_ref text,delivered_quantity numeric,normalised_values jsonb);
    CREATE TABLE mrms_delivery.quality_issues(id bigint,import_id bigint,source_row integer,rule text,status text);
    CREATE FUNCTION mrms_identity.store_session_allows(digest text,module text,action text,store integer)
      RETURNS boolean LANGUAGE sql AS $$ SELECT store=1 AND
        (digest='office' OR (digest='shop' AND module='delivery' AND action='view')) $$;
    INSERT INTO mrms_delivery.imports VALUES(10,1),(11,2);
    INSERT INTO mrms_delivery.observations VALUES
      (10,2,'S1','D1',3,'{"barcode":"001234","productName":"New pack","unitCost":"1.25"}'),
      (10,3,'S1','D1',4,'{"itemCode":"A","productName":"Bread","supplierProductCode":"B01"}'),
      (10,4,'S1','D2',8,'{"itemCode":"A","productName":"Bread large","supplierProductCode":"B01"}'),
      (10,5,'S2','D3',1,'{"itemCode":"A","productName":"Other supplier bread"}'),
      (10,6,'S1','D1',2,'{"itemCode":"B"}'),
      (11,2,'S1','D1',1,'{"barcode":"999","productName":"Private"}');
    INSERT INTO mrms_delivery.quality_issues VALUES
      (100,10,3,'supplier_code_conflict','investigating'),(101,10,4,'case_size_variation','confirmed'),
      (102,10,3,'negative_price','new'),(103,11,2,'missing_supplier_code','new');
  `);
},30000);
afterAll(async()=>{await db.close();});

describe("scoped workbook catalogue review",()=>{
  it("preserves barcode and price and treats missing ItemCode as a candidate only",async()=>{
    const result=await deliveryCatalogueReview("office","10","new-products",0);
    expect(result?.rows).toHaveLength(1);
    expect(result?.rows[0]).toMatchObject({row:2,barcode:"001234",cost:"1.25",reason:"Missing ItemCode — check catalogue"});
    expect(result?.canExport).toBe(true);
    expect((await deliveryCatalogueReview("office","10","new-products",2))?.rows).toEqual([]);
  });
  it("returns only relevant stored quality issues and paginates by issue identity",async()=>{
    const result=await deliveryCatalogueReview("office","10","supplier-corrections",0);
    expect(result?.rows.map(r=>r.issue_id)).toEqual(["100","101"]);
    expect(result?.rows[0].status).toBe("investigating");
    expect((await deliveryCatalogueReview("office","10","supplier-corrections",100))?.rows.map(r=>r.issue_id)).toEqual(["101"]);
  });
  it("shows exact item descriptions within the same supplier, never an inferred correction",async()=>{
    const result=await deliveryCatalogueReview("office","10","description-corrections",0);
    expect(result?.rows.map(r=>r.row)).toEqual([3,4,6]);
    expect(result?.rows[0].alternatives).toBe("Bread | Bread large");
    expect(result?.rows[2].reason).toBe("Missing imported description");
  });
  it("denies other store and supplier quality access independently from delivery view",async()=>{
    for(const tab of ["new-products","supplier-corrections","description-corrections"] as const){
      expect(await deliveryCatalogueReview("office","11",tab,0)).toBeNull();
      expect(await deliveryCatalogueReview("invalid","10",tab,0)).toBeNull();
    }
    expect(await deliveryCatalogueReview("shop","10","supplier-corrections",0)).toBeNull();
    expect((await deliveryCatalogueReview("shop","10","new-products",0))?.canExport).toBe(false);
  });
});
