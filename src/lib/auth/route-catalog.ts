// Keep these exact route patterns in sync with the App Router. Unknown routes are denied.
export const scopedModules = new Set(["delivery", "delivery_quality", "purchase", "invoice"]);

const pages: Record<string, string> = {
  "/": "dashboard",
  "/adm-order": "adm_ordering",
  "/adm-order/history": "adm_ordering",
  "/promotion-bulk-data": "promotion_posters",
  "/reports/downloader": "report_downloader",
  "/sales-report": "sales",
  "/scheduled-activity": "scheduling",
  "/operations": "office_operations",
  "/order-sheet": "ordering",
  "/orders": "ordering",
  "/promotion-dashboard": "promotions",
  "/promotion-posters": "promotion_posters",
  "/promotion-register": "promotion_register",
  "/active-promotions": "active_promotions",
  "/promotion-verification": "promotion_verification",
  "/extraction-history": "extraction_history",
  "/promotion-calendar": "promotion_calendar",
  "/daily-sales": "daily_sales",
  "/promo-sales": "promo_sales",
  "/rtc": "rtc_sales",
  "/wastage": "wastage",
  "/daily-wastage": "daily_wastage",
  "/weekly-wastage": "weekly_wastage",
  "/book-stock": "book_stock",
  "/supplier-prices": "supplier_prices",
  "/supplier-codes": "suppliers",
  "/products": "catalogue",
  "/brands": "brands",
  "/product-image-library": "product_images",
  "/departments": "departments",
  "/reports/item-sales-enquiry": "item_sales_enquiry",
  "/downloads": "downloads",
  "/data-quality": "data_quality",
  "/unmatched-products": "data_quality",
  "/automation": "scheduling",
  "/stores": "stores",
  "/deliveries": "delivery",
  "/purchase-history": "purchase",
  "/purchase-history/supplier-report": "purchase",
  "/delivery-quality": "delivery_quality",
  "/invoices": "invoice",
  "/bookkeeping": "invoice",
  "/bookkeeping/payment-book": "invoice",
  "/account/users": "administration",
  "/account/roles": "administration",
  "/account/audit": "administration",
  "/account/security": "administration",
};

const apis: Record<string, { module: string; methods: Record<string, string> }> = {
  "/api/active-promotions/progress": { module: "active_promotions", methods: { GET: "view" } },
  "/api/active-promotions/retry": { module: "active_promotions", methods: { GET: "view", POST: "disabled" } },
  "/api/active-promotions": { module: "active_promotions", methods: { GET: "view" } },
  "/api/adm-order/pdf": { module: "adm_ordering", methods: { GET: "export" } },
  "/api/adm-order": { module: "adm_ordering", methods: { GET: "view", POST: "create", PUT: "edit" } },
  "/api/adm-order/workbook": { module: "adm_ordering", methods: { POST: "import" } },
  "/api/promotion-bulk-data": { module: "promotion_posters", methods: { GET: "view", POST: "import" } },
  "/api/reports/downloader/[id]": { module: "report_downloader", methods: { GET: "view" } },
  "/api/reports/downloader/[id]/zip": { module: "report_downloader", methods: { GET: "export" } },
  "/api/reports/downloader": { module: "report_downloader", methods: { GET: "view", POST: "disabled" } },
  "/api/sales-report/[date]": { module: "sales", methods: { GET: "export" } },
  "/api/sales-report": { module: "sales", methods: { GET: "view" } },
  "/api/sales-report/run": { module: "sales", methods: { GET: "view", POST: "disabled" } },
  "/api/scheduled-activity/till-receive/manual": { module: "scheduling", methods: { GET: "view", POST: "disabled" } },
  "/api/scheduled-activity/till-receive": { module: "scheduling", methods: { GET: "view", POST: "disabled" } },
  "/api/scheduled-activity/till-receive/schedule": { module: "scheduling", methods: { GET: "view", PUT: "disabled" } },
  "/api/administration/audit": { module: "administration", methods: { GET: "export" } },
  "/api/automation/coverage": { module: "scheduling", methods: { GET: "view", POST: "disabled" } },
  "/api/automation/imports": { module: "scheduling", methods: { GET: "view", POST: "disabled" } },
  "/api/automation/stores/[id]": { module: "scheduling", methods: { PUT: "disabled" } },
  "/api/automation/stores": { module: "scheduling", methods: { GET: "view" } },
  "/api/daily-wastage/[date]/[storeId]": { module: "daily_wastage", methods: { GET: "view" } },
  "/api/daily-wastage/[date]/run": { module: "daily_wastage", methods: { GET: "view", POST: "disabled" } },
  "/api/data-operations/book-stock": { module: "office_operations", methods: { POST: "disabled" } },
  "/api/data-operations/diagnostics": { module: "office_operations", methods: { GET: "view" } },
  "/api/data-operations/recover": { module: "office_operations", methods: { POST: "disabled" } },
  "/api/data-operations/retry": { module: "office_operations", methods: { POST: "disabled" } },
  "/api/data-operations/status": { module: "office_operations", methods: { GET: "view" } },
  "/api/data-quality/export": { module: "data_quality", methods: { GET: "export" } },
  "/api/data-quality": { module: "data_quality", methods: { GET: "view" } },
  "/api/delivery-imports/[id]": { module: "delivery", methods: { GET: "export" } },
  "/api/delivery-imports": { module: "delivery", methods: { POST: "create" } },
  "/api/delivery-quality/[id]": { module: "delivery_quality", methods: { POST: "edit" } },
  "/api/departments/[id]": { module: "departments", methods: { PATCH: "edit" } },
  "/api/departments/mappings/apply": { module: "departments", methods: { POST: "create" } },
  "/api/departments/mappings": { module: "departments", methods: { GET: "view", POST: "create", DELETE: "delete" } },
  "/api/departments": { module: "departments", methods: { POST: "create", GET: "view" } },
  "/api/download-queue": { module: "downloads", methods: { GET: "view", POST: "disabled" } },
  "/api/imports/book-stock/parse": { module: "book_stock", methods: { POST: "import" } },
  "/api/imports/book-stock": { module: "book_stock", methods: { GET: "view", DELETE: "import", POST: "import" } },
  "/api/imports/daily-sales/parse": { module: "daily_sales", methods: { POST: "import" } },
  "/api/imports/daily-sales": { module: "daily_sales", methods: { GET: "view", DELETE: "import", POST: "import" } },
  "/api/imports/future-deliveries": { module: "ordering", methods: { GET: "view", PATCH: "import", DELETE: "import", POST: "import" } },
  "/api/imports/not-posted": { module: "ordering", methods: { GET: "view", DELETE: "import", POST: "import" } },
  "/api/imports/parse": { module: "catalogue", methods: { POST: "import" } },
  "/api/imports/promo/parse": { module: "promo_sales", methods: { POST: "import" } },
  "/api/imports/promo": { module: "promo_sales", methods: { GET: "view", DELETE: "import", POST: "import" } },
  "/api/imports/rtc/match-barcodes": { module: "rtc_sales", methods: { POST: "import" } },
  "/api/imports/rtc/parse": { module: "rtc_sales", methods: { POST: "import" } },
  "/api/imports/rtc": { module: "rtc_sales", methods: { GET: "view", DELETE: "import", POST: "import" } },
  "/api/imports/supplier-codes/parse": { module: "suppliers", methods: { POST: "import" } },
  "/api/imports/supplier-codes": { module: "suppliers", methods: { POST: "import" } },
  "/api/imports/supplier-prices": { module: "supplier_prices", methods: { GET: "view", DELETE: "import", POST: "import" } },
  "/api/imports/wastage/parse": { module: "wastage", methods: { POST: "import" } },
  "/api/imports/wastage": { module: "wastage", methods: { GET: "view", DELETE: "import", POST: "import" } },
  "/api/invoices/[id]/original": { module: "invoice", methods: { GET: "export" } },
  "/api/invoices/[id]/order-workbook": { module: "invoice", methods: { POST: "create", GET: "view" } },
  "/api/invoices/[id]/order-evidence": { module: "invoice", methods: { POST: "create" } },
  "/api/invoices/[id]/review": { module: "invoice", methods: { POST: "approve" } },
  "/api/delivery-imports/[id]/invoice-scan/[row]": { module: "invoice", methods: { POST: "create", GET: "export" } },
  "/api/bookkeeping/payment-book": { module: "invoice", methods: { POST: "create" } },
  "/api/invoices": { module: "invoice", methods: { POST: "create" } },
  "/api/operations": { module: "office_operations", methods: { GET: "view" } },
  "/api/order-items/[id]": { module: "ordering", methods: { PATCH: "edit" } },
  "/api/order-sheet/[id]/draft": { module: "ordering", methods: { PUT: "edit" } },
  "/api/order-sheet/book-stock-status": { module: "ordering", methods: { GET: "view" } },
  "/api/order-sheet/generate": { module: "ordering", methods: { POST: "create" } },
  "/api/order-sheet/preflight": { module: "ordering", methods: { POST: "create" } },
  "/api/order-sheet/recovery-status": { module: "ordering", methods: { GET: "view" } },
  "/api/order-sheet/sales-data-status": { module: "ordering", methods: { GET: "view" } },
  "/api/order-sheet/supplier-status": { module: "ordering", methods: { GET: "view" } },
  "/api/orders/[id]/export": { module: "ordering", methods: { POST: "export" } },
  "/api/orders/[id]/export-dairy": { module: "ordering", methods: { POST: "export" } },
  "/api/orders/[id]/export-ho-dairy": { module: "ordering", methods: { POST: "export" } },
  "/api/orders/[id]/periods": { module: "ordering", methods: { PUT: "edit" } },
  "/api/orders/[id]": { module: "ordering", methods: { GET: "view" } },
  "/api/orders/[id]/supplier-orders/[supplierOrderId]/export": { module: "ordering", methods: { POST: "export" } },
  "/api/orders/[id]/supplier-orders": { module: "ordering", methods: { GET: "view", POST: "create" } },
  "/api/orders/[id]/suppliers": { module: "ordering", methods: { PUT: "edit" } },
  "/api/orders/[id]/validation": { module: "ordering", methods: { GET: "view" } },
  "/api/orders": { module: "ordering", methods: { GET: "view", POST: "create" } },
  "/api/products/[id]/barcodes": { module: "catalogue", methods: { GET: "view", POST: "create" } },
  "/api/products/[id]/order-department": { module: "catalogue", methods: { PATCH: "edit" } },
  "/api/products/[id]": { module: "catalogue", methods: { GET: "view", PATCH: "edit" } },
  "/api/products/[id]/supplier-codes": { module: "catalogue", methods: { GET: "view", POST: "create" } },
  "/api/products/catalog": { module: "catalogue", methods: { GET: "view" } },
  "/api/products/import": { module: "catalogue", methods: { POST: "import" } },
  "/api/products": { module: "catalogue", methods: { POST: "create", GET: "view" } },
  "/api/promotion-brands": { module: "brands", methods: { GET: "view", POST: "create" } },
  "/api/promotion-dashboard": { module: "promotions", methods: { GET: "view" } },
  "/api/promotion-extraction": { module: "active_promotions", methods: { GET: "view" } },
  "/api/promotion-images": { module: "product_images", methods: { GET: "view", POST: "create" } },
  "/api/promotion-posters": { module: "promotion_posters", methods: { GET: "view", POST: "create" } },
  "/api/promotion-register/finalise": { module: "promotion_register", methods: { POST: "approve" } },
  "/api/promotion-register": { module: "promotion_register", methods: { GET: "view" } },
  "/api/reports/item-sales-enquiry/[id]": { module: "item_sales_enquiry", methods: { GET: "view", POST: "disabled" } },
  "/api/reports/item-sales-enquiry/archive/[date]": { module: "item_sales_enquiry", methods: { GET: "export" } },
  "/api/reports/item-sales-enquiry/files/[store]/[date]": { module: "item_sales_enquiry", methods: { GET: "export" } },
  "/api/reports/item-sales-enquiry": { module: "item_sales_enquiry", methods: { GET: "view", POST: "disabled" } },
  "/api/store-products": { module: "stores", methods: { POST: "create" } },
  "/api/stores/[id]/book-stock/latest": { module: "stores", methods: { GET: "view" } },
  "/api/stores/[id]": { module: "stores", methods: { PATCH: "edit" } },
  "/api/stores": { module: "stores", methods: { GET: "view", POST: "create" } },
  "/api/suppliers/[id]": { module: "suppliers", methods: { PATCH: "edit" } },
  "/api/suppliers": { module: "suppliers", methods: { GET: "view", POST: "create" } },
  "/api/unmatched-products/approve": { module: "data_quality", methods: { POST: "approve" } },
  "/api/unmatched-products/export": { module: "data_quality", methods: { GET: "export" } },
  "/api/unmatched-products/preview/export": { module: "data_quality", methods: { GET: "export" } },
  "/api/unmatched-products/preview": { module: "data_quality", methods: { POST: "create" } },
  "/api/unmatched-products": { module: "data_quality", methods: { GET: "view", POST: "create" } },
  "/api/weekly-wastage/[week]/redownload": { module: "weekly_wastage", methods: { POST: "disabled" } },
  "/api/weekly-wastage/[week]/zip": { module: "weekly_wastage", methods: { GET: "export" } },
};

const detailPages: Record<string, string> = {
  "/orders/[id]": "ordering",
  "/products/[id]": "catalogue",
  "/deliveries/[id]": "delivery",
  "/deliveries/[id]/invoice-scan/[row]": "invoice",
  "/delivery-quality/[id]": "delivery_quality",
  "/invoices/[id]": "invoice",
  "/invoices/[id]/order-check": "invoice",
};

function compile<Route>(routes: Record<string, Route>) {
  return Object.entries(routes).map(([pattern, rule]) => ({
    pattern: new RegExp("^" + pattern.replace(/\[[a-zA-Z]+\]/g, "[^/]+") + "$"),
    rule,
  }));
}

const pagePatterns = compile(detailPages);
const apiPatterns = compile(apis);

export function pageModule(path: string) {
  return Object.hasOwn(pages, path) ? pages[path] : pagePatterns.find(entry => entry.pattern.test(path))?.rule;
}

export function apiRule(path: string, method: string, search: URLSearchParams) {
  const route = Object.hasOwn(apis, path) ? apis[path] : apiPatterns.find(entry => entry.pattern.test(path))?.rule;
  const verb = method === "HEAD" ? "GET" : method;
  let action = route && Object.hasOwn(route.methods, verb) ? route.methods[verb] : undefined;
  let moduleKey = route?.module;
  if (path === "/api/promotion-extraction") {
    const mode = search.get("view");
    if (mode === "verification") moduleKey = "promotion_verification";
    if (mode === "runs" || mode === "checks") moduleKey = "extraction_history";
  }
  if (action === "view" && search.get("format") === "xlsx") action = "export";
  return moduleKey && action && action !== "disabled" ? { module: moduleKey, action } : null;
}

export function isReviewedApiPath(path: string) {
  return apiPatterns.some(entry => entry.pattern.test(path));
}
