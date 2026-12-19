import "server-only";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { admOrders, admShopAssortments, crmProductCodeAliases, productBarcodes, storeProducts, stores } from "@/db/schema";
import { dailySalesRepository } from "@/repositories/daily-sales";
import { Decimal } from "@/utils/decimal";
import { todayIso } from "@/utils/order-sheet-form";
import {admSalesCalendar,admSalesDayState,admSalesQuantity} from "./calendar";
import type { AdmCatalogItem } from "./types";

export async function getAdmAssortment(storeId: number, catalog: AdmCatalogItem[]) {
  const [saved] = await db.select({ items: admShopAssortments.items })
    .from(admShopAssortments).where(eq(admShopAssortments.storeId, storeId));
  const items = saved?.items;
  return Object.fromEntries(catalog.flatMap(({ name, code }) =>
    !items ? [[name, code]] : Object.hasOwn(items, name) ? [[name, items[name]]] : [],
  ));
}

export async function getAdmOrder(
  storeId: number,
  catalog: AdmCatalogItem[],
  deliveryDate: string,
  workbookOrderDate: string | null,
) {
  const today = todayIso();
  const {dates,comparisonDates}=admSalesCalendar(deliveryDate,today);
  const queryDates = [...dates, ...comparisonDates.filter((date) => date < today)].sort();
  const startDate = queryDates[0];
  const endDate = queryDates[queryDates.length - 1];
  const assortment = await getAdmAssortment(storeId, catalog);
  const codes = Object.values(assortment).filter((code): code is string => Boolean(code));
  const barcodes = catalog.flatMap((item) => item.barcode ? [item.barcode] : []);

  const [currentRows, previousRows, matchedCodes, matchedAliases, matchedBarcodes, daySummaries, submittedShops] = await Promise.all([
    db.select().from(admOrders).where(and(eq(admOrders.storeId, storeId), eq(admOrders.deliveryDate, deliveryDate))),
    db.select().from(admOrders).where(and(eq(admOrders.storeId, storeId), lt(admOrders.deliveryDate, deliveryDate)))
      .orderBy(desc(admOrders.deliveryDate)).limit(2),
    codes.length ? db.select({ code: storeProducts.storeProductCode, id: storeProducts.id }).from(storeProducts)
      .where(and(eq(storeProducts.storeId, storeId), inArray(storeProducts.storeProductCode, codes))) : [],
    codes.length ? db.select({ code: crmProductCodeAliases.identifier, id: storeProducts.id }).from(crmProductCodeAliases)
      .innerJoin(storeProducts, eq(storeProducts.id, crmProductCodeAliases.storeProductId))
      .where(and(eq(crmProductCodeAliases.storeId, storeId), eq(storeProducts.storeId, storeId),
        inArray(crmProductCodeAliases.identifier, codes))) : [],
    barcodes.length ? db.select({ barcode: productBarcodes.barcode, id: storeProducts.id, code: storeProducts.storeProductCode }).from(productBarcodes)
      .innerJoin(storeProducts, eq(storeProducts.id, productBarcodes.storeProductId))
      .where(and(eq(storeProducts.storeId, storeId), eq(productBarcodes.storeId, storeId), inArray(productBarcodes.barcode, barcodes))) : [],
    dailySalesRepository.listDateSummariesForStoresInRange([storeId], startDate, endDate),
    db.select({ name: stores.name }).from(admOrders).innerJoin(stores, eq(stores.id, admOrders.storeId))
      .where(and(eq(admOrders.deliveryDate, deliveryDate), eq(stores.erpType, "msp")))
      .orderBy(stores.name),
  ]);

  const byCode = new Map([...matchedAliases, ...matchedCodes].map((row) => [row.code, row.id]));
  const byBarcode = new Map<string, Map<number, string>>();
  for (const row of matchedBarcodes) {
    if (!byBarcode.has(row.barcode)) byBarcode.set(row.barcode, new Map());
    byBarcode.get(row.barcode)!.set(row.id, row.code);
  }
  const current = currentRows[0];
  const knownNames = new Set(catalog.map(({ name }) => name));
  const savedItemNames = new Set([...Object.keys(current?.quantities ?? {}), ...Object.keys(current?.physicalStock ?? {})]);
  const removedItems = [...savedItemNames].filter((name) => !knownNames.has(name))
    .map((name) => ({ name, code: null, barcode: null, salesUnit: null, previousQty: null }));
  const items = [...catalog, ...removedItems].filter((item) => Object.hasOwn(assortment, item.name)
    || savedItemNames.has(item.name)).map((item) => {
    const code = Object.hasOwn(assortment, item.name) ? assortment[item.name] : item.code;
    const id = code ? byCode.get(code) : undefined;
    if (id !== undefined) return { ...item, code, id };
    const barcodeMatches = item.barcode && code === item.code ? byBarcode.get(item.barcode) : undefined;
    const barcodeMatch = barcodeMatches?.size === 1 ? [...barcodeMatches][0] : undefined;
    return { ...item, code: barcodeMatch?.[1] ?? code, id: barcodeMatch?.[0] };
  });
  const salesRows = await dailySalesRepository.getSalesByProductsInRange(
    items.flatMap(({ id }) => id === undefined ? [] : [id]), startDate, endDate,
  );
  const byItemAndDay = new Map(salesRows.map(({ storeProductId, salesDate, soldQty }) => [
    `${storeProductId}/${salesDate}`, soldQty,
  ]));
  const availableDays = new Set(daySummaries.map(({ salesDate }) => salesDate));
  const [verified,partial]=await Promise.all([
    db.execute<{day:string;imported:string|null}>(sql`SELECT source_start_date::text AS day,to_char(max(imported_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS imported FROM data_import_runs
      WHERE store_id=${storeId} AND source_type='normal_sales' AND status='success'
        AND source_start_date=source_end_date AND source_start_date BETWEEN ${startDate}::date AND ${endDate}::date
        AND (details->>'partial_import') IS DISTINCT FROM 'true' AND (details->>'has_unmatched_products') IS DISTINCT FROM 'true'
        AND COALESCE(rejected_row_count,0)=0
      GROUP BY source_start_date`),
    db.execute<{day:string}>(sql`SELECT report_date::text AS day FROM crm_partial_publications
      WHERE store_id=${storeId} AND source_type='normal_sales' AND report_date BETWEEN ${startDate}::date AND ${endDate}::date`),
  ]);
  const verifiedDays=new Set(verified.map(r=>r.day)),partialDays=new Set(partial.map(r=>r.day));
  const salesCoverage=Object.fromEntries([...new Set([...dates,...comparisonDates])].map(day=>[
    day,admSalesDayState(day,today,availableDays.has(day),verifiedDays.has(day),partialDays.has(day)),
  ]));
  const latestVerifiedImport=verified.flatMap(r=>r.imported&&salesCoverage[r.day]==="verified"?[r.imported]:[]).sort().at(-1)??null;


  const previous = previousRows.map(({ deliveryDate, quantities }) => ({
    date: deliveryDate,
    quantities: quantities as Record<string, number | null>,
  }));
  const workbookHistory = new Map<string, Record<string, number | null>>();
  for (const item of catalog) {
    const quantities = {
      ...(workbookOrderDate ? { [workbookOrderDate]: item.previousQty } : {}),
      ...item.previousOrders,
    };
    for (const [date, quantity] of Object.entries(quantities)) {
      if (date >= deliveryDate) continue;
      const lines = workbookHistory.get(date) ?? Object.create(null) as Record<string, number | null>;
      lines[item.name] = quantity;
      workbookHistory.set(date, lines);
    }
  }
  for (const [date, quantities] of workbookHistory) {
    if (!previous.some((order) => order.date === date)) previous.push({ date, quantities });
  }
  previous.sort((a, b) => b.date.localeCompare(a.date));
  const history = previous.slice(0, 2);
  return {
    dates, comparisonDates, assortment, salesCoverage, latestVerifiedImport, checkedAt:new Date().toISOString(),
    missingComparisonDates: comparisonDates.filter(date=>salesCoverage[date]!=="verified"),
    catalog: catalog.map(({ name, code }) => ({ name, code })),
    submittedShops: submittedShops.map(({ name }) => name),
    previousDates: history.map(({ date }) => date),
    missingSalesDates: dates.filter(date=>salesCoverage[date]==="missing"),
    current: current ? { quantities: current.quantities, physicalStock: current.physicalStock, submittedAt: current.submittedAt.toISOString() } : null,
    items: items.map(({ name, code, id, salesUnit }) => {
      const quantityOn=(date:string)=>admSalesQuantity(byItemAndDay.get(`${id}/${date}`),id!==undefined,salesCoverage[date]);
      const comparisonSales=comparisonDates.map(quantityOn);
      const comparisonTotal=comparisonSales.length&&comparisonSales.every((qty):qty is string=>qty!==null)&&
        comparisonDates.every(date=>salesCoverage[date]==="verified")?Decimal.sum(...comparisonSales).toString():null;
      return {
        name, code, salesUnit, comparisonSales, comparisonTotal,
        sales: dates.map(quantityOn),
        previousQuantities: history.map(({ quantities }) => quantities[name] ?? null),
      };
    }),
  };
}
