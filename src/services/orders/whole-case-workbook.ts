import "server-only";
import ExcelJS from "exceljs";
import {sql} from "drizzle-orm";
import {db} from "@/db";
import {mrmsAuthEnforced} from "@/lib/auth/access";
import {observedLifecycleFences} from "@/lib/deliveries/nebula-jobs";
import {closedHistoryPredicate} from "@/lib/deliveries/closed-history";
import {deliveryImportsEnabled} from "@/lib/deliveries/imports";
import {orderRepository} from "@/repositories";
import {InputError} from "@/utils/input-error";
import {isIsoDateString} from "@/utils/iso-date";
import {todayIso} from "@/utils/order-sheet-form";
import {buildCasePlan,type ComparedQuote,type PlanInput} from "./whole-case-plan";

export const wholeCaseReviewEnabled=()=>mrmsAuthEnforced()&&deliveryImportsEnabled();

export async function wholeCaseWorkbook(orderId:number){
  const order=await orderRepository.getById(orderId);
  if(!order)throw new InputError("Order not found.");
  const today=todayIso();
  if(!isIsoDateString(order.deliveryDate)||order.deliveryDate<today) throw new InputError("Select a current or future delivery date before estimating whole cases.");
  const fences=await observedLifecycleFences();
  const items=await db.execute<PlanInput>(sql`
    SELECT s.name AS store,s.id AS "storeId",sp.store_product_code AS "itemCode",p.name AS description,
      i.final_order_qty::text AS quantity,b.barcode,b.day AS "barcodeDay",
      (s.is_active AND sp.is_active AND p.is_active) AS active,COALESCE(q.quotes,'[]'::jsonb) AS quotes
    FROM order_items i JOIN store_products sp ON sp.id=i.store_product_id
    JOIN products p ON p.id=sp.product_id JOIN stores s ON s.id=sp.store_id
    LEFT JOIN LATERAL (
      SELECT o.normalised_values->>'barcode' AS barcode,o.business_date::text AS day
      FROM mrms_delivery.observations o JOIN mrms_delivery.imports d ON d.id=o.import_id
      WHERE d.store_id=s.id AND o.normalised_values->>'itemCode'=sp.store_product_code
        AND o.delivered_quantity>0 AND NULLIF(btrim(o.normalised_values->>'barcode'),'') IS NOT NULL
        ${closedHistoryPredicate("d",fences)}
      ORDER BY o.business_date DESC,d.id DESC,o.source_row DESC LIMIT 1
    ) b ON TRUE
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(old.value||jsonb_build_object('currentNet',live.net_price::text,'currentPack',live.case_size,
        'effectiveOn',live.effective_date::text,'validUntil',live.valid_until::text,'active',true,
        'supplierName',vendor.name) ORDER BY vendor.id) AS quotes
      FROM jsonb_array_elements(i.supplier_quotes) old(value)
      JOIN suppliers vendor ON vendor.id::text=old.value->>'supplierId' AND vendor.is_active
      JOIN supplier_products mapping ON mapping.product_id=p.id AND mapping.supplier_id=vendor.id
        AND mapping.supplier_code=old.value->>'supplierProductCode' AND mapping.is_active
      JOIN LATERAL (
        SELECT pr.net_price,pr.case_size,pr.effective_date,pr.valid_until
        FROM supplier_prices pr WHERE pr.supplier_product_id=mapping.id AND pr.supplier_id=vendor.id
          AND pr.supplier_code=mapping.supplier_code AND pr.effective_date<=${today}::date
          AND (pr.valid_until IS NULL OR pr.valid_until>=${today}::date)
        ORDER BY pr.effective_date DESC,pr.imported_at DESC,pr.id DESC LIMIT 1
      ) live ON TRUE
    ) q ON TRUE
    WHERE i.order_id=${orderId} AND i.final_order_qty<>0
    ORDER BY s.name,sp.store_product_code LIMIT 5001
  `);
  if(items.length>5000)throw new InputError("The order exceeds 5,000 review lines. Narrow the draft.");
  if((await orderRepository.getById(orderId))?.revision!==order.revision)throw new InputError("The order changed while checking it. Reload and retry.");
  const plan=buildCasePlan(items.map(x=>({...x,quotes:x.quotes as ComparedQuote[]})),order.deliveryDate);
  if(!plan.ready.length&&!plan.review.length)throw new InputError("Add at least one positive saved quantity first.");
  const book=new ExcelJS.Workbook();
  const sheet=book.addWorksheet("Read first");
  sheet.addRows([["Whole-case comparison · REVIEW ONLY"],["Order",orderId],["Saved revision",order.revision],["Intended delivery",order.deliveryDate],
    ["Checked local price list on",today],["Offers","Saved price and pack must still match the current local list and be valid through delivery."],
    ["Limits","Not a live supplier quote, confirmed availability, delivery fee, minimum order or all-in ranking."],
    ["Review","Check current stock/import coverage, supplier terms and source pack units. Nothing is submitted."],
    ["Identifiers","Barcode shown only on a positive, latest reported-closed delivery for this store and ItemCode; blank means not found. No live source verification."],
    ["No changes","Existing supplier-order quantities, workflow and external systems were not changed."]]);
  sheet.getColumn(1).width=33;sheet.getColumn(2).width=110;
  function append(name:string,header:string[],rows:(string|number|null)[][]){
    const s=book.addWorksheet(name,{views:[{state:"frozen",ySplit:1}]});
    s.addRow(header).font={bold:true};s.addRows(rows);
    s.columns.forEach(c=>{c.width=24;});
    s.autoFilter={from:{row:1,column:1},to:{row:1,column:header.length}};
  }
  append("Store and supplier",["Store","Supplier","Cases","Rounded units","Estimated net GBP"],
    plan.summary.map(r=>[r.store,r.supplier,r.cases,r.units,r.net]));
  append("Comparable case lines",["Store","Supplier","ItemCode","Product","Observed barcode","Barcode source date","Supplier code","Needed units",
    "Case size","Cases","Rounded units","Surplus units","Net per unit GBP","Estimated net GBP","Price effective date","Valid until"],
    plan.ready.map(r=>[r.store,r.supplier,r.itemCode,r.description,r.barcode,r.barcodeDay,r.supplierCode,r.quantity,r.pack,r.cases,r.units,r.surplus,r.unitNet,r.net,r.sourceDay,r.validUntil]));
  append("Needs review",["Store","ItemCode","Product","Saved units","Reason"],
    plan.review.map(r=>[r.store,r.itemCode,r.description,r.quantity,r.reason]));
  return {base64:Buffer.from(await book.xlsx.writeBuffer()).toString("base64"),fileName:`MRMS-order-${orderId}-whole-case-review.xlsx`};
}
