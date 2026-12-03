import type { AdmCatalogItem } from "@/lib/adm/types";
import { bigint, boolean, date, index, integer, jsonb, numeric, pgTable, primaryKey, check, text, timestamp, unique, varchar, uuid, } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";



export const stores = pgTable("stores", {

  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),

  name: varchar("name", { length: 255 }).notNull(),

  code: varchar("code", { length: 50 }).notNull().unique(),

  erpType: varchar("erp_type", { length: 50 }).notNull().default("msp"),

  isActive: boolean("is_active").notNull().default(true),

  createdAt: timestamp("created_at", { withTimezone: true })

    .notNull()

    .defaultNow(),

  updatedAt: timestamp("updated_at", { withTimezone: true })

    .notNull()

    .defaultNow(),

});



export const storeCrmSettings = pgTable("store_crm_settings", {
  storeId: integer("store_id").primaryKey().references(() => stores.id, { onDelete: "cascade" }),
  crmUrl: text("crm_url").notNull(),
  nightlyEnabled: boolean("nightly_enabled").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [check("store_crm_settings_url", sql`${table.crmUrl} ~ '^https?://' AND length(${table.crmUrl}) <= 2048`)]);

export const suppliers = pgTable("suppliers", {

  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),

  name: varchar("name", { length: 255 }).notNull(),

  code: varchar("code", { length: 50 }).notNull().unique(),

  priceTiePriority: integer("price_tie_priority").notNull().default(0),

  isActive: boolean("is_active").notNull().default(true),

  createdAt: timestamp("created_at", { withTimezone: true })

    .notNull()

    .defaultNow(),

  updatedAt: timestamp("updated_at", { withTimezone: true })

    .notNull()

    .defaultNow(),

});

export const departments = pgTable("departments", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  code: varchar("code", { length: 50 }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});


export const departmentMappings = pgTable(
  "department_mappings",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    /** ERP/import department label from `products.department`. */
    importedDepartment: varchar("imported_department", { length: 100 }).notNull().unique(),
    orderDepartmentId: integer("order_department_id")
      .notNull()
      .references(() => departments.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);


export const products = pgTable("products", {

  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),

  name: varchar("name", { length: 500 }).notNull(),

  /** Source/ERP department from import — never overwritten by order-department assignment. */
  department: varchar("department", { length: 100 }).notNull(),

  /** FK to `departments.id` for ordering; column name kept as `order_department_id`. */
  orderDepartment: integer("order_department_id").references(() => departments.id),

  isActive: boolean("is_active").notNull().default(true),

  createdAt: timestamp("created_at", { withTimezone: true })

    .notNull()

    .defaultNow(),

  updatedAt: timestamp("updated_at", { withTimezone: true })

    .notNull()

    .defaultNow(),

});



export const storeProducts = pgTable(

  "store_products",

  {

    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),

    storeId: integer("store_id")

      .notNull()

      .references(() => stores.id),

    productId: integer("product_id")

      .notNull()

      .references(() => products.id),

    storeProductCode: varchar("store_product_code", { length: 100 }).notNull(),

    retailPrice: numeric("retail_price", { precision: 18, scale: 4 }),

    isActive: boolean("is_active").notNull().default(true),

    createdAt: timestamp("created_at", { withTimezone: true })

      .notNull()

      .defaultNow(),

    updatedAt: timestamp("updated_at", { withTimezone: true })

      .notNull()

      .defaultNow(),

  },

  (t) => [
    unique("store_products_store_code_unique").on(t.storeId, t.storeProductCode),
    index("store_products_store_id_idx").on(t.storeId),
  ],

);



export const productBarcodes = pgTable(
  "product_barcodes",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    storeId: integer("store_id")
      .notNull()
      .references(() => stores.id),
    storeProductId: integer("store_product_id")
      .notNull()
      .references(() => storeProducts.id),
    barcode: varchar("barcode", { length: 100 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Same EAN can exist on Mitcham and Gravesend; not twice in one store.
    unique("product_barcodes_store_barcode_unique").on(t.storeId, t.barcode),
    unique("product_barcodes_store_product_barcode_unique").on(
      t.storeProductId,
      t.barcode,
    ),
    index("product_barcodes_store_product_id_idx").on(t.storeProductId),
  ],
);



export const supplierProducts = pgTable(

  "supplier_products",

  {

    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),

    productId: integer("product_id")

      .notNull()

      .references(() => products.id),

    supplierId: integer("supplier_id")

      .notNull()

      .references(() => suppliers.id),

    supplierCode: varchar("supplier_code", { length: 100 }).notNull(),

    isActive: boolean("is_active").notNull().default(true),

    createdAt: timestamp("created_at", { withTimezone: true })

      .notNull()

      .defaultNow(),

    updatedAt: timestamp("updated_at", { withTimezone: true })

      .notNull()

      .defaultNow(),

  },

  (t) => [

    unique("supplier_products_product_supplier_unique").on(

      t.productId,

      t.supplierId,

    ),

  ],

);



export const dailySales = pgTable(

  "daily_sales",

  {

    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),

    storeProductId: integer("store_product_id")

      .notNull()

      .references(() => storeProducts.id),

    salesDate: date("sales_date").notNull(),

    soldQty: numeric("sold_qty", { precision: 18, scale: 4 }).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })

      .notNull()

      .defaultNow(),

    updatedAt: timestamp("updated_at", { withTimezone: true })

      .notNull()

      .defaultNow(),

  },

  (t) => [

    unique("daily_sales_store_product_date_unique").on(

      t.storeProductId,

      t.salesDate,

    ),

  ],

);



export const rtcSales = pgTable(
  "rtc_sales",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    storeProductId: integer("store_product_id")
      .notNull()
      .references(() => storeProducts.id),
    rtcDate: date("rtc_date").notNull(),
    rtcQty: numeric("rtc_qty", { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("rtc_sales_store_product_date_unique").on(
      t.storeProductId,
      t.rtcDate,
    ),
  ],
);

export const promoSales = pgTable(
  "promo_sales",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    storeProductId: integer("store_product_id")
      .notNull()
      .references(() => storeProducts.id),
    promoDate: date("promo_date").notNull(),
    promoQty: numeric("promo_qty", { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("promo_sales_store_product_date_unique").on(
      t.storeProductId,
      t.promoDate,
    ),
  ],
);

/** Per store-product wastage qty by date (same shape as rtc_sales, wastage-named). */
export const wastage = pgTable(
  "wastage",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    storeProductId: integer("store_product_id")
      .notNull()
      .references(() => storeProducts.id),
    wastageDate: date("wastage_date").notNull(),
    wastageQty: numeric("wastage_qty", { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("wastage_store_product_date_unique").on(
      t.storeProductId,
      t.wastageDate,
    ),
  ],
);



/**
 * Supplier prices are product-wise (via supplier_products), not store-wise.
 * Each upload stamps the same importedAt on all rows; reads use the latest.
 */
export const supplierPrices = pgTable("supplier_prices", {

  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),

  supplierId: integer("supplier_id")

    .notNull()

    .references(() => suppliers.id),

  supplierProductId: integer("supplier_product_id").references(

    () => supplierProducts.id,

  ),

  supplierCode: varchar("supplier_code", { length: 100 }).notNull(),

  netPrice: numeric("net_price", { precision: 18, scale: 4 }).notNull(),

  /** MM Package text or SP/WAB Jednostek units — stored as text. */
  caseSize: varchar("case_size", { length: 100 }),

  effectiveDate: date("effective_date").notNull(),
  validUntil: date("valid_until"),

  fileName: varchar("file_name", { length: 500 }),

  importedAt: timestamp("imported_at", { withTimezone: true })

    .notNull()

    .defaultNow(),

  createdAt: timestamp("created_at", { withTimezone: true })

    .notNull()

    .defaultNow(),

});



/**
 * Book stock snapshots. Each upload gets one `imported_at` timestamp.
 * Multiple uploads for the same store/date are kept; ordering uses the latest.
 */
export const bookStock = pgTable(
  "book_stock",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    storeProductId: integer("store_product_id")
      .notNull()
      .references(() => storeProducts.id),
    bookStockDate: date("book_stock_date").notNull(),
    bookStockQty: numeric("book_stock_qty", { precision: 18, scale: 4 }).notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("book_stock_store_product_imported_at_unique").on(
      t.storeProductId,
      t.importedAt,
    ),
    index("book_stock_date_imported_at_idx").on(t.bookStockDate, t.importedAt),
  ],
);

/**
 * Not-posted extras staged for the next generate.
 * Upload them at order-creation time; generate consumes the files and then
 * deletes them so the next order cannot reuse saved not-posted data.
 * A new book-stock upload also clears any leftover staging files.
 */
export const notPostedDeliveries = pgTable(
  "not_posted_deliveries",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    storeProductId: integer("store_product_id")
      .notNull()
      .references(() => storeProducts.id),
    quantity: numeric("quantity", { precision: 18, scale: 4 }).notNull(),
    fileName: varchar("file_name", { length: 500 }).notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("not_posted_deliveries_store_product_idx").on(t.storeProductId),
    index("not_posted_deliveries_imported_at_idx").on(t.importedAt),
  ],
);

/**
 * Future extras uploaded for generate (OCS, order, or invoice).
 * Not tied to a book-stock timestamp: every saved file for the store is
 * summed onto current stock. Upload again on the next generate if still due in.
 * Order/invoice rows match supplier Index / INDEKS via supplier_id.
 */
export const futureDeliveries = pgTable(
  "future_deliveries",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    storeProductId: integer("store_product_id")
      .notNull()
      .references(() => storeProducts.id),
    quantity: numeric("quantity", { precision: 18, scale: 4 }).notNull(),
    source: varchar("source", { length: 20 }).notNull().default("ocs"),
    expectedDeliveryDate: date("expected_delivery_date"),
    supplierId: integer("supplier_id").references(() => suppliers.id),
    fileName: varchar("file_name", { length: 500 }).notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("future_deliveries_store_product_idx").on(t.storeProductId),
    index("future_deliveries_imported_at_idx").on(t.importedAt),
    index("future_deliveries_source_idx").on(t.source),
    index("future_deliveries_supplier_idx").on(t.supplierId),
  ],
);



export const orders = pgTable("orders", {
  revision: integer("revision").notNull().default(0),
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  storeIds: jsonb("store_ids").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
  supplierIds: jsonb("supplier_ids").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
  departmentIds: jsonb("department_ids").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
  orderDate: date("order_date").notNull(),
  deliveryDate: date("delivery_date").notNull(),
  bookStockDate: date("book_stock_date").notNull(),
  includeBookStock: boolean("include_book_stock").notNull().default(true),
  includeFutureDeliveries: boolean("include_future_deliveries").notNull().default(false),
  includeWastage: boolean("include_wastage").notNull().default(false),
  includeRtc: boolean("include_rtc").notNull().default(false),
  includeDayByDaySales: boolean("include_day_by_day_sales").notNull().default(false),
  dayBySalesStartDate: date("day_by_sales_start_date"),
  dayBySalesEndDate: date("day_by_sales_end_date"),
  soldQtyMethod: varchar("sold_qty_method", { length: 20 }).notNull().default("max"),
  comparisonPeriods: jsonb("comparison_periods")
    .$type<Array<{ startDate: string; endDate: string }>>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  shortfallPeriods: jsonb("shortfall_period")
    .$type<Array<{ startDate: string; endDate: string }>>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  comment: text("comment"),
  status: varchar("status", { length: 50 }).notNull().default("draft"),
  calculatedAt: timestamp("calculated_at", {withTimezone:true}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});



export const orderItems = pgTable(

  "order_items",

  {

    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),

    orderId: integer("order_id")

      .notNull()

      .references(() => orders.id, { onDelete: "cascade" }),

    storeProductId: integer("store_product_id")
      .notNull()
      .references(() => storeProducts.id),
    periodSales: jsonb("period_sales")
      .$type<Array<{ periodKey: string; soldQty: string }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    supplierQuotes: jsonb("supplier_quotes")
      .$type<
        Array<{
          supplierId: number;
          supplierKey: string;
          supplierName: string;
          supplierProductCode: string | null;
          netPrice: string | null;
          caseSize: string | null;
          isCheapest: boolean;
          priceValidationStatus: string;
          failureReason: string | null;
        }>
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),
    highestSoldQty: numeric("highest_sold_qty", { precision: 18, scale: 4 })

      .notNull()

      .default("0"),

    bookStockQty: numeric("book_stock_qty", { precision: 18, scale: 4 })

      .notNull()

      .default("0"),

    receivedNotPostedQty: numeric("received_not_posted_qty", {

      precision: 18,

      scale: 4,

    })

      .notNull()

      .default("0"),

    futureDeliveryTotalQty: numeric("future_delivery_total_qty", {

      precision: 18,

      scale: 4,

    })

      .notNull()

      .default("0"),

    forecastSalesQty: numeric("forecast_sales_qty", { precision: 18, scale: 4 })

      .notNull()

      .default("0"),

    shortageQty: numeric("shortage_qty", { precision: 18, scale: 4 })

      .notNull()

      .default("0"),

    projectedFinalStockQty: numeric("projected_final_stock_qty", {

      precision: 18,

      scale: 4,

    })

      .notNull()

      .default("0"),

    suggestedOrderQty: numeric("suggested_order_qty", { precision: 18, scale: 4 })

      .notNull()

      .default("0"),

    quantityOverridden: boolean("quantity_overridden").notNull().default(false),
    finalOrderQty: numeric("final_order_qty", { precision: 18, scale: 4 })

      .notNull()

      .default("0"),

    priceStatus: varchar("price_status", { length: 50 })

      .notNull()

      .default("pending"),

    cheapestSupplierId: integer("cheapest_supplier_id").references(

      () => suppliers.id,

    ),

    cheapestNetPrice: numeric("cheapest_net_price", { precision: 18, scale: 4 }),

    estimatedLineCost: numeric("estimated_line_cost", {

      precision: 18,

      scale: 4,

    }),

    calculationBreakdown: jsonb("calculation_breakdown"),

    warning: text("warning"),

  },

  (t) => [

    unique("order_items_order_store_product_unique").on(

      t.orderId,

      t.storeProductId,

    ),

  ],

);



export const orderItemSupplierPrices = pgTable(

  "order_item_supplier_prices",

  {

    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),

    orderItemId: integer("order_item_id")

      .notNull()

      .references(() => orderItems.id, { onDelete: "cascade" }),

    supplierId: integer("supplier_id")

      .notNull()

      .references(() => suppliers.id),

    supplierCode: varchar("supplier_code", { length: 100 }),

    netPrice: numeric("net_price", { precision: 18, scale: 4 }),

    caseSize: varchar("case_size", { length: 100 }),

    priceValidationStatus: varchar("price_validation_status", {

      length: 50,

    }).notNull(),

    isCheapest: boolean("is_cheapest").notNull().default(false),

    failureReason: text("failure_reason"),

  },

  (t) => [

    unique("order_item_supplier_prices_item_supplier_unique").on(

      t.orderItemId,

      t.supplierId,

    ),

  ],

);



export const storesRelations = relations(stores, ({ many }) => ({

  storeProducts: many(storeProducts),

}));



export const productsRelations = relations(products, ({ many }) => ({

  storeProducts: many(storeProducts),

  supplierProducts: many(supplierProducts),

}));



export const storeProductsRelations = relations(storeProducts, ({ one, many }) => ({

  store: one(stores, {

    fields: [storeProducts.storeId],

    references: [stores.id],

  }),

  product: one(products, {

    fields: [storeProducts.productId],

    references: [products.id],

  }),

  barcodes: many(productBarcodes),

  dailySales: many(dailySales),

  rtcSales: many(rtcSales),

  promoSales: many(promoSales),

  wastage: many(wastage),

}));

export const productBarcodesRelations = relations(productBarcodes, ({ one }) => ({
  store: one(stores, {
    fields: [productBarcodes.storeId],
    references: [stores.id],
  }),
  storeProduct: one(storeProducts, {
    fields: [productBarcodes.storeProductId],
    references: [storeProducts.id],
  }),
}));



export const departmentsRelations = relations(departments, ({ many }) => ({
  mappings: many(departmentMappings),
}));

export const departmentMappingsRelations = relations(
  departmentMappings,
  ({ one }) => ({
    orderDepartment: one(departments, {
      fields: [departmentMappings.orderDepartmentId],
      references: [departments.id],
    }),
  }),
);



export const ordersRelations = relations(orders, ({ many }) => ({
  items: many(orderItems),
}));



export const orderItemsRelations = relations(orderItems, ({ one, many }) => ({

  order: one(orders, {

    fields: [orderItems.orderId],

    references: [orders.id],

  }),

  storeProduct: one(storeProducts, {

    fields: [orderItems.storeProductId],

    references: [storeProducts.id],

  }),

  supplierPrices: many(orderItemSupplierPrices),

}));


/** Office import audit records. Apply the staged SQL migration before use. */
export const dataImportRuns = pgTable("data_import_runs", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
  storeId: integer("store_id").references(() => stores.id, { onDelete: "set null" }),
  sourceType: varchar("source_type", { length: 32 }).notNull(),
  triggerType: varchar("trigger_type", { length: 16 }).notNull(),
  status: varchar("status", { length: 16 }).notNull().default("queued"),
  sourceFileName: text("source_file_name"),
  sourceFilePath: text("source_file_path"),
  sourceStartDate: date("source_start_date"),
  sourceEndDate: date("source_end_date"),
  downloadedAt: timestamp("downloaded_at", { withTimezone: true }),
  importedAt: timestamp("imported_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  downloadedRowCount: integer("downloaded_row_count"),
  importedRowCount: integer("imported_row_count"),
  rejectedRowCount: integer("rejected_row_count"),
  errorMessage: text("error_message"),
  details: jsonb("details").notNull().default(sql`'{}'::jsonb`),
}, (table) => [
  index("data_import_runs_store_source_started_idx").on(table.storeId, table.sourceType, table.startedAt),
  index("data_import_runs_status_started_idx").on(table.status, table.startedAt),
]);

export const bookStockImportStage = pgTable("book_stock_import_stage", {
  storeId: integer("store_id").notNull().references(() => stores.id, {onDelete:"cascade"}),
  importedAt: timestamp("imported_at", {withTimezone:true}).notNull(),
  storeProductId: integer("store_product_id").notNull().references(() => storeProducts.id, {onDelete:"cascade"}),
  bookStockDate: date("book_stock_date").notNull(),
  quantity: numeric("quantity", {precision:18,scale:4}).notNull(),
  expectedRows: integer("expected_rows").notNull(),
  createdAt: timestamp("created_at", {withTimezone:true}).notNull().defaultNow(),
}, table => [primaryKey({columns:[table.storeId,table.importedAt,table.storeProductId]}),
  check("book_stock_stage_expected_positive",sql`${table.expectedRows}>0`),
  index("book_stock_stage_created_idx").on(table.createdAt)]);

export type SupplierOrderLine = {
  storeProductId: number; itemCode: string; productName: string; supplierCode: string;
  quantity: string; unitPrice: string; lineCost: string; caseSize: string | null;
};
export const supplierOrders = pgTable("supplier_orders", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  orderId: integer("order_id").notNull().references(() => orders.id, {onDelete:"cascade"}),
  storeId: integer("store_id").notNull().references(() => stores.id),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  deliveryDate: date("delivery_date").notNull(),
  totalNetCost: numeric("total_net_cost", {precision:18,scale:4}).notNull(),
  lines: jsonb("lines").$type<SupplierOrderLine[]>().notNull(),
  sourceRevision: integer("source_revision").notNull(),
  sourceUpdatedAt: timestamp("source_updated_at", {withTimezone:true}).notNull(),
  generatedAt: timestamp("generated_at", {withTimezone:true}).notNull().defaultNow(),
  exportedAt: timestamp("exported_at", {withTimezone:true}),
}, table => [unique("supplier_orders_order_store_supplier_unique").on(table.orderId,table.storeId,table.supplierId),
  index("supplier_orders_order_idx").on(table.orderId)]);

export const importQualityObservations=pgTable('import_quality_observations',{
 id:integer('id').primaryKey().generatedByDefaultAsIdentity(),
 storeId:integer('store_id').notNull().references(()=>stores.id,{onDelete:'cascade'}),
 sourceType:text('source_type').notNull(),problemType:text('problem_type').notNull(),reference:text('reference').notNull(),
 firstSeenAt:timestamp('first_seen_at',{withTimezone:true}).notNull().defaultNow(),
 lastSeenAt:timestamp('last_seen_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[unique('import_quality_observations_identity_unique').on(t.storeId,t.sourceType,t.problemType,t.reference),check('import_quality_observations_problem_type_check',sql`${t.problemType} IN ('unknown_product_code','unmatched_barcode')`)]);


/** Apply 2026-10-20-unmatched-products.sql before starting this app/worker version. */
export const crmProductIdentifiers = pgTable('crm_product_identifiers', {
 id:bigint('id',{mode:'number'}).primaryKey().generatedByDefaultAsIdentity(),
 storeId:integer('store_id').notNull().references(()=>stores.id),
 kind:text('kind').notNull(),identifier:text('identifier').notNull(),productName:text('product_name'),
 storeProductId:integer('store_product_id').references(()=>storeProducts.id),
 firstSeenAt:timestamp('first_seen_at',{withTimezone:true}).notNull().defaultNow(),
 lastCheckedAt:timestamp('last_checked_at',{withTimezone:true}).notNull().defaultNow(),
 resolvedAt:timestamp('resolved_at',{withTimezone:true}),
},t=>[unique('crm_product_identifiers_store_id_kind_identifier_key').on(t.storeId,t.kind,t.identifier),
 index('crm_product_identifiers_pending_idx').on(t.storeId,t.storeProductId,t.id),
 check('crm_product_identifiers_kind_check',sql`${t.kind} IN ('Barcode','Product code')`),
 check('crm_product_identifiers_check',sql`(${t.storeProductId} IS NULL) = (${t.resolvedAt} IS NULL)`)]);
export const crmIdentifierOccurrences=pgTable('crm_identifier_occurrences',{
 identifierId:bigint('identifier_id',{mode:'number'}).notNull().references(()=>crmProductIdentifiers.id),
 runId:bigint('run_id',{mode:'number'}).notNull().references(()=>dataImportRuns.id),
 transactionCount:integer('transaction_count'),
},t=>[primaryKey({columns:[t.identifierId,t.runId]})]);
export const crmProductCodeAliases=pgTable('crm_product_code_aliases',{
 storeId:integer('store_id').notNull().references(()=>stores.id),identifier:varchar('identifier',{length:100}).notNull(),
 storeProductId:integer('store_product_id').notNull().references(()=>storeProducts.id),
},t=>[primaryKey({columns:[t.storeId,t.identifier]})]);
export const crmReconciliationBatches=pgTable('crm_reconciliation_batches',{
 id:uuid('id').primaryKey(),rows:jsonb('rows').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
 approvedAt:timestamp('approved_at',{withTimezone:true}),approvedBy:text('approved_by'),result:jsonb('result'),
});
export const crmReconciliationAudit=pgTable('crm_reconciliation_audit',{
 id:bigint('id',{mode:'number'}).primaryKey().generatedByDefaultAsIdentity(),
 identifierId:bigint('identifier_id',{mode:'number'}).notNull().references(()=>crmProductIdentifiers.id),
 batchId:uuid('batch_id').references(()=>crmReconciliationBatches.id),storeProductId:integer('store_product_id').references(()=>storeProducts.id),
 action:text('action').notNull(),operatorName:text('operator_name').notNull(),notes:text('notes'),supplierCode:text('supplier_code'),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[index('crm_audit_identifier_idx').on(t.identifierId,t.id)]);
export const crmReportStage=pgTable('crm_report_stage',{
 runId:bigint('run_id',{mode:'number'}).notNull().references(()=>dataImportRuns.id),identifier:varchar('identifier',{length:100}).notNull(),
 reportDate:date('report_date').notNull(),quantity:numeric('quantity',{precision:18,scale:4}).notNull(),mappingType:text('mapping_type').notNull(),
},t=>[primaryKey({columns:[t.runId,t.identifier,t.reportDate]}),check('crm_report_stage_mapping_type_check',sql`${t.mappingType} IN ('barcode','store_product_code')`)]);


/** Store-day ownership for known partial subtotals; full successful imports clear it. */
export const crmPartialPublications=pgTable('crm_partial_publications',{
 storeId:integer('store_id').notNull().references(()=>stores.id),sourceType:varchar('source_type',{length:32}).notNull(),
 reportDate:date('report_date').notNull(),runId:bigint('run_id',{mode:'number'}).notNull().references(()=>dataImportRuns.id),
 dataSha256:text('data_sha256').notNull(),publishedRowCount:integer('published_row_count').notNull(),
 updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[primaryKey({columns:[t.storeId,t.sourceType,t.reportDate]}),index('crm_partial_publications_run_idx').on(t.runId),
 check('crm_partial_publications_source_type_check',sql`${t.sourceType} IN ('normal_sales','rtc','wastage')`),
 check('crm_partial_publications_published_row_count_check',sql`${t.publishedRowCount}>0`)]);


// Preserved production ADM definitions
export const admShopAssortments = pgTable("adm_shop_assortments", {
  storeId: integer("store_id").primaryKey().references(() => stores.id),
  items: jsonb("items").$type<Record<string, string | null>>().notNull(),
});

export const admOrders = pgTable("adm_orders", {
  storeId: integer("store_id").notNull().references(() => stores.id),
  deliveryDate: date("delivery_date").notNull(),
  quantities: jsonb("quantities").$type<Record<string, number>>().notNull(),
  physicalStock: jsonb("physical_stock").$type<Record<string, number>>().notNull().default({}),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [primaryKey({ columns: [table.storeId, table.deliveryDate] })]);

export const admShopCatalogs = pgTable("adm_shop_catalogs", {
  storeId: integer("store_id").primaryKey().references(() => stores.id),
  items: jsonb("items").$type<AdmCatalogItem[]>().notNull(),
  previousDate: date("previous_date"),
});
