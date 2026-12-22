import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import postgres from "postgres";
import { issueSessionToken } from "../../src/lib/auth/credentials";

const sql = postgres("postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable", { max: 1, prepare: false });
const origin = "http://127.0.0.1:3100";
const mapping = JSON.stringify({
  worksheet: "Fixture",
  headerRow: 1,
  columns: {
    deliveryId: "Delivery",
    deliveryDate: "Date",
    store: "Shop",
    supplierId: "Supplier",
    deliveredQuantity: "Quantity",
    barcode: "Barcode",
    itemCode: "ItemCode",
    supplierProductCode: "Vendor code",
    unitCost: "Unit cost",
    caseSize: "Case size",
    status: "Source status",
  },
});

async function fixtureSession(username: string, store: number, role: string) {
  const credential = issueSessionToken();
  const [user] = await sql`
    INSERT INTO mrms_identity.users (username, display_name, password_hash, must_change_password)
    VALUES (${username}, 'Delivery Fixture', repeat('x', 80), false) RETURNING id
  `;
  await sql`INSERT INTO mrms_identity.user_roles (user_id, role_code) VALUES (${user.id}, ${role})`;
  await sql`INSERT INTO mrms_identity.user_stores (user_id, store_id) VALUES (${user.id}, ${store})`;
  await sql`INSERT INTO mrms_identity.sessions (user_id, token_digest, expires_at)
    VALUES (${user.id}, ${credential.digest}, clock_timestamp() + interval '20 minutes')`;
  return credential.token;
}

async function workbook(store: string, delivery = "00012", supplier = "0004", day = "2026-11-30",
  barcode = "0000000123", code = "00073", unitCost = "1.235600", status="Closed") {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Fixture");
  sheet.addRow(["Delivery", "Date", "Shop", "Supplier", "Quantity", "Barcode", "ItemCode", "Vendor code", "Unit cost", "Case size", "Source status"]);
  sheet.addRow([delivery, day, store, supplier, "3.2500", barcode, "000321", code, unitCost, "12", status]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

function multipart(buffer: Buffer, store: number) {
  return {
    store: String(store), mapping,
    workbook: { name: "fixture.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer },
  };
}

test.afterAll(() => sql.end());

test("persists authorised deliveries once and protects other stores and original files", async ({ page, request }) => {
  const importer = await fixtureSession("delivery.office.fixture", 1, "office_manager");
  const otherStore = await fixtureSession("delivery.other.fixture", 2, "office_manager");
  const deliveryOnly = await fixtureSession("delivery.operator.fixture", 1, "delivery_operator");
  const bytes = await workbook("Hounslow");
  await page.context().addCookies([{ name: "mrms-local-session", value: importer, url: origin }]);
  await page.goto("/deliveries");
  const policy=page.getByRole("region",{name:"Delivery status workflow"});
  await expect(policy.getByText("Live status mapping pending")).toBeVisible();
  for (const status of ["Open","Closed","Suspended","Deleted"]) await expect(policy.getByText(status,{exact:true})).toBeVisible();
  await page.screenshot({path:test.info().outputPath("delivery-status-workspace.png"),animations:"disabled"});
  await page.getByLabel("Store", { exact: true }).selectOption("1");
  await page.getByLabel("XLSX workbook").setInputFiles({
    name: "fixture.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: bytes,
  });
  await page.getByLabel("Column mapping").fill(mapping);
  await page.getByRole("button", { name: "Import workbook" }).click();
  await expect(page.getByRole("status")).toHaveText("Workbook imported.");

  const [saved] = await sql`
    SELECT i.id, i.row_count, o.delivery_ref, o.supplier_ref, o.delivered_quantity::text, o.normalised_values
    FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id = i.id
    WHERE i.store_id = 1 AND i.original_name = 'fixture.xlsx'
  `;
  expect(saved).toMatchObject({
    row_count: 1, delivery_ref: "00012", supplier_ref: "0004", delivered_quantity: "3.2500",
    normalised_values: { barcode: "0000000123" },
  });

  await page.getByRole("link", { name: "fixture.xlsx", exact: true }).click();
  const sections=page.getByRole("navigation",{name:"Delivery workspace sections"});
  await expect(sections.getByRole("link")).toHaveCount(13);
  await expect(page.getByText("Reported MSP status: Closed")).toBeVisible();
  await expect(sections.getByRole("link",{name:"Invoice Overview"})).toHaveAttribute("aria-current","page");
  const navigation=page.getByRole("navigation",{name:"Main navigation"});
  await navigation.getByRole("button",{name:"Bookkeeping",exact:true}).click();
  await expect(navigation.getByRole("link",{name:"Invoice closeout",exact:true})).toBeVisible();
  await expect(navigation.getByRole("link",{name:"Supplier claim follow-ups",exact:true})).toBeVisible();
  await expect(navigation.getByRole("link",{name:"Catalogue & HO work queue",exact:true})).toBeVisible();
  await page.screenshot({path:test.info().outputPath("delivery-grouped-tabs.png"),animations:"disabled"});
  await expect(page.getByRole("gridcell", { name: "0000000123" })).toBeVisible();
  const grid=page.getByRole("grid",{name:"Imported receipt rows"});
  const barcode=grid.locator("tbody").getByRole("gridcell",{name:"0000000123"});
  await page.getByRole("button",{name:"Filters",exact:true}).click();
  const filter=page.getByRole("textbox",{name:"Filter Barcode"});
  await filter.fill("unmatched-barcode");
  await expect(grid.getByText("No loaded rows match these filters.")).toBeVisible();
  await filter.fill("0000000123");
  await expect(barcode).toBeVisible();
  await barcode.click();
  await barcode.press("Shift+ArrowLeft");
  await expect(grid.locator('[aria-selected="true"]')).toHaveCount(2);
  const xlsxEvent=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export Excel",exact:true}).click();
  const xlsxDownload=await xlsxEvent;
  const stream=await xlsxDownload.createReadStream();
  const chunks:Buffer[]=[];
  for await(const chunk of stream)chunks.push(Buffer.from(chunk));
  const exported=new ExcelJS.Workbook();
  const buffer=Buffer.concat(chunks);
  await exported.xlsx.load(buffer as unknown as Parameters<typeof exported.xlsx.load>[0]);
  expect(exported.getWorksheet("Review")?.getCell("G2").value).toBe("0000000123");
  expect(exported.getWorksheet("Review")?.getCell("H2").value).toBe(3.25);
  await page.getByRole("button",{name:"Filters",exact:true}).click();
  await page.screenshot({path:test.info().outputPath("delivery-grid.png"),fullPage:true});
  await page.setViewportSize({width:390,height:820});
  await expect(grid).toBeVisible();
  expect(await grid.evaluate(el=>el.parentElement!.scrollWidth>el.parentElement!.clientWidth)).toBe(true);
  await page.screenshot({path:test.info().outputPath("delivery-grid-mobile.png"),fullPage:true});
  await page.setViewportSize({width:1280,height:720});

  const headers = { origin, cookie: `mrms-local-session=${importer}` };
  const duplicate = await request.post("/api/delivery-imports", { headers, multipart: multipart(bytes, 1), maxRedirects: 0 });
  expect(duplicate.headers().location).toContain("result=duplicate");
  const mixed = await request.post("/api/delivery-imports", {
    headers, multipart: multipart(await workbook("Another store"), 1), maxRedirects: 0,
  });
  expect(decodeURIComponent(mixed.headers().location.replaceAll("+", " "))).toContain("does not match the selected store");
  const forbidden = await request.post("/api/delivery-imports", { headers, multipart: multipart(bytes, 2), maxRedirects: 0 });
  expect(forbidden.status()).toBe(403);
  const foreign = await request.post("/api/delivery-imports", { headers: { ...headers, origin: "https://foreign.invalid" } });
  expect(foreign.status()).toBe(403);

  const url = `/api/delivery-imports/${saved.id}`;
  expect((await request.get(url, { headers })).status()).toBe(200);
  expect(await (await request.get(url, { headers })).body()).toEqual(bytes);
  for (const [token,expected] of [[otherStore,404],[deliveryOnly,403]] as const) {
    const hidden = await request.get(url, { headers: { cookie: `mrms-local-session=${token}` } });
    expect(hidden.status()).toBe(expected);
  }

  const deniedDetails = await request.get(`/deliveries/${saved.id}`, { headers: { cookie: `mrms-local-session=${otherStore}` } });
  expect(deniedDetails.status()).toBe(404);
  const otherHistory = await request.get("/deliveries", { headers: { cookie: `mrms-local-session=${otherStore}` } });
  expect(await otherHistory.text()).not.toContain("fixture.xlsx");
  await page.goto("/purchase-history");
  await page.getByLabel("Identifier type").selectOption("barcode");
  await page.getByLabel("Product identifier").fill("0000000123");
  await page.getByRole("button", { name: "Search history" }).click();
  await expect(page.getByRole("gridcell", { name: "1.235600", exact: true })).toBeVisible();
  await expect(page.getByRole("gridcell", { name: "0004", exact: true })).toBeVisible();
  const purchaseQuery = "/purchase-history?kind=supplier&code=00073";
  const otherPurchases = await request.get(purchaseQuery, { headers: { cookie: `mrms-local-session=${otherStore}` } });
  expect(await otherPurchases.text()).toContain("No purchase observations match this identifier");
  const deliveryPurchases = await request.get(purchaseQuery, { headers: { cookie: `mrms-local-session=${deliveryOnly}` } });
  expect(deliveryPurchases.status()).toBe(403);
  const [{ count }] = await sql`SELECT count(*)::int AS count FROM mrms_delivery.imports`;
  expect(count).toBe(1);

  await page.goto("/deliveries");
  await page.getByLabel("Store", { exact: true }).selectOption("1");
  const mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  await page.getByLabel("XLSX workbook").setInputFiles([
    { name: "repeat.xlsx", mimeType, buffer: bytes },
    { name: "second.xlsx", mimeType, buffer: await workbook("Hounslow", "00013", "0005", "2026-12-01") },
    { name: "wrong-store.xlsx", mimeType, buffer: await workbook("Another store", "00014") },
  ]);
  await page.getByLabel("Column mapping").fill(mapping);
  await page.getByRole("button", { name: "Import workbook" }).click();
  await expect(page.getByRole("status")).toHaveText("1 imported · 1 already imported · 1 failed");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("does not match the selected store");
  const [{ total }] = await sql`SELECT count(*)::int AS total FROM mrms_delivery.imports`;
  expect(total).toBe(2);

  await page.goto(purchaseQuery);
  const mappings = page.getByRole("grid", { name: "Observed supplier mappings" });
  await expect(mappings.getByRole("gridcell", { name: "0004", exact: true })).toBeVisible();
  await expect(mappings.getByRole("gridcell", { name: "0005", exact: true })).toBeVisible();
  await expect(mappings.getByRole("row").filter({ hasText: "0005" }).getByRole("gridcell", { name: "2026-12-01" })).toHaveCount(2);
  await expect(mappings.getByRole("gridcell", { name: "000321", exact: true })).toHaveCount(2);
});

test("reports the latest barcode and matching supplier delivery costs", async ({ request }) => {
  const importer = await fixtureSession("supplier.report.office.fixture", 1, "office_manager");
  const otherStore = await fixtureSession("supplier.report.other.fixture", 2, "office_manager");
  const reportPath = "/purchase-history/supplier-report?item=000321";
  const changes = [
    await workbook("Hounslow", "00015", "0004", "2026-12-02", "0000000456", "00081", "1.4000"),
    await workbook("Hounslow", "00016", "0005", "2026-12-03", "0000000456", "00082", "1.3500"),
    await workbook("Hounslow", "00017", "0004", "2026-12-04", "0000000456", "00081", "1.5000"),
    await workbook("Hounslow", "00018", "0006", "2026-12-01", "0000000123", "00083", "1.0000"),
  ];
  for (const change of changes) {
    const result = await request.post("/api/delivery-imports", {
      headers: { origin, cookie: `mrms-local-session=${importer}` },
      multipart: multipart(change, 1),
    });
    expect(result.ok()).toBe(true);
  }

  const report = await request.get(reportPath, { headers: { cookie: `mrms-local-session=${importer}` } });
  expect(report.status()).toBe(200);
  const html = await report.text();
  const table = html.match(/<table[^>]+aria-label="Latest barcode supplier costs"[\s\S]*?<\/table>/)?.[0];
  expect(table).toBeTruthy();
  const dataRows = table!.split("<tr").slice(2);
  expect(dataRows).toHaveLength(2);
  expect(dataRows.every(row => row.includes(">0000000456<"))).toBe(true);
  expect(dataRows.find(row => row.includes(">00081<"))).toContain(">1.5000<");
  expect(dataRows.find(row => row.includes(">00082<"))).toContain(">1.3500<");
  expect(table).not.toContain(">0000000123<");

  const otherReport = await request.get(reportPath, { headers: { cookie: `mrms-local-session=${otherStore}` } });
  expect(await otherReport.text()).toContain("No matching barcode-bearing deliveries were found.");
  const deniedReport = await request.get(reportPath + "&store=1", { headers: { cookie: `mrms-local-session=${otherStore}` } });
  expect(deniedReport.status()).toBe(404);

});

test("flags delivery anomalies and records authorised review decisions once", async ({ page, request }) => {
  const office = await fixtureSession("quality.office.fixture", 1, "office_manager");
  const manager = await fixtureSession("quality.manager.fixture", 1, "store_manager");
  const foreign = await fixtureSession("quality.foreign.fixture", 2, "office_manager");
  const operator = await fixtureSession("quality.operator.fixture", 1, "delivery_operator");
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Fixture");
  sheet.addRow(["Delivery", "Date", "Shop", "Supplier", "Quantity", "Barcode", "ItemCode", "Vendor code", "Unit cost", "Case size", "Source status"]);
  sheet.addRow(["Q0001", "2026-12-01", "0365", "004", "2", "00007", "0001", "", "-2.50", "6"]);
  sheet.addRow(["Q0001", "2026-12-01", "0365", "004", "2", "00007", "0001", "S0001", "2.50", "6"]);
  sheet.addRow(["Q0001", "2026-12-01", "0365", "004", "2", "00007", "0001", "S0001", "2.50", "12"]);
  sheet.addRow(["Q0001", "2026-12-01", "0365", "004", "2", "00008", "0002", "S0001", "2.50", "6"]);

  function headers(token: string) {
    return { origin, cookie: `mrms-local-session=${token}` };
  }

  const upload = await request.post("/api/delivery-imports", {
    headers: headers(office), maxRedirects: 0,
    multipart: multipart(Buffer.from(await book.xlsx.writeBuffer()), 1),
  });
  expect(upload.headers().location).toContain("result=saved");
  const issues = await sql`
    SELECT q.id, q.rule, q.status, q.source_row
    FROM mrms_delivery.quality_issues q JOIN mrms_delivery.observations o
      ON o.import_id = q.import_id AND o.source_row = q.source_row
    WHERE o.delivery_ref = 'Q0001' ORDER BY q.source_row, q.rule
  `;
  expect(issues).toHaveLength(7);
  expect(new Set(issues.map(row => row.rule))).toEqual(new Set([
    "missing_supplier_code", "negative_price", "supplier_code_conflict", "case_size_variation",
  ]));
  expect(issues.every(row => row.status === "new")).toBe(true);
  const issue = issues.find(row => row.rule === "negative_price")!;
  const url = `/delivery-quality/${issue.id}`;
  expect((await request.get(url,{headers:headers(operator)})).status()).toBe(403);
  expect((await request.get(url,{headers:headers(foreign)})).status()).toBe(404);
  const review = (token: string, status: string, revision: number, notes: string) =>
    request.post(`/api${url}`, {
      headers: headers(token), maxRedirects: 0, form: { status, revision: String(revision), notes },
    });
  expect((await review(foreign, "investigating", 0, "Cross-store attempt")).headers().location).toContain("not-saved");

  await page.context().addCookies([{ name: "mrms-local-session", value: manager, url: origin }]);
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Negative reported price" })).toBeVisible();
  await expect(page.getByText(/unit Cost -2.50/)).toBeVisible();
  await page.getByLabel("Review decision").selectOption("investigating");
  await page.getByLabel("Review notes").fill("Compare with invoice.");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByRole("status")).toHaveText("Review saved.");
  await expect(page.getByText("Compare with invoice.")).toBeVisible();

  expect((await review(manager, "confirmed", 1, "Requires approval")).headers().location).toContain("not-saved");
  expect((await review(office, "confirmed", 0, "Stale review")).headers().location).toContain("not-saved");
  expect((await review(office, "confirmed", 1, "Invoice confirms a price error")).headers().location).toContain("result=saved");
  expect((await review(office, "resolved", 2, "Corrected at source by office")).headers().location).toContain("result=saved");
  await page.goto(url);
  await expect(page.getByText("Corrected at source by office")).toBeVisible();

  const saved = await sql`SELECT revision, new_status FROM mrms_delivery.quality_reviews WHERE issue_id = ${issue.id} ORDER BY revision`;
  expect(saved).toEqual([
    { revision: 1, new_status: "investigating" },
    { revision: 2, new_status: "confirmed" },
    { revision: 3, new_status: "resolved" },
  ]);
});

test("attaches a PDF to one delivery, prevents duplicate drafts and denies cross-store access", async ({ request }) => {
  const office = await fixtureSession("scan.office.fixture", 1, "office_manager");
  const foreign = await fixtureSession("scan.foreign.fixture", 2, "office_manager");
  const bytes = await workbook("Hounslow", "scan-delivery", "0004", "2026-12-18");
  const uploaded = await request.post("/api/delivery-imports", {
    headers: { origin, cookie: `mrms-local-session=${office}` }, multipart: multipart(bytes, 1),
  });
  expect(uploaded.ok()).toBe(true);
  const [entry] = await sql`SELECT import_id, source_row FROM mrms_delivery.observations WHERE delivery_ref='scan-delivery'`;
  expect(entry).toBeTruthy();
  const endpoint = `/api/delivery-imports/${entry.import_id}/invoice-scan/${entry.source_row}`;
  const multipartPdf = { invoice: { name: "fixture-scan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Synthetic fixture") } };
  const submit = (token: string) => request.post(endpoint, { maxRedirects: 0,
    headers: { origin, cookie: `mrms-local-session=${token}` }, multipart: multipartPdf });
  const first = await submit(office);
  expect(first.status()).toBe(303);
  const location = first.headers().location;
  expect(location).toContain("?scan=");
  const review = await request.get(location, { headers: { cookie: `mrms-local-session=${office}` } });
  expect(review.status()).toBe(200);
  expect(await review.text()).toContain("Saved · not scanned");
  const original = await request.get(endpoint + "?original=" + new URL(location).searchParams.get("scan"), {
    headers: { cookie: `mrms-local-session=${office}` },
  });
  expect(original.status()).toBe(200);
  expect(original.headers()["content-disposition"]).toContain("attachment");
  expect(await original.body()).toEqual(multipartPdf.invoice.buffer);
  expect((await request.get(endpoint+"?original="+new URL(location).searchParams.get("scan"),{
    headers:{cookie:`mrms-local-session=${foreign}`},
  })).status()).toBe(404);
  const supportPdf={invoice:{...multipartPdf.invoice,name:"fixture-credit-note.pdf",
    buffer:Buffer.from("%PDF-1.4\n% Synthetic supporting evidence")},documentKind:"credit_note"};
  const support=await request.post(endpoint,{maxRedirects:0,headers:{origin,cookie:`mrms-local-session=${office}`},multipart:supportPdf});
  expect(support.status()).toBe(303);
  const supportId=new URL(support.headers().location).searchParams.get("scan");
  const [stored]=await sql`SELECT document_kind,status,extracted FROM mrms_invoice.delivery_scans WHERE id=${supportId}`;
  expect(stored).toEqual({document_kind:"credit_note",status:"unscanned",extracted:null});
  const documents=await request.get(location,{headers:{cookie:`mrms-local-session=${office}`}});
  const documentsHtml=await documents.text();
  expect(documentsHtml).toContain("Delivery documents");
  expect(documentsHtml).toContain("fixture-credit-note.pdf");
  const supportOriginal=await request.get(endpoint+"?original="+supportId,{headers:{cookie:`mrms-local-session=${office}`}});
  expect(await supportOriginal.body()).toEqual(supportPdf.invoice.buffer);

  const repeat = await submit(office);
  expect(repeat.headers().location).toContain("error=duplicate");
  const blocked = await submit(foreign);
  expect(blocked.status()).toBe(403);
  const deniedReview = await request.get(location, { headers: { cookie: `mrms-local-session=${foreign}` } });
  expect(deniedReview.status()).toBe(404);
  const [draft] = await sql`SELECT count(*)::int AS count FROM mrms_invoice.delivery_scans WHERE import_id=${entry.import_id}`;
  expect(draft.count).toBe(2);
  const [posted] = await sql`SELECT count(*)::int AS count FROM mrms_invoice.invoices WHERE invoice_ref='fixture-scan'`;
  expect(posted.count).toBe(0);
  const draftId=new URL(location).searchParams.get("scan");
  // Disabled external processing must not change the saved original or state.
  const retry=await request.post(endpoint,{maxRedirects:0,headers:{origin,cookie:`mrms-local-session=${office}`},multipart:{retryScan:draftId!}});
  expect(retry.headers().location).toContain("error=retry");
  const [unchanged]=await sql`SELECT status,extracted FROM mrms_invoice.delivery_scans WHERE id=${draftId}`;
  expect(unchanged).toEqual({status:"unscanned",extracted:null});

  await sql`UPDATE mrms_delivery.observations SET normalised_values=normalised_values || '{"unitOfMeasure":"each"}'
    WHERE import_id=${entry.import_id} AND source_row=${entry.source_row}`;
  const draftLine={description:"Synthetic matched line",barcode:"0000000123",supplierProductCode:"00073",quantity:"2",unit:"each",
    netUnitCost:"1.235600",vatRate:null,netLineTotal:"2.471200",packSize:"12",sourcePage:"2"};
  const extraction={supplierName:null,supplierId:"0004",invoiceNumber:null,invoiceDate:null,currency:"GBP",
    netTotal:null,vatTotal:null,grossTotal:null,lines:[draftLine,{...draftLine,barcode:"00222"}]};
  await sql`UPDATE mrms_invoice.delivery_scans SET status='review',extracted=${sql.json(extraction)} WHERE id=${draftId}`;
  const draftResponse=await request.get(location, {headers:{cookie:`mrms-local-session=${office}`}});
  const html=await draftResponse.text();
  expect(html).toContain("Exact identifier match");
  expect(html).toContain("Barcode and supplier code do not agree");
  expect(html).not.toContain("Reported quantity differs");
  const verified=await request.get(location+"&basis=confirmed",{headers:{cookie:`mrms-local-session=${office}`}});
  const verifiedHtml=await verified.text();
  expect(verifiedHtml).toContain("Reported quantity differs");
  expect(verifiedHtml).toContain("Reported net difference breakdown");
  expect(verifiedHtml).toContain("Unexplained residual");
  expect(verifiedHtml).toContain("Printed pack size");
  const mixed={...extraction,netTotal:"78.50",vatTotal:"10.13",grossTotal:"88.63",
    lines:[{...draftLine,netLineTotal:"20",vatRate:"0"},{...draftLine,netLineTotal:"50",vatRate:"20"},{...draftLine,netLineTotal:"10.50",vatRate:"5"}]};
  await sql`UPDATE mrms_invoice.delivery_scans SET extracted=${sql.json(mixed)} WHERE id=${draftId}`;
  const tax=await request.get(location+"&tax=confirmed&rounding=rate&charge=3&chargeVat=20&discount=5&discountVat=20",{headers:{cookie:`mrms-local-session=${office}`}});
  const taxHtml=await tax.text();
  expect(taxHtml).toContain("Reported totals agree");
  expect(taxHtml).toContain("VAT rate breakdown");
  const incomplete=await request.get(location+"&tax=confirmed&rounding=rate&charge=3&discount=5&discountVat=20",{headers:{cookie:`mrms-local-session=${office}`}});
  expect(await incomplete.text()).toContain("Unverified header charge amount or VAT rate");


});

test("Hayes and Watford pilot imports never share a document or duplicate a receipt", async ({request})=>{
  const pilot=[{store:4,name:"Hayes"},{store:6,name:"Watford"}];
  const tokens=await Promise.all(pilot.map(p=>fixtureSession("pilot."+p.name.toLowerCase(),p.store,"office_manager")));
  const routes:string[]=[];
  for(const [i,p] of pilot.entries()){
    const headers={origin,cookie:`mrms-local-session=${tokens[i]}`};
    const bytes=await workbook(p.name,"pilot-shared-delivery","0012","2026-12-21");
    const first=await request.post("/api/delivery-imports",{headers,multipart:multipart(bytes,p.store),maxRedirects:0});
    expect(first.status()).toBe(303);
    const duplicate=await request.post("/api/delivery-imports",{headers,multipart:multipart(bytes,p.store),maxRedirects:0});
    expect(duplicate.headers().location).toContain("result=duplicate");
    const [entry]=await sql`SELECT d.id,o.source_row FROM mrms_delivery.imports d
      JOIN mrms_delivery.observations o ON o.import_id=d.id
      WHERE d.store_id=${p.store} AND o.delivery_ref='pilot-shared-delivery'`;
    const route=`/api/delivery-imports/${entry.id}/invoice-scan/${entry.source_row}`;
    const attachment={invoice:{name:"pilot.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4\nshared synthetic invoice")}};
    const scan=await request.post(route,{headers,multipart:attachment,maxRedirects:0});
    expect(scan.headers().location).toContain("?scan=");
    routes.push(route+"?original="+new URL(scan.headers().location).searchParams.get("scan"));
  }
  for(const i of [0,1]){
    expect((await request.get(routes[i],{headers:{cookie:`mrms-local-session=${tokens[i]}`}})).status()).toBe(200);
    expect((await request.get(routes[1-i],{headers:{cookie:`mrms-local-session=${tokens[i]}`}})).status()).toBe(404);
  }
});

test("shows reported open and closed source status without inventing archive eligibility",async({page,request},info)=>{
  const token=await fixtureSession("delivery.lifecycle.fixture",1,"office_manager");
  const book=new ExcelJS.Workbook(), sheet=book.addWorksheet("Fixture");
  sheet.addRow(["Delivery","Date","Shop","Supplier","Quantity","Barcode","ItemCode","Vendor code","Unit cost","Case size","Source status"]);
  sheet.addRow(["LIFECYCLE-OPEN","2026-12-19","Hounslow","0004","1","000100000001","000321","00073","1.25","12","Open"]);
  sheet.addRow(["LIFECYCLE-CLOSED","2026-12-19","Hounslow","0004","2","000100000001","000321","00073","1.25","12","Closed"]);
  const raw=Buffer.from(await book.xlsx.writeBuffer());
  const mapped=JSON.parse(mapping);mapped.columns.status="Source status";
  const response=await request.post("/api/delivery-imports",{headers:{origin,cookie:"mrms-local-session="+token},maxRedirects:0,
    multipart:{...multipart(raw,1),mapping:JSON.stringify(mapped),workbook:{name:"fixture-lifecycle.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:raw}}});
  expect(response.headers().location).toContain("result=saved");
  await page.context().addCookies([{name:"mrms-local-session",value:token,url:origin}]);
  await page.goto("/deliveries");
  const row=page.getByRole("row").filter({has:page.getByRole("link",{name:"fixture-lifecycle.xlsx",exact:true})});
  await expect(row.getByRole("gridcell",{name:"Closed, Open"})).toBeVisible();
  await row.getByRole("link",{name:"fixture-lifecycle.xlsx",exact:true}).click();
  await expect(page.getByText("Reported MSP status: Closed, Open",{exact:true})).toBeVisible();
  const grid=page.getByRole("grid",{name:"Imported receipt rows"});
  await expect(grid.getByRole("gridcell",{name:"Closed",exact:true})).toBeVisible();
  await expect(grid.getByRole("gridcell",{name:"Open",exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("delivery-status-mixed.png"),animations:"disabled"});
});

test("keeps open deliveries as review evidence and uses only the latest fully closed group in purchase history",async({request})=>{
  const token=await fixtureSession("delivery.closed.policy.fixture",1,"office_manager");
  const headers={origin,cookie:"mrms-local-session="+token};
  const supplierCode="SYN-STATUS-ONLY",barcode="00099999991";
  const day="2026-12-20";
  async function upload(status:string,price:string,ref="STATUS-FLOW"){
    const bytes=await workbook("Hounslow",ref,"0009",day,barcode,supplierCode,price,status);
    const response=await request.post("/api/delivery-imports",{headers,multipart:multipart(bytes,1),maxRedirects:0});
    expect(response.status()).toBe(303);
    return {bytes,location:response.headers().location};
  }
  const query="/purchase-history?kind=supplier&code="+supplierCode;
  async function history(){const response=await request.get(query,{headers});expect(response.status()).toBe(200);return response.text();}
  const noEvidence="No purchase observations match this identifier";
  await upload("Open","99.00");
  expect(await history()).toContain(noEvidence);
  const [open]=await sql`SELECT id FROM mrms_delivery.imports WHERE store_id=1 ORDER BY id DESC LIMIT 1`;
  const review=await request.get("/deliveries/"+open.id,{headers});
  expect(review.status()).toBe(200);expect(await review.text()).toContain("Reported MSP status: Open");
  const closed=await upload("Closed","4.25");
  expect(await history()).toContain("4.25");
  const duplicate=await request.post("/api/delivery-imports",{headers,multipart:multipart(closed.bytes,1),maxRedirects:0});
  expect(duplicate.headers().location).toContain("result=duplicate");
  await upload("Close","5.25");
  const revised=await history();
  expect(revised).toContain("5.25");expect(revised).not.toContain("4.25");expect(revised).not.toContain("99.00");
  const report=await request.get("/purchase-history/supplier-report?item=000321&store=1",{headers});
  expect(await report.text()).toContain(barcode);
  await upload("Suspended","88.00");
  expect(await history()).toContain(noEvidence);
  await upload("Deleted","77.00");
  expect(await history()).toContain(noEvidence);
  await upload("","13.00","STATUS-UNKNOWN");
  expect(await history()).toContain(noEvidence);
  const mixed=new ExcelJS.Workbook(), sheet=mixed.addWorksheet("Fixture");
  sheet.addRow(["Delivery","Date","Shop","Supplier","Quantity","Barcode","ItemCode","Vendor code","Unit cost","Case size","Source status"]);
  sheet.addRow(["STATUS-MIXED",day,"Hounslow","0009","1",barcode,"000321",supplierCode,"8","12","Closed"]);
  sheet.addRow(["STATUS-MIXED",day,"Hounslow","0009","1","00099999992","000322","OTHER","7","12","Open"]);
  const mixedBuffer=Buffer.from(await mixed.xlsx.writeBuffer());
  expect((await request.post("/api/delivery-imports",{headers,multipart:multipart(mixedBuffer,1),maxRedirects:0})).headers().location).toContain("result=saved");
  expect(await history()).toContain(noEvidence);
});
