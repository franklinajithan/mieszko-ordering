import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import postgres from "postgres";
import { issueSessionToken } from "../../src/lib/auth/credentials";

const sql = postgres("postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable", { max: 1, prepare: false });
const origin = "http://127.0.0.1:3100";
const mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async function account(username: string, role: string, store: number) {
  const credential = issueSessionToken();
  const [person] = await sql`INSERT INTO mrms_identity.users (username, display_name, password_hash, must_change_password)
    VALUES (${username}, 'Invoice Fixture', repeat('x', 80), false) RETURNING id`;
  await sql`INSERT INTO mrms_identity.user_roles (user_id, role_code) VALUES (${person.id}, ${role})`;
  await sql`INSERT INTO mrms_identity.user_stores (user_id, store_id) VALUES (${person.id}, ${store})`;
  await sql`INSERT INTO mrms_identity.sessions (user_id, token_digest, expires_at)
    VALUES (${person.id}, ${credential.digest}, clock_timestamp() + interval '1 hour')`;
  return { id: person.id, token: credential.token };
}

async function invoiceWorkbook(quantity: string, store = "Hounslow") {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Invoice");
  sheet.addRow(["Store", "Supplier ID", "Invoice number", "Invoice date", "ItemCode", "Quantity", "Net unit cost"]);
  sheet.addRow([store, "004", "INV-001", "2026-12-01", "000123", quantity, "1.231"]);
  sheet.addRow([store, "004", "INV-001", "2026-12-01", "000124", "2", "0"]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

function headers(token: string) {
  return { origin, cookie: `mrms-local-session=${token}` };
}

test.afterAll(() => sql.end());

test("registers invoices once, compares one matching delivery workbook and restricts scoped access", async ({ page, request }) => {
  const finance = await account("invoice.finance.fixture", "finance", 1);
  const other = await account("invoice.other.fixture", "finance", 2);
  const viewer = await account("invoice.viewer.fixture", "store_manager", 1);
  const deliveryOffice=await account("invoice.deliverytabs.fixture","office_manager",1);
  const bytes = await invoiceWorkbook("5.25");
  const [delivery] = await sql`
    INSERT INTO mrms_delivery.imports (store_id, imported_by, original_name, sha256, original_file, mapping, row_count)
    VALUES (1, ${finance.id}, 'invoice-evidence.xlsx', repeat('a',64), decode('504b','hex'), '{}', 4) RETURNING id
  `;
  const [otherStoreEvidence] = await sql`
    INSERT INTO mrms_delivery.imports (store_id, imported_by, original_name, sha256, original_file, mapping, row_count)
    VALUES (2, ${other.id}, 'foreign-invoice-source.xlsx', repeat('a',64), decode('504b','hex'), '{}', 1) RETURNING id
  `;
  await sql`
    INSERT INTO mrms_delivery.observations (import_id, source_row, delivery_ref, business_date, supplier_ref,
      delivered_quantity, normalised_values, raw_values)
    VALUES
      (${delivery.id}, 2, 'D01', '2026-12-01', '004', 5.1, '{"invoiceNumber":"INV-001","itemCode":"000123","unitCost":"1.241"}', '{}'),
      (${delivery.id}, 3, 'D01', '2026-12-01', '004', 3, '{"invoiceNumber":"INV-001","itemCode":"000125"}', '{}'),
      (${delivery.id}, 4, 'D01', '2026-12-01', '004', 1, '{"invoiceNumber":"INV-001"}', '{}'),
      (${delivery.id}, 5, 'D02', '2026-12-01', '004', 100, '{"invoiceNumber":"INV-OTHER","itemCode":"000123"}', '{}'),
      (${otherStoreEvidence.id}, 2, 'D04', '2026-12-01', '004', 99, '{"invoiceNumber":"INV-001","itemCode":"000123"}', '{}')
  `;

  await page.context().addCookies([{ name: "mrms-local-session", value: finance.token, url: origin }]);
  await page.goto("/invoices");
  await page.getByText("Import invoice workbook", { exact: true }).click();
  await page.getByLabel("Store", { exact: true }).selectOption("1");
  await page.getByLabel("Invoice workbook", { exact: true }).setInputFiles({ name: "invoice.xlsx", mimeType, buffer: bytes });
  await page.getByRole("button", { name: "Import invoice", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Invoice imported.");
  const url = new URL(page.url()).pathname;
  const invoiceId = url.split("/").at(-1)!;
  const original = await request.get(`/api/invoices/${invoiceId}/original`, { headers: headers(finance.token) });
  expect(await original.body()).toEqual(bytes);
  expect((await request.get(`/api/invoices/${invoiceId}/original`, { headers: headers(viewer.token) })).status()).toBe(403);
  expect((await request.get(url, { headers: headers(other.token) })).status()).toBe(404);

  const evidence = page.getByLabel("Matching delivery workbook");
  await expect(evidence.locator("option")).toHaveCount(2);
  await evidence.selectOption(delivery.id);
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByText("1 delivery rows lack an ItemCode", { exact: false })).toBeVisible();
  const matched = page.getByRole("row").filter({ hasText: "000123" });
  await expect(matched).toContainText("5.1");
  await expect(matched).toContainText("Quantity differs");
  await expect(matched).toContainText("Reported price differs");
  await expect(page.getByRole("row").filter({ hasText: "000124" })).toContainText("Invoice only");
  await expect(page.getByRole("row").filter({ hasText: "000125" })).toContainText("Delivery only");
  await page.context().addCookies([{name:"mrms-local-session",value:deliveryOffice.token,url:origin}]);
  for(const [tab,label,expected,excluded] of [
    ["missing","Reported missing products",["000123","000124"],["000125"]],
    ["prices","Reported price changes",["000123"],["000124","000125"]],
  ] as const){
    await page.goto(`/deliveries/${delivery.id}?tab=${tab}&invoice=${invoiceId}&basis=confirmed`);
    const grid=page.getByRole("grid",{name:label});
    for(const code of expected)await expect(grid.getByRole("gridcell",{name:code,exact:true})).toBeVisible();
    for(const code of excluded)await expect(grid.getByRole("gridcell",{name:code,exact:true})).toHaveCount(0);
    const report=await request.get(`/api/invoices/${invoiceId}/report?format=xlsx&scope=${tab}&delivery=${delivery.id}`,{headers:headers(finance.token)});
    expect(report.status()).toBe(200);
    const book=new ExcelJS.Workbook();await book.xlsx.load(await report.body() as unknown as Parameters<typeof book.xlsx.load>[0]);
    const items:string[]=[];book.getWorksheet("Comparison")!.eachRow((row,n)=>{if(n>1)items.push(String(row.getCell(1).value));});
    expect(items).toEqual([...expected]);
    const pdf=await request.get(`/api/invoices/${invoiceId}/report?format=pdf&scope=${tab}&delivery=${delivery.id}`,{headers:headers(finance.token)});
    expect(pdf.status()).toBe(200);expect((await pdf.body()).subarray(0,4).toString()).toBe("%PDF");
  }
  await page.context().addCookies([{name:"mrms-local-session",value:finance.token,url:origin}]);
  await page.goto(`${url}?delivery=${otherStoreEvidence.id}`);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("The selected workbook is unavailable for this invoice.");
  await expect(page.getByText("99", { exact: true })).toHaveCount(0);

  async function upload(token: string, buffer: Buffer, store: string) {
    return request.post("/api/invoices", {
      headers: headers(token), maxRedirects: 0,
      multipart: { store, workbook: { name: "invoice.xlsx", mimeType, buffer } },
    });
  }
  expect((await upload(other.token, bytes, "1")).status()).toBe(403);
  expect((await upload(viewer.token, bytes, "1")).status()).toBe(403);
  const duplicate = await upload(finance.token, await invoiceWorkbook("6"), "1");
  expect(decodeURIComponent(duplicate.headers().location.replaceAll("+", " "))).toContain("already been imported");
  const wrongStore = await upload(finance.token, await invoiceWorkbook("5", "Perivale"), "1");
  expect(decodeURIComponent(wrongStore.headers().location.replaceAll("+", " "))).toContain("must match the selected store");
  const [saved] = await sql`
    SELECT invoiced_units::text AS qty FROM mrms_invoice.lines WHERE invoice_id = ${invoiceId} AND item_code = '000123'
  `;
  expect(saved.qty).toBe("5.250000");

  const [completeEvidence] = await sql`
    INSERT INTO mrms_delivery.imports (store_id, imported_by, original_name, sha256, original_file, mapping, row_count)
    VALUES (1, ${finance.id}, 'complete-invoice-evidence.xlsx', repeat('b',64), decode('504b','hex'), '{}', 2) RETURNING id
  `;
  await sql`
    INSERT INTO mrms_delivery.observations (import_id, source_row, delivery_ref, business_date, supplier_ref,
      delivered_quantity, normalised_values, raw_values) VALUES
      (${completeEvidence.id}, 2, 'D02', '2026-12-01', '004', 5.25, '{"invoiceNumber":"INV-001","itemCode":"000123","unitCost":"1.231"}', '{}'),
      (${completeEvidence.id}, 3, 'D02', '2026-12-01', '004', 2, '{"invoiceNumber":"INV-001","itemCode":"000124","unitCost":"0"}', '{}')
  `;
  async function review(actor: string, outcome: string, delivery: string, version: string, basis = "on") {
    const response = await request.post(`/api/invoices/${invoiceId}/review`, {
      headers: headers(actor), maxRedirects: 0,
      form: { outcome, delivery, version, basis, notes: "Verified against original records." },
    });
    return response.headers().location;
  }
  expect(await review(finance.token, "reconciled", delivery.id, "0")).toContain("review=rejected");
  expect(await review(finance.token, "reconciled", otherStoreEvidence.id, "0")).toContain("review=rejected");
  expect((await request.post(`/api/invoices/${invoiceId}/review`,{headers:headers(viewer.token),maxRedirects:0,
    form:{outcome:"reconciled",delivery:String(completeEvidence.id),version:"0",basis:"on",notes:"Forbidden approval"}})).status()).toBe(403);
  expect(await review(finance.token, "reconciled", completeEvidence.id, "0", "")).toContain("review=rejected");
  expect(await review(finance.token, "needs_review", delivery.id, "0")).toContain("review=saved");
  expect(await review(finance.token, "reconciled", completeEvidence.id, "0")).toContain("review=rejected");

  await page.goto(`${url}?delivery=${completeEvidence.id}`);
  await page.getByLabel("Decision", { exact: true }).selectOption("reconciled");
  await page.getByLabel(/verified that delivery quantities/).check();
  await page.getByLabel("Review notes").fill("Invoice and complete delivery agree.");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByRole("status")).toHaveText("Invoice review saved.");
  await expect(page.getByText("Invoice and complete delivery agree.")).toBeVisible();
  // Use one simple query so a concurrent browser prefetch cannot interleave
  // with unnamed bind parameters on the synthetic PGlite socket.
  if (!/^\d+$/.test(invoiceId)) throw new Error("Invalid fixture invoice ID");
  const audits = await sql.unsafe(
    `SELECT outcome, review_version, verified_basis FROM mrms_invoice.reviews WHERE invoice_id = ${invoiceId} ORDER BY review_version`
  ).simple();
  expect(audits).toEqual([
    { outcome: "needs_review", review_version: 1, verified_basis: true },
    { outcome: "reconciled", review_version: 2, verified_basis: true },
  ]);
  await page.goto("/invoices");
  await expect(page.getByRole("grid", {name:"Invoice register"}).getByRole("row").filter({hasText:"INV-001"}).getByRole("gridcell",{name:"Reconciled"})).toBeVisible();

});

test("compares confirmed order prices without booking or leaking store data", async ({ request }) => {
  const office = await account("order.evidence.office", "office_manager", 1);
  const foreign = await account("order.evidence.foreign", "office_manager", 2);
  const [invoice] = await sql`
    INSERT INTO mrms_invoice.invoices (store_id, imported_by, supplier_ref, invoice_ref, invoice_date,
      file_name, file_sha256, original_file)
    VALUES (1, ${office.id}, '004', 'PILOT-INV-42', '2026-12-19', 'synthetic.xlsx', repeat('e',64), decode('504b','hex'))
    RETURNING id
  `;
  await sql`
    INSERT INTO mrms_invoice.lines (invoice_id, source_row, item_code, invoiced_units, net_unit_cost)
    VALUES (${invoice.id}, 2, '000123', 10, 8)
  `;
  const [delivery] = await sql`
    INSERT INTO mrms_delivery.imports (store_id, imported_by, original_name, sha256, original_file, mapping, row_count)
    VALUES (1, ${office.id}, 'synthetic-delivery.xlsx', repeat('e',64), decode('504b','hex'), '{}', 1) RETURNING id
  `;
  await sql`
    INSERT INTO mrms_delivery.observations (import_id, source_row, delivery_ref, business_date, supplier_ref,
      delivered_quantity, normalised_values, raw_values)
    VALUES (${delivery.id}, 2, 'D-PILOT', '2026-12-19', '004', 8,
      '{"invoiceNumber":"PILOT-INV-42","itemCode":"000123","unitCost":"8"}', '{}')
  `;
  const workspace="/deliveries/"+delivery.id;
  const unverified=await request.get(workspace+"?tab=discrepancies",{headers:headers(office.token)});
  expect(unverified.status()).toBe(200);
  expect(await unverified.text()).toContain("Quantity and price conclusions are withheld");
  const mismatch=await request.get(workspace+"?tab=discrepancies&invoice="+invoice.id+"&basis=confirmed",{headers:headers(office.token)});
  expect(mismatch.status()).toBe(200);
  expect(await mismatch.text()).toContain("Quantity differs");
  const docs=await request.get(workspace+"?tab=documents",{headers:headers(office.token)});
  expect(await docs.text()).toContain("Download original invoice");
  const claims=await request.get(workspace+"?tab=claims",{headers:headers(office.token)});
  const shopTab=await request.get(workspace+"?tab=evidence&invoice="+invoice.id,{headers:headers(office.token)});
  expect(shopTab.status()).toBe(200);expect(await shopTab.text()).toContain("Recorded shop issues and photos");
  expect(await claims.text()).toContain("Open receiving evidence and claims");
  expect((await request.get(workspace+"?tab=documents",{headers:headers(foreign.token)})).status()).toBe(404);
  const route = `/api/invoices/${invoice.id}/order-evidence`;
  const review = `/invoices/${invoice.id}/order-check?delivery=${delivery.id}`;
  const form = { delivery: String(delivery.id), version: "", orderRef: "PILOT-PO-7", expectedDate: "2026-12-19",
    source: "synthetic supplier confirmation", lines: "000123\t10\t7", basis: "confirmed" };
  const post = (token: string) => request.post(route, { headers: headers(token), form, maxRedirects: 0 });
  expect((await post(foreign.token)).status()).toBe(403);
  const saved = await post(office.token);
  expect(saved.status()).toBe(303);
  expect(saved.headers().location).toContain("result=saved");
  const retry = await post(office.token);
  expect(retry.headers().location).toContain("result=conflict");
  const viewed = await request.get(review, { headers: headers(office.token) });
  expect(viewed.status()).toBe(200);
  const html = await viewed.text();
  expect(html).toContain("PILOT-PO-7");
  expect(html).toContain(">10.00<");
  expect(html).toContain("Quantity differs");
  expect((await request.get(review, { headers: headers(foreign.token) })).status()).toBe(404);
  const [split]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
    VALUES(1,${office.id},'synthetic-split.xlsx',repeat('0',64),decode('504b','hex'),'{}',1) RETURNING id`;
  await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES(${split.id},2,'D-SPLIT','2026-12-21','004',1,'{"invoiceNumber":"PILOT-INV-42","itemCode":"000123"}','{}')`;
  const selected=review+`&receipt=${delivery.id}&receipt=${split.id}`;
  expect(await (await request.get(selected,{headers:headers(office.token)})).text()).not.toContain('aria-label="Open order balance"');
  const balance=await request.get(selected+"&receiptBasis=confirmed",{headers:headers(office.token)});
  expect(balance.status()).toBe(200);
  const balanceHtml=await balance.text();
  const balanceTable=balanceHtml.match(/<table[^>]+aria-label="Open order balance"[\s\S]*?<\/table>/)?.[0];
  expect(balanceTable).toMatch(/>9<\/div>[\s\S]*?>1<\/div>/);
  expect((await request.get(selected+"&receiptBasis=confirmed",{headers:headers(foreign.token)})).status()).toBe(404);
  await sql`UPDATE mrms_delivery.observations SET delivery_ref='D-PILOT' WHERE import_id=${split.id}`;
  const overlapping=await request.get(selected+"&receiptBasis=confirmed",{headers:headers(office.token)});
  expect(await overlapping.text()).toContain("Selected imports share a delivery reference");
  const [proof] = await sql`
    SELECT (SELECT count(*)::int FROM mrms_invoice.order_evidence WHERE invoice_id=${invoice.id}) AS snapshots,
      (SELECT review_version FROM mrms_invoice.invoices WHERE id=${invoice.id}) AS review_version
  `;
  expect(proof).toEqual({ snapshots: 1, review_version: 0 });
  async function confirmedWorkbook(store: string) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Confirmed Order");
    sheet.addRow(["Store code", "Supplier ID", "Order reference", "Expected delivery", "ItemCode", "Ordered units", "Agreed net unit cost"]);
    sheet.addRow([store, "004", "WORKBOOK-PO-42", "2026-12-19", "000123", "10", "7.25"]);
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
  const [store] = await sql`SELECT code FROM public.stores WHERE id=1`;
  const workbook = await confirmedWorkbook(store.code);
  const endpoint = `/api/invoices/${invoice.id}/order-workbook?delivery=${delivery.id}`;
  const upload = (token: string, bytes: Buffer, more: Record<string, string>) => request.post(endpoint, {
    headers: headers(token), multipart: { ...more, workbook: { name: "confirmed.xlsx", mimeType, buffer: bytes } },
  });
  expect((await upload(foreign.token, workbook, {action:"preview"})).status()).toBe(403);
  expect((await upload(office.token, await confirmedWorkbook("WRONG"), {action:"preview"})).status()).toBe(400);
  const preview = await upload(office.token, workbook, {action:"preview"});
  expect(preview.status()).toBe(200);
  const parsed = await preview.json();
  expect(parsed.lines[0]).toEqual({itemCode:"000123",quantity:"10",netUnitCost:"7.25"});
  const [beforeSave] = await sql`SELECT count(*)::int AS count, max(id)::text AS id FROM mrms_invoice.order_evidence WHERE invoice_id=${invoice.id}`;
  expect(beforeSave.count).toBe(1);
  expect((await upload(office.token, workbook, {action:"save", basis:"confirmed", version: beforeSave.id, sha:"wrong"})).status()).toBe(400);
  const bits = {action:"save", basis:"confirmed", version: beforeSave.id, sha:parsed.sha};
  expect((await upload(office.token, workbook, bits)).status()).toBe(200);
  expect((await upload(office.token, workbook, bits)).status()).toBe(409);
  const [afterSave] = await sql`SELECT count(*)::int AS count, max(id)::text AS id FROM mrms_invoice.order_evidence WHERE invoice_id=${invoice.id}`;
  expect(afterSave.count).toBe(2);
  const originalPath = endpoint + "&original=" + afterSave.id;
  const original = await request.get(originalPath, {headers:headers(office.token)});
  expect(await original.body()).toEqual(workbook);
  expect((await request.get(originalPath, {headers:headers(foreign.token)})).status()).toBe(404);
  const refreshed = await request.get(review, {headers:headers(office.token)});
  expect(await refreshed.text()).toContain(">7.50<");

});

test("prioritizes incomplete invoice references in the bookkeeping inbox", async ({ request, page }, info) => {
  const office = await account("queue.office.fixture", "office_manager", 1);
  const foreign = await account("queue.foreign.fixture", "office_manager", 2);
  const day = "2026-12-13";
  async function upload(store: number, userId: string, name: string, sha: string, rows: Array<[string,string,string | null]>) {
    const [workbook] = await sql`
      INSERT INTO mrms_delivery.imports (store_id, imported_by, original_name, sha256, original_file, mapping, row_count)
      VALUES (${store}, ${userId}, ${name}, repeat(${sha},64), decode('504b','hex'), '{}', ${rows.length}) RETURNING id
    `;
    for (const [index,[ref,supplier,invoiceRef]] of rows.entries()) {
      await sql`
        INSERT INTO mrms_delivery.observations (import_id, source_row, delivery_ref, business_date, supplier_ref,
          delivered_quantity, normalised_values, raw_values)
        VALUES (${workbook.id}, ${index+2}, ${ref}, ${day}, ${supplier}, 1,
          ${sql.json({invoiceNumber:invoiceRef,itemCode:"0001"})}, '{}')
      `;
    }
  }
  await upload(1, office.id, "queue-original.xlsx", "1", [["D-REVISED","004","OLD-REF"]]);
  await upload(1, office.id, "queue-revision.xlsx", "2", [
    ["D-REVISED","004","REGISTERED"], ["D-REVISED","004","NOT-REGISTERED"],
    ["D-NO-REF","004",null], ["D-CLEAN","004","REGISTERED"], ["D-UNREGISTERED","005","REGISTERED"],
  ]);
  await upload(2, foreign.id, "queue-other-store.xlsx", "2", [["D-FOREIGN","004","REGISTERED"]]);
  await sql`
    INSERT INTO mrms_invoice.invoices (store_id, imported_by, supplier_ref, invoice_ref, invoice_date,
      file_name, file_sha256, original_file)
    VALUES (1, ${office.id}, '004', 'REGISTERED', ${day}, 'queue-invoice.xlsx', repeat('4',64), decode('504b','hex'))
  `;
  const inbox = await request.get("/bookkeeping?day="+day, {headers:headers(office.token)});
  expect(inbox.status()).toBe(200);
  const html = await inbox.text();
  const table = html.match(/<table[^>]+aria-label="Delivery invoice inbox"[\s\S]*?<\/table>/)?.[0];
  expect(table).toBeTruthy();
  const rows = table!.split("<tr").slice(2);
  expect(rows).toHaveLength(4);
  expect(rows.find(r=>r.includes(">D-REVISED<"))).toContain("Some references need review");
  expect(rows.find(r=>r.includes(">D-NO-REF<"))).toContain("Invoice reference missing");
  expect(rows.find(r=>r.includes(">D-UNREGISTERED<"))).toContain("No invoice registered");
  expect(rows.find(r=>r.includes(">D-CLEAN<"))).toContain("Invoices registered");
  expect(table).not.toContain("OLD-REF");
  expect(table).not.toContain("D-FOREIGN");
  const filtered = await request.get("/bookkeeping?day="+day+"&state=registered", {headers:headers(office.token)});
  expect(await filtered.text()).toContain("D-CLEAN");
  expect(await filtered.text()).not.toContain("D-NO-REF");
  expect((await request.get("/bookkeeping?day="+day+"&store=2",{headers:headers(office.token)})).status()).toBe(404);
  // Repeated references on different dates must remain distinct; stores stay scoped.
  await sql`
    INSERT INTO mrms_delivery.observations (import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    SELECT id,7,'D-NO-REF','2026-12-11','004',1,'{"itemCode":"0001"}','{}'
    FROM mrms_delivery.imports WHERE original_name='queue-revision.xlsx'
  `;
  await page.context().addCookies([{name:"mrms-local-session",value:office.token,url:origin}]);
  await page.setViewportSize({width:1440,height:1040});
  await page.goto("/bookkeeping?day="+day+"&days=7&state=attention");
  const grid=page.getByRole("grid",{name:"Delivery invoice inbox"});
  await expect(grid.getByRole("gridcell",{name:"D-NO-REF",exact:true})).toHaveCount(2);
  await expect(grid.getByRole("gridcell",{name:"D-CLEAN",exact:true})).toHaveCount(0);
  await expect(grid.getByRole("gridcell",{name:"D-FOREIGN",exact:true})).toHaveCount(0);
  await expect(grid.locator("tbody tr").first().getByRole("gridcell",{name:"2026-12-11",exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("MRMS-Bookkeeping-Invoice-Desk.png"),animations:"disabled",fullPage:true});
  await page.getByRole("link",{name:/Invoices registered/}).click();
  await expect(grid.getByRole("gridcell",{name:"D-CLEAN",exact:true})).toBeVisible();
  expect(page.url()).toContain("days=7");
  await page.getByRole("link",{name:/Comparison review due/}).click();
  await expect(grid.getByRole("gridcell",{name:"D-CLEAN",exact:true})).toBeVisible();
  await expect(grid.getByRole("gridcell",{name:"D-NO-REF",exact:true})).toHaveCount(0);
  await expect(grid.getByRole("gridcell",{name:"1 invoice comparison review due",exact:true}).first()).toBeVisible();
  const empty = await request.get("/bookkeeping?day=2026-12-29", {headers:headers(office.token)});
  expect(await empty.text()).toContain("Import coverage is unknown");
});

test("imports an isolated Payment Book copy without marking invoices paid", async ({request}) => {
  const office = await account("pb.office.fixture","office_manager",1);
  const foreign = await account("pb.foreign.fixture","office_manager",2);
  const [store] = await sql`SELECT code FROM public.stores WHERE id=1`;
  const [source] = await sql`INSERT INTO mrms_delivery.imports (store_id, imported_by, original_name, sha256, original_file, mapping, row_count)
    VALUES (1,${office.id},'payment-delivery.xlsx',repeat('c',64),decode('504b','hex'),'{}',10) RETURNING id`;
  const day = "2026-12-23";
  await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES (${source.id},2,'PB-RECEIPT',${day},'0004',1,'{"invoiceNumber":"00041","itemCode":"0001"}','{}'),
           (${source.id},3,'PB-UNLINKED',${day},'0004',1,'{"itemCode":"0002"}','{}'),
           (${source.id},4,'PB-SPLIT',${day},'0004',1,'{"invoiceNumber":"00043","itemCode":"0003"}','{}')`;
  const [registered] = await sql`INSERT INTO mrms_invoice.invoices (store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
    VALUES (1,${office.id},'0004','00041',${day},'pb-invoice.xlsx',repeat('c',64),decode('504b','hex')) RETURNING id`;
  const [second] = await sql`INSERT INTO mrms_invoice.invoices (store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
    VALUES (1,${office.id},'0004','00043',${day},'pb-second-invoice.xlsx',repeat('d',64),decode('504b','hex')) RETURNING id`;
  // Synthetic legacy-format evidence: one unique verified account match, a collision,
  // a different account, and a prefixed reference that must never match by substring.
  for (const [index,supplier,ref] of [
    [5,"0004","008001/LON/12/2026"],[6,"0004","008002/LON/12/2026"],
    [7,"0004","008002/OTHER/12/2026"],[8,"0005","008003/LON/12/2026"],
    [9,"0004","X008004/LON/12/2026"],[10,"0004","008005/LON/12/2026"],
    [11,"0005","008006/LON/12/2026"]
  ] as const) {
    await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
      VALUES (${source.id},${index},${"PB-FORMAT-"+index},${day},${supplier},1,${sql.json({invoiceNumber:ref,itemCode:"0001"})},'{}')`;
    await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
      VALUES(1,${office.id},${supplier},${ref},${day},'fixture.xlsx',${String(index).padStart(64,"0")},decode('504b','hex'))`;
  }
  const [foreignSource]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
    VALUES (2,${foreign.id},'foreign-format.xlsx',repeat('ab',32),decode('504b','hex'),'{}',1) RETURNING id`;
  await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES (${foreignSource.id},2,'PB-FOREIGN-FORMAT',${day},'0004',1,'{"invoiceNumber":"008007/LON/12/2026"}','{}')`;
  await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
    VALUES (2,${foreign.id},'0004','008007/LON/12/2026',${day},'foreign-fixture.xlsx',repeat('ab',32),decode('504b','hex'))`;
  const mapping = {worksheet:"December",headerRow:2,verifiedLonReferenceSupplierIds:["0004"],columns:{storeCode:"Shop",supplierId:"Vendor",date:"Day",invoiceNumber:"Doc",additionalInvoiceNumbers:["Doc 2","Doc 3"],gross:"Amount",paymentStatus:"Memo"}};
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("December");
  sheet.addRow(["Export"]);
  sheet.addRow(["Shop","Vendor","Day","Doc","Amount","Memo","Doc 2","Doc 3"]);
  sheet.addRow([store.code,"0004",day,"00041","180.00","Paid","00043","00044"]);
  sheet.addRow([store.code,"0004",day,"00041","16.00","Paid"]);
  sheet.addRow([store.code,"0004",day,"00042","8.00",""]);
  for (const ref of ["008001","008002","008003","008004","008005","008005/LON/12/2026","008007"]) {
    sheet.addRow([store.code,"0004",day,ref,"",""]);
  }
  sheet.addRow([store.code,"0005",day,"008006","",""]);
  const bytes = Buffer.from(await book.xlsx.writeBuffer());
  const form = {store:"1",mapping:JSON.stringify(mapping),workbook:{name:"synthetic-payment-book.xlsx",mimeType,buffer:bytes}};
  const submit = (token: string) => request.post("/api/bookkeeping/payment-book",{headers:headers(token),multipart:form,maxRedirects:0});
  expect((await submit(foreign.token)).status()).toBe(403);
  const response = await submit(office.token);
  expect(response.status()).toBe(303);
  const link = response.headers().location;
  expect(link).toContain("import=");
  const view = await request.get(link,{headers:headers(office.token)});
  expect(view.status()).toBe(200);
  const html = await view.text();
  for (const label of ["00041","Exact invoice reference","Exact receipt reference","Repeated reference in workbook","Candidate only","not proof of settlement"]) expect(html).toContain(label);
  expect((await request.get(link,{headers:headers(foreign.token)})).status()).toBe(404);
  expect(html).toContain("Multiple exact receipts");
  expect(html).toContain("Possible formatted invoice reference · review only: 008001/LON/12/2026");
  for(const ref of ["008002","008003","008004","008005","008006","008007"]) {
    expect(html).not.toContain("Possible formatted invoice reference · review only: "+ref);
  }
  expect(html).toContain("Some invoice references have no exact receipt");
  expect(html).toContain("/invoices/"+second.id);
  const copyId = new URL(link).searchParams.get("import");
  const reviewPath=`/api/bookkeeping/payment-book/${copyId}/review`;
  const draft=(token:string,version:string,note:string,row="3")=>request.post(reviewPath,{
    headers:headers(token),multipart:{row,version,note,invoiceRef:"00043",booking:"175.00",claim:"5.00",confirm:"yes"}
  });
  expect([403,404]).toContain((await draft(foreign.token,"0","Not mine")).status());
  expect((await draft(office.token,"0","No matching row","501")).status()).toBe(404);
  const reviewed=await draft(office.token,"0","Invoice originals checked");
  expect(reviewed.status()).toBe(201);
  expect(await reviewed.json()).toEqual({saved:true,changed:true,sourceChanged:false});
  expect((await draft(office.token,"0","Old browser")).status()).toBe(409);
  expect((await draft(office.token,"1","Invoice originals checked")).status()).toBe(200);
  expect((await draft(office.token,"1","Updated office note")).status()).toBe(201);
  const reviewedPage=await request.get(link,{headers:headers(office.token)});
  expect(await reviewedPage.text()).toContain("Updated office note");
  const [revisions]=await sql`SELECT count(*)::int AS n FROM mrms_invoice.payment_book_row_reviews WHERE import_id=${copyId}`;
  expect(revisions.n).toBe(2);
  const parsedRows = await sql`SELECT rows FROM mrms_invoice.payment_book_imports WHERE store_id=1 ORDER BY id DESC LIMIT 1`;
  expect(parsedRows[0].rows[0]).toMatchObject({gross:"180.00",references:["00041","00043","00044"]});
  expect(parsedRows[0].rows.filter((row:{gross:string})=>row.gross==="180.00")).toHaveLength(1);
  expect(parsedRows[0].rows[3]).toMatchObject({references:["008001"],reference:"008001"});
  book.addWorksheet("Other store").state="hidden";
  const multitab=await request.post("/api/bookkeeping/payment-book",{headers:headers(office.token),maxRedirects:0,
    multipart:{...form,workbook:{...form.workbook,buffer:Buffer.from(await book.xlsx.writeBuffer())}}});
  expect(multitab.headers().location).toContain("Hidden");
  expect((await submit(office.token)).headers().location).toContain("error=");
  const [proof] = await sql`SELECT (SELECT count(*)::int FROM mrms_invoice.payment_book_imports WHERE store_id=1) AS copies,
    (SELECT review_version FROM mrms_invoice.invoices WHERE id=${registered.id}) AS review_version`;
  expect(proof).toEqual({copies:1,review_version:0});
});

test("records separate receiving reasons and restricts photo access",async({request})=>{
  const office=await account("issue.office.fixture","office_manager",1);
  const foreign=await account("issue.foreign.fixture","office_manager",2);
  const [invoice]=await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
    VALUES(1,${office.id},'004','ISSUE-FIXTURE','2026-12-19','issue-invoice.xlsx',repeat('7',64),decode('504b','hex')) RETURNING id`;
  await sql`INSERT INTO mrms_invoice.lines(invoice_id,source_row,item_code,invoiced_units,net_unit_cost)
    VALUES(${invoice.id},2,'000012',10,8)`;
  const endpoint=`/api/invoices/${invoice.id}/receiving-issues`;
  const img=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/m10AAAAASUVORK5CYII=","base64");
  const post=(token:string,reason:string,quantity:string,hasPhoto=false)=>request.post(endpoint,{
    headers:headers(token),multipart:{row:"2",reason,quantity,notes:"Count and evidence checked",confirmed:"yes",
      ...(hasPhoto?{photos:{name:"fixture.png",mimeType:"image/png",buffer:img}}:{})},
  });
  expect((await post(foreign.token,"damaged","2",true)).status()).toBe(403);
  expect((await post(office.token,"missing","2")).status()).toBe(201);
  expect((await post(office.token,"damaged","2",true)).status()).toBe(201);
  expect((await post(office.token,"damaged","2",true)).status()).toBe(409);
  expect((await post(office.token,"short_dated","7")).status()).toBe(409);
  const view=await request.get(`/invoices/${invoice.id}/receiving-issues`,{headers:headers(office.token)});
  expect(view.status()).toBe(200);
  const html=await view.text();
  expect(html).toContain("Missing / short delivered");
  expect(html).toContain("Damaged on arrival");
  expect(html).toContain("fixture.png");
  const [photo]=await sql`SELECT id FROM mrms_invoice.receiving_issue_photos`;
  const download=await request.get(endpoint+"?photo="+photo.id,{headers:headers(office.token)});
  expect(await download.body()).toEqual(img);
  expect((await request.get(endpoint+"?photo="+photo.id,{headers:headers(foreign.token)})).status()).toBe(404);
  const [issue]=await sql`SELECT id FROM mrms_invoice.receiving_issues WHERE invoice_id=${invoice.id} AND reason='damaged'`;
  const draft=(token:string,verified:string)=>request.post(endpoint,{headers:headers(token),
    multipart:{action:"draft",issue:String(issue.id),supplierCode:"00042",barcode:"0012345678901",basis:"each",vatRate:"20",verified}});
  expect((await draft(foreign.token,"yes")).status()).toBe(403);
  expect((await draft(office.token,"no")).status()).toBe(400);
  expect((await draft(office.token,"yes")).status()).toBe(409);
  const confirm=(token:string,actual:string)=>request.post(endpoint,{headers:headers(token),
    multipart:{action:"count",row:"2",basis:"each",actual,lineNet:"80.00",note:"Office confirmed physical count",verified:"yes"}});
  expect((await confirm(foreign.token,"8")).status()).toBe(403);
  expect((await confirm(office.token,"8.5")).status()).toBe(409);
  expect((await confirm(office.token,"8")).status()).toBe(201);
  expect((await confirm(office.token,"8")).status()).toBe(409);
  const saved=await draft(office.token,"yes");
  expect(saved.status()).toBe(201);
  expect(await saved.json()).toEqual({saved:true,status:"draft",sent:false});
  expect((await draft(office.token,"yes")).status()).toBe(409);
  const after=await request.get(`/invoices/${invoice.id}/receiving-issues`,{headers:headers(office.token)});
  expect(await after.text()).toContain("Supplier claim draft · not sent");
  const claimText=await request.get(endpoint+"?download=claim",{headers:headers(office.token)});
  expect(claimText.status()).toBe(200);
  expect(await claimText.text()).toContain("supplier product 00042 / Item Code 000012");
  expect(await claimText.text()).toContain("Evidence to attach: fixture.png");
  expect((await request.get(endpoint+"?download=claim",{headers:headers(foreign.token)})).status()).toBe(404);
  const dispatch=(token:string,version="1",sourceReference="OUTBOX-42",sentDate="2026-12-19",verified="yes")=>
    request.post(endpoint,{headers:headers(token),multipart:{action:"dispatch-evidence",issue:String(issue.id),version,sentDate,sourceReference,verified}});
  expect((await dispatch(foreign.token)).status()).toBe(403);
  expect((await dispatch(office.token,"2")).status()).toBe(409);
  expect((await dispatch(office.token,"1","OUTBOX-42","2026-12-19","no")).status()).toBe(400);
  expect((await dispatch(office.token,"1","OUTBOX-42","2026-12-18")).status()).toBe(409);
  const recorded=await dispatch(office.token);
  expect(recorded.status()).toBe(201);
  expect(await recorded.json()).toEqual({saved:true,status:"recorded_external_send",mailSent:false});
  expect((await dispatch(office.token)).status()).toBe(200);
  expect((await dispatch(office.token,"1","DIFFERENT")).status()).toBe(409);
  expect((await request.get(endpoint+"?download=claim",{headers:headers(office.token)})).status()).toBe(409);
  const recordedPage=await request.get(`/invoices/${invoice.id}/receiving-issues`,{headers:headers(office.token)});
  expect(await recordedPage.text()).toContain("OUTBOX-42");
  expect((await confirm(office.token,"9")).status()).toBe(201);
  expect((await dispatch(office.token)).status()).toBe(409);
  expect((await request.get(endpoint+"?download=claim",{headers:headers(office.token)})).status()).toBe(409);
  const revised=await request.get(`/invoices/${invoice.id}/receiving-issues`,{headers:headers(office.token)});
  expect(await revised.text()).toContain("The receipt count was revised after this draft.");
  const [snapshot]=await sql`SELECT supplier_product_code,net_value::text,vat_value::text FROM mrms_invoice.claim_drafts WHERE issue_id=${issue.id}`;
  expect(snapshot).toEqual({supplier_product_code:"00042",net_value:"16.00",vat_value:"3.20"});
  const report=`/api/invoices/${invoice.id}/report`;
  const otherReport=await request.get(report+"?format=xlsx",{headers:headers(foreign.token)});
  expect([403,404]).toContain(otherReport.status());
  const xlsx=await request.get(report+"?format=xlsx",{headers:headers(office.token)});
  expect(xlsx.status()).toBe(200);
  const parsed=new ExcelJS.Workbook();
  await parsed.xlsx.load(await xlsx.body() as unknown as Parameters<typeof parsed.xlsx.load>[0]);
  expect(parsed.getWorksheet("Comparison")?.getCell("A2").value).toBe("000012");
  expect(parsed.getWorksheet("Quantity review")?.getCell("G2").value).toBe("Select evidence");
  const pdf=await request.get(report+"?format=pdf",{headers:headers(office.token)});
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0,5).toString()).toBe("%PDF-");
  expect((await request.get(report+"?format=pdf&scope=exceptions",{headers:headers(office.token)})).status()).toBe(400);
  const [proof]=await sql`SELECT (SELECT count(*)::int FROM mrms_invoice.receiving_issues WHERE invoice_id=${invoice.id}) AS issues,
    (SELECT review_version FROM mrms_invoice.invoices WHERE id=${invoice.id}) AS review_version`;
  expect(proof).toEqual({issues:2,review_version:0});
  const [workbook]=await sql`INSERT INTO mrms_delivery.imports
    (store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
    VALUES(1,${office.id},'history-source.xlsx',repeat('ca',32),decode('504b','hex'),'{}',1) RETURNING id`;
  await sql`INSERT INTO mrms_delivery.observations
    (import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES(${workbook.id},2,'HISTORY-1','2026-12-19','004',8,'{"invoiceNumber":"ISSUE-FIXTURE","itemCode":"000012"}','{}')`;
  const allocation=(evidenceType:string,ref:string,amount:string)=>request.post(`/api/invoices/${invoice.id}/settlement`,{
    headers:headers(office.token),multipart:{ref,sourceAmount:amount,invoiceAmount:"96.00",allocate:amount,evidenceType,verified:"yes"},
  });
  expect((await allocation("credit_note","HISTORY-CREDIT","19.20")).status()).toBe(201);
  expect((await allocation("bank_payment","HISTORY-BANK","76.80")).status()).toBe(201);
  const history=`/deliveries/${workbook.id}?tab=history`;
  const discrepancy=await request.get(`/deliveries/${workbook.id}?tab=discrepancies&invoice=${invoice.id}`,{headers:headers(office.token)});
  expect(await discrepancy.text()).toContain(`?tab=history&amp;invoice=${invoice.id}`);
  const viewed=await request.get(history,{headers:headers(office.token)});
  expect(viewed.status()).toBe(200);
  const timeline=await viewed.text();
  for (const label of ["Invoice registered","Receipt count recorded","Claim draft prepared","External claim send recorded",
    "Gross total verified","Credit note allocated","Bank payment allocated","not mapped to a claim","76.80"]) expect(timeline).toContain(label);
  expect((await request.get(history,{headers:headers(foreign.token)})).status()).toBe(404);
  const unavailable=await request.get(history+"&invoice=999999",{headers:headers(office.token)});
  expect(await unavailable.text()).not.toContain("Bank payment allocated");

});

test("allocates verified bank payments and credit without reusing evidence",async({request})=>{
  const office=await account("settle.office.fixture","office_manager",1);
  const other=await account("settle.other.fixture","office_manager",2);
  const make=async(store:number,user:number,ref:string,sha:string)=>(await sql`
    INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
    VALUES(${store},${user},'004',${ref},'2026-12-19','settlement.xlsx',${createHash("sha256").update("settlement-fixture:" + ref + ":" + sha).digest("hex")},decode('504b','hex')) RETURNING id`)[0].id;
  const one=await make(1,office.id,"SET-1","a"),two=await make(1,office.id,"SET-2","b"),foreign=await make(2,other.id,"SET-3","c");
  const pay=(id:string,token:string,ref:string,sourceAmount:string,invoiceAmount:string,allocate:string,evidenceType="bank_payment")=>
    request.post(`/api/invoices/${id}/settlement`,{headers:headers(token),multipart:{ref,sourceAmount,invoiceAmount,allocate,evidenceType,verified:"yes"}});
  const before=await request.get(`/invoices/${one}/settlement`,{headers:headers(office.token)});
  const settlementPage=await before.text();
  expect(settlementPage).toContain("A Payment Book entry does not mean paid.");
  expect(settlementPage).toContain("Preview prepared bank or credit evidence CSV");
  expect((await pay(one,other.token,"BANK A-123","75.10","50.10","40.00")).status()).toBe(403);
  const saved=await pay(one,office.token,"BANK A-123","75.10","50.10","40.00");
  expect(saved.status()).toBe(201);
  expect(await saved.json()).toEqual({saved:true,moneyMoved:false});
  expect((await pay(one,office.token,"bank a-123","75.10","50.10","1.00")).status()).toBe(409);
  expect((await pay(foreign,other.token,"bank a-123","75.10","20.00","15.00")).status()).toBe(409);
  expect((await pay(two,office.token,"BANK A-123","75.10","40.00","35.11")).status()).toBe(409);
  expect((await pay(two,office.token,"BANK A-123","75.10","40.00","35.10")).status()).toBe(201);
  expect((await pay(one,office.token,"CR-001","10.10","50.11","10.10","credit_note")).status()).toBe(409);
  expect((await pay(one,office.token,"CR-001","10.10","50.10","10.10","credit_note")).status()).toBe(201);
  const closed=await request.get(`/invoices/${one}/settlement`,{headers:headers(office.token)});
  expect(await closed.text()).toContain("Open balance £<!-- -->0.00");
  const [delivery]=await sql`
    INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
    VALUES (1,${office.id},'settlement-delivery.xlsx',repeat('8',64),decode('504b','hex'),'{}',5) RETURNING id`;
  await sql`
    INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES
    (${delivery.id},2,'D-SET-1','2026-12-19','004',1,'{"invoiceNumber":"SET-1"}','{}'),
    (${delivery.id},3,'D-SET-1','2026-12-19','004',2,'{"invoiceNumber":"SET-1"}','{}'),
    (${delivery.id},4,'D-SET-2','2026-12-19','004',1,'{"invoiceNumber":"SET-2"}','{}'),
    (${delivery.id},5,'D-SET-3','2026-12-19','004',1,'{"invoiceNumber":"SET-3"}','{}')`;
  await make(1,office.id,"SET-PENDING","d");
  await sql`
    INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES (${delivery.id},6,'D-SET-4','2026-12-19','004',1,'{"invoiceNumber":"SET-PENDING"}','{}')`;
  const overview=await request.get(`/deliveries/${delivery.id}`,{headers:headers(office.token)});
  expect(overview.status()).toBe(200);
  const overviewHtml=await overview.text();
  expect(overviewHtml).toContain("Linked invoices and settlement");
  expect(overviewHtml).toContain("Linked whole-invoice summary");
  expect(overviewHtml).toContain("Known subtotals only");
  expect(overviewHtml).toContain("Unverified amount");
  const summaryHtml=overviewHtml.match(/<section[^>]+aria-label="Linked whole-invoice summary"[\s\S]*?<\/section>/)?.[0]??"";
  for(const amount of ["£90.10","£75.10","£10.10","£4.90"])expect(summaryHtml).toContain(amount);
  for(const text of ["Fully allocated","Open balance","No verified gross amount","SET-PENDING","50.10","4.90","10.10"]) expect(overviewHtml).toContain(text);
  expect(overviewHtml).not.toContain(`href="/invoices/${foreign}?delivery=${delivery.id}"`);
  expect(overviewHtml.split(`href="/invoices/${one}?delivery=${delivery.id}"`)).toHaveLength(2);
  const creditTab=await request.get(`/deliveries/${delivery.id}?tab=credits&invoice=${one}`,{headers:headers(office.token)});
  expect(creditTab.status()).toBe(200);expect(await creditTab.text()).toContain("CR-001");
  expect((await request.get(`/deliveries/${delivery.id}?tab=credits&invoice=${one}`,{headers:headers(other.token)})).status()).toBe(404);
  expect((await request.get(`/deliveries/${delivery.id}`,{headers:headers(other.token)})).status()).toBe(404);
  const [claim]=await sql`SELECT count(*)::int AS n FROM mrms_invoice.settlement_allocations a WHERE invoice_id=${one}`;
  expect(claim.n).toBe(2);
});

test("manual booking evidence recovers uncertain results without submission or duplicate confirmation",async({request})=>{
  const office=await account("booking.hayes.fixture","office_manager",4),foreign=await account("booking.watford.fixture","office_manager",6);
  const [delivery]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
    VALUES(4,${office.id},'booking-fixture.xlsx',repeat('9',64),decode('504b','hex'),'{}',1) RETURNING id`;
  const [invoice]=await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file,review_version)
    VALUES(4,${office.id},'0004','BOOKING-PILOT','2026-12-21','invoice.xlsx',repeat('9',64),decode('504b','hex'),1) RETURNING id`;
  await sql`INSERT INTO mrms_invoice.lines(invoice_id,source_row,item_code,invoiced_units,net_unit_cost) VALUES(${invoice.id},2,'000123',2,5)`;
  await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES(${delivery.id},2,'BOOKING-D','2026-12-21','0004',2,'{"invoiceNumber":"BOOKING-PILOT","itemCode":"000123","unitCost":"5"}','{}')`;
  await sql`INSERT INTO mrms_invoice.reviews(invoice_id,review_version,delivery_import_id,reviewer_id,outcome,verified_basis,notes)
    VALUES(${invoice.id},1,${delivery.id},${office.id},'reconciled',true,'synthetic fixture')`;
  const route="/api/invoices/"+invoice.id+"/booking-evidence";
  const submit=(token:string,version:string,outcome:string,ref="",preflight="1")=>request.post(route,{headers:headers(token),maxRedirects:0,multipart:{review:"1",version,preflight,outcome,ref,gross:"12.00",note:"Synthetic observed destination check",document:"yes",tax:"yes",destination:"yes",claims:"yes"}});
  expect((await submit(foreign.token,"0","unknown")).status()).toBe(403);
  const prepare=(preflight:string)=>request.post(route,{headers:headers(office.token),maxRedirects:0,multipart:{action:"prepare",review:"1",preflight,net:"10.00",vat:"2.00",gross:"12.00",adjustment:"0",claimPolicy:"none",note:"Synthetic approval",document:"yes",tax:"yes",destination:"yes",claims:"yes"}});
  expect((await submit(office.token,"0","unknown")).status()).toBe(409);
  expect((await prepare("0")).status()).toBe(303);
  expect((await submit(office.token,"0","unknown")).status()).toBe(303);
  const closeout="/bookkeeping/closeout?from=2026-12-21&to=2026-12-21&q=BOOKING-PILOT";
  const uncertain=await request.get(closeout+"&filter=unknown",{headers:headers(office.token)});
  expect(uncertain.status()).toBe(200);expect(await uncertain.text()).toContain("Unknown - check destination");
  expect((await submit(office.token,"0","unknown")).status()).toBe(409);
  expect((await submit(office.token,"1","unknown")).status()).toBe(409);
  expect((await submit(office.token,"1","not_found")).status()).toBe(303);
  expect((await submit(office.token,"2","confirmed","BOOK-00001")).status()).toBe(409);
  expect((await prepare("1")).status()).toBe(303);
  expect((await submit(office.token,"2","confirmed","BOOK-00001","2")).status()).toBe(303);
  expect((await submit(office.token,"3","confirmed","BOOK-00002")).status()).toBe(409);
  const events=await sql`SELECT outcome,external_ref FROM mrms_invoice.booking_evidence WHERE invoice_id=${invoice.id} ORDER BY version`;
  expect(events).toEqual([{outcome:"unknown",external_ref:null},{outcome:"not_found",external_ref:null},{outcome:"confirmed",external_ref:"BOOK-00001"}]);
  expect(await (await request.get("/invoices/"+invoice.id,{headers:headers(office.token)})).text()).toContain("BOOK-00001");
  const bookingTab=await request.get(`/deliveries/${delivery.id}?tab=booking&invoice=${invoice.id}`,{headers:headers(office.token)});
  expect(bookingTab.status()).toBe(200);expect(await bookingTab.text()).toContain("BOOK-00001");
  const recorded=await request.get(closeout,{headers:headers(office.token)});
  expect(recorded.status()).toBe(200);expect(await recorded.text()).toContain("BOOK-00001");expect(await recorded.text()).toContain("Unknown gross");
  const otherCloseout=await request.get(closeout,{headers:headers(foreign.token)});
  expect(otherCloseout.status()).toBe(200);expect(await otherCloseout.text()).not.toContain("BOOK-00001");
  expect((await request.get("/invoices/"+invoice.id,{headers:headers(foreign.token)})).status()).toBe(404);
  const [payment]=await sql`SELECT count(*)::int AS n FROM mrms_invoice.settlement_allocations WHERE invoice_id=${invoice.id}`;
  expect(payment.n).toBe(0);
});

test("Hayes allocation revisions share receipts safely across invoices and split deliveries",async({page,request})=>{
 const office=await account("allocate.hayes.fixture","office_manager",4),foreign=await account("allocate.watford.fixture","office_manager",6);
 const make=async(ref:string,quantity:string)=>{
   const [i]=await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
   VALUES(4,${office.id},'ALLOC-SUP',${ref},'2026-12-21','invoice.xlsx',${createHash("sha256").update(ref).digest("hex")},decode('504b','hex')) RETURNING id`;
   await sql`INSERT INTO mrms_invoice.lines(invoice_id,source_row,item_code,invoiced_units,net_unit_cost) VALUES(${i.id},2,'ALLOC-ITEM',${quantity},1.25)`;return i.id;
 };
 const a=await make("ALLOC-HAY-A","12"),b=await make("ALLOC-HAY-B","10");
 const [d]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
 VALUES(4,${office.id},'alloc.xlsx',${createHash("sha256").update("alloc delivery").digest("hex")},decode('504b','hex'),'{}',2) RETURNING id`;
 await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
 VALUES(${d.id},2,'ALLOC-D1','2026-12-21','ALLOC-SUP',15,'{"itemCode":"ALLOC-ITEM"}','{}'),
 (${d.id},3,'ALLOC-D2','2026-12-21','ALLOC-SUP',5,'{"itemCode":"ALLOC-ITEM"}','{}')`;
 const submit=(id:string,token:string,version:number,review:number,mode:string,edges="")=>request.post("/api/invoices/"+id+"/allocations",
 {headers:headers(token),maxRedirects:0,multipart:{version:String(version),review:String(review),mode,edges,note:"Synthetic Hayes verification",basis:"yes"}});
 expect((await submit(a,foreign.token,0,0,"draft",`2 ${d.id} 2 12`)).status()).toBe(403);
 expect((await submit(a,office.token,0,0,"draft",`2 ${d.id} 2 13`)).status()).toBe(409);
 expect((await submit(a,office.token,0,0,"draft",`2 ${d.id} 2 6\n2 ${d.id} 2 6`)).status()).toBe(409);
 await page.context().addCookies([{name:"mrms-local-session",value:office.token,url:origin}]);
 await page.goto("/invoices/"+a+"/allocations");
 await expect(page.getByRole("heading",{name:"Delivery line allocations · ALLOC-HAY-A"})).toBeVisible();
 await page.getByLabel("Matching receipt").selectOption(`${d.id}:2`);
 await page.getByLabel("Quantity to link").fill("13");
 await expect(page.getByText(/Invoice quantity exceeded/)).toBeVisible();
 await expect(page.getByRole("button",{name:"Add link"})).toBeDisabled();
 await page.getByRole("button",{name:"Use maximum 12",exact:true}).click();
 await page.getByRole("button",{name:"Add link"}).click();
 await expect(page.getByLabel("Allocation rows")).toHaveValue(`2 ${d.id} 2 12`);
 await expect(page.getByText(/Draft remaining on row 2 · 0 units/)).toBeVisible();
 await page.getByLabel("Reason for changes").fill("First allocation");
 await page.getByLabel("I verified identical quantity units against both original documents.").check();
 await page.getByRole("button",{name:"Save allocation draft"}).click();
 await expect(page.getByRole("button",{name:"Approve saved draft"})).toBeVisible();
 // competing draft is allowed before approval but must revalidate on approval
 expect((await submit(b,office.token,0,0,"draft",`2 ${d.id} 2 5\n2 ${d.id} 3 5`)).status()).toBe(303);
 await page.getByLabel("Approval note").fill("Verified first invoice");
 await page.getByLabel("I checked the saved draft and verified identical quantity units.").check();
 await page.getByRole("button",{name:"Approve saved draft"}).click();
 await expect(page.getByText("Approved revision 2",{exact:false})).toBeVisible();
 expect((await submit(b,office.token,1,0,"approved")).status()).toBe(409);
 expect((await submit(b,office.token,1,0,"draft",`2 ${d.id} 2 3\n2 ${d.id} 3 5`)).status()).toBe(303);
 expect((await submit(b,office.token,2,0,"approved")).status()).toBe(303);
 expect((await submit(b,office.token,2,0,"approved")).status()).toBe(409);
 const html=await (await request.get("/invoices/"+b+"/allocations",{headers:headers(office.token)})).text();
 expect(html).toContain("2.500000");
 expect(html).toContain("10.000000");
 const deliveryView=await (await request.get("/deliveries/"+d.id,{headers:headers(office.token)})).text();
 expect(deliveryView).toContain("Approved line allocations to this workbook");
 expect(deliveryView).toContain("ALLOC-HAY-A");
 expect(deliveryView).toContain("ALLOC-HAY-B");
 expect((await request.get("/invoices/"+b+"/allocations",{headers:headers(foreign.token)})).status()).toBe(404);
 // Immutable correction frees shared capacity without rewriting the first approval.
 expect((await submit(a,office.token,2,1,"draft",`2 ${d.id} 2 10.5`)).status()).toBe(303);
 expect((await submit(a,office.token,3,1,"approved")).status()).toBe(303);
 const revisions=await sql`SELECT version,status FROM mrms_invoice.allocation_revisions WHERE invoice_id=${a} ORDER BY version`;
 expect(revisions).toEqual([{version:1,status:"draft"},{version:2,status:"approved"},{version:3,status:"draft"},{version:4,status:"approved"}]);
 const [old]=await sql`SELECT quantity::text FROM mrms_invoice.allocation_lines WHERE invoice_id=${a} AND version=2`;
 expect(old.quantity).toBe("12.000000");
 const [review]=await sql`SELECT i.review_version,r.outcome FROM mrms_invoice.invoices i JOIN mrms_invoice.reviews r ON r.invoice_id=i.id AND r.review_version=i.review_version WHERE i.id=${a}`;
 expect(review).toEqual({review_version:2,outcome:"needs_review"});
});

test("Watford pilot allocates 20 units over two loads and preserves decimal weight remainder",async({request})=>{
 const office=await account("allocate20.watford.fixture","office_manager",6);
 const make=async(ref:string,quantity:string,cost:string)=>{
   const [i]=await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
   VALUES(6,${office.id},'ALLOC-WAT-SUP',${ref},'2026-12-21','invoice.xlsx',${createHash("sha256").update(ref).digest("hex")},decode('504b','hex')) RETURNING id`;
   await sql`INSERT INTO mrms_invoice.lines(invoice_id,source_row,item_code,invoiced_units,net_unit_cost) VALUES(${i.id},2,${ref},${quantity},${cost})`;return i.id;
 };
 const a=await make("WAT20","20","2"),b=await make("WATWEIGHT","10.5","4");
 const delivery=async(ref:string,item:string,quantity:string)=>{
   const [d]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
   VALUES(6,${office.id},'alloc.xlsx',${createHash("sha256").update(ref).digest("hex")},decode('504b','hex'),'{}',1) RETURNING id`;
   await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
   VALUES(${d.id},2,${ref},'2026-12-21','ALLOC-WAT-SUP',${quantity},jsonb_build_object('itemCode',${item}::text),'{}')`;return d.id;
 };
 const d1=await delivery("WAT-LOAD-1","WAT20","12"),d2=await delivery("WAT-LOAD-2","WAT20","8"),weight=await delivery("WAT-WEIGHT","WATWEIGHT","10");
 const submit=(id:string,version:number,review:number,mode:string,edges="")=>request.post("/api/invoices/"+id+"/allocations",
 {headers:headers(office.token),maxRedirects:0,multipart:{version:String(version),review:String(review),mode,edges,note:"Watford acceptance fixture, verified identical units",basis:"yes"}});
 expect((await submit(a,0,0,"draft",`2 ${d1} 2 12`)).status()).toBe(303);
 expect((await submit(a,1,0,"approved")).status()).toBe(303);
 const first=await (await request.get("/invoices/"+a+"/allocations",{headers:headers(office.token)})).text();
 expect(first).toContain("16.000000");
 expect((await submit(a,2,1,"draft",`2 ${d1} 2 12\n2 ${d2} 2 8`)).status()).toBe(303);
 expect((await submit(a,3,1,"approved")).status()).toBe(303);
 const [balance]=await sql`SELECT sum(quantity)::text AS total FROM mrms_invoice.allocation_lines WHERE invoice_id=${a} AND version=4`;
 expect(balance.total).toBe("20.000000");
 const [claims]=await sql`SELECT count(*)::int AS count FROM mrms_invoice.receiving_issues WHERE invoice_id=${a}`;
 expect(claims.count).toBe(0);
 expect((await submit(b,0,0,"draft",`2 ${weight} 2 10`)).status()).toBe(303);
 expect((await submit(b,1,0,"approved")).status()).toBe(303);
 const weighted=await (await request.get("/invoices/"+b+"/allocations",{headers:headers(office.token)})).text();
 expect(weighted).toContain("2.000000");
 expect(weighted).toContain("0.5");
 const booking=await request.get("/invoices/"+b,{headers:headers(office.token)});
 expect(await booking.text()).toContain("Booking held: approved split allocations");
});

test("revised scan clears the missing row but retains a single physical receipt follow-up",async({request})=>{
  const office=await account("revscan.office.fixture","office_manager",1);
  const foreign=await account("revscan.foreign.fixture","office_manager",2);
  const day="2026-12-15", supplier="REVSCAN";
  const ref="REVSCAN-TEST";
  const [invoice]=await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
    VALUES(1,${office.id},${supplier},${ref},${day},'revscan-invoice.xlsx',repeat('e2',32),decode('504b','hex')) RETURNING id`;
  await sql`INSERT INTO mrms_invoice.lines(invoice_id,source_row,item_code,invoiced_units,net_unit_cost)
    VALUES(${invoice.id},2,'SYN-MISSING',4,5),(${invoice.id},3,'SYN-OTHER',1,10)`;
  async function snapshot(name:string,sha:string,complete:boolean){
    const [d]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
      VALUES(1,${office.id},${name},${sha},decode('504b','hex'),'{}',${complete?2:1}) RETURNING id`;
    await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
      VALUES(${d.id},3,'REVSCAN-DEL',${day},${supplier},1,${sql.json({invoiceNumber:ref,itemCode:"SYN-OTHER",unitCost:"10"})},'{}')`;
    if(complete)await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
      VALUES(${d.id},2,'REVSCAN-DEL',${day},${supplier},4,${sql.json({invoiceNumber:ref,itemCode:"SYN-MISSING",unitCost:"5"})},'{}')`;
    return d.id;
  }
  const first=await snapshot("revscan-v1.xlsx","13".repeat(32),false);
  const path=(id:string,tab:string)=>`/deliveries/${id}?tab=${tab}&invoice=${invoice.id}&basis=confirmed`;
  const get=(id:string,tab:string,token=office.token)=>request.get(path(id,tab),{headers:headers(token)});
  expect(await (await get(first,"missing")).text()).toContain("SYN-MISSING");
  const second=await snapshot("revscan-v2.xlsx","14".repeat(32),true);
  const missing=await get(second,"missing");
  expect(missing.status()).toBe(200);
  expect(await missing.text()).not.toContain("SYN-MISSING");
  const compare=await get(second,"discrepancies");
  expect(compare.status()).toBe(200);
  expect(await compare.text()).toContain("1 formerly absent scan line now appears at billed quantity");
  const evidence=await get(second,"evidence");
  expect(evidence.status()).toBe(200);
  const html=await evidence.text();
  for(const value of ["SYN-MISSING","revscan-v1.xlsx","revscan-v2.xlsx","Physical receipt needs confirmation"])expect(html).toContain(value);
  expect((await get(second,"evidence",foreign.token)).status()).toBe(404);
  const report=await request.get(`/api/invoices/${invoice.id}/report?format=xlsx&delivery=${second}&basis=confirmed`,{headers:headers(office.token)});
  expect(report.status()).toBe(200);
  const reportBook=new ExcelJS.Workbook();await reportBook.xlsx.load(Buffer.from(await report.body()) as never);
  expect(reportBook.getWorksheet("Receipt follow-up")?.rowCount).toBe(2);
  const pdf=await request.get(`/api/invoices/${invoice.id}/report?format=pdf&delivery=${second}&basis=confirmed`,{headers:headers(office.token)});
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0,5).toString()).toBe("%PDF-");
  const replay=await snapshot("revscan-replay.xlsx","15".repeat(32),true);
  expect(await (await get(replay,"discrepancies")).text()).toContain("1 formerly absent scan line now appears at billed quantity");
  expect(await (await get(replay,"evidence")).text()).toContain("revscan-v1.xlsx");
  // An export never creates an issue, claim or count.
  const untouched=await sql`SELECT count(*)::int AS n FROM mrms_invoice.receiving_issues WHERE invoice_id=${invoice.id}`;
  expect(untouched[0].n).toBe(0);
  const confirm=(actual:string)=>request.post(`/api/invoices/${invoice.id}/receiving-issues`,{headers:headers(office.token),
    multipart:{action:"count",row:"2",basis:"each",actual,lineNet:"20.00",note:"Synthetic physical count checked",verified:"yes"}});
  expect((await confirm("0")).status()).toBe(201);
  expect(await (await get(replay,"evidence")).text()).toContain("Physical count recorded · review separately");
  expect((await sql`SELECT count(*)::int AS n FROM mrms_invoice.receiving_issues WHERE invoice_id=${invoice.id}`)[0].n).toBe(0);
  expect((await confirm("4")).status()).toBe(201);
  expect(await (await get(replay,"discrepancies")).text()).not.toContain("formerly absent scan line now appears");
  expect(await (await get(replay,"evidence")).text()).toContain("Physical count recorded");
});

test("opposing reported net differences keep two exception lines despite zero net",async({request})=>{
  const office=await account("offset.office.fixture","office_manager",1);
  const day="2026-12-16", ref="T18-SYNTHETIC", supplier="OFFSET";
  const [invoice]=await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
    VALUES(1,${office.id},${supplier},${ref},${day},'t18-invoice.xlsx',repeat('e3',32),decode('504b','hex')) RETURNING id`;
  await sql`INSERT INTO mrms_invoice.lines(invoice_id,source_row,item_code,invoiced_units,net_unit_cost)
    VALUES(${invoice.id},2,'T18-A',1,10),(${invoice.id},3,'T18-B',1,10)`;
  const [d]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
    VALUES(1,${office.id},'t18-receipt.xlsx',repeat('e4',32),decode('504b','hex'),'{}',2) RETURNING id`;
  await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
    VALUES(${d.id},2,'T18-DEL',${day},${supplier},1,${sql.json({invoiceNumber:ref,itemCode:"T18-A",unitCost:"5"})},'{}'),
          (${d.id},3,'T18-DEL',${day},${supplier},1,${sql.json({invoiceNumber:ref,itemCode:"T18-B",unitCost:"15"})},'{}')`;
  const path=`/deliveries/${d.id}?tab=discrepancies&invoice=${invoice.id}`;
  expect(await (await request.get(path,{headers:headers(office.token)})).text()).not.toContain("Reported financial issue summary");
  const review=await request.get(path+"&basis=confirmed",{headers:headers(office.token)});
  expect(review.status()).toBe(200);
  expect(await review.text()).toContain("Reported financial issue summary");
  const response=await request.get(`/api/invoices/${invoice.id}/report?format=xlsx&delivery=${d.id}&basis=confirmed`,{headers:headers(office.token)});
  expect(response.status()).toBe(200);
  const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(await response.body()) as never);
  const meta=new Map<string,string>();
  book.getWorksheet("Summary")!.eachRow(row=>meta.set(String(row.getCell(1).value),String(row.getCell(2).value)));
  expect(meta.get("Reported exception lines")).toBe("2");
  expect(meta.get("Positive difference lines")).toBe("1");
  expect(meta.get("Negative difference lines")).toBe("1");
  expect(Number(meta.get("Positive difference GBP"))).toBe(5);
  expect(Number(meta.get("Negative difference GBP"))).toBe(-5);
  expect(Number(meta.get("Net of comparable lines GBP"))).toBe(0);
  expect(meta.get("Amount not comparable")).toBe("0");
});


test("catalogue proposal records HO result and requires a newer exact shop rescan",async({request})=>{
 const office=await account("catalogue.hayes.fixture","office_manager",4),foreign=await account("catalogue.watford.fixture","office_manager",6);
 const createImport=async(name:string)=>{
  const [r]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
  VALUES(4,${office.id},${name},${createHash("sha256").update(name).digest("hex")},decode('504b','hex'),'{}',1) RETURNING id`;return r.id;
 };
 const source=await createImport("HO-source.xlsx");
 await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
 VALUES(${source},2,'HO-TEST','2026-12-21','HO-SUP',3,'{"barcode":"0012345678910","supplierProductCode":"000HO","productName":"Test new product"}','{}')`;
 const route="/api/delivery-imports/"+source+"/catalogue/2",page="/deliveries/"+source+"/catalogue/2";
 const submit=(token:string,action:string,expected:number,extra:Record<string,string>={})=>request.post(route,{headers:headers(token),maxRedirects:0,multipart:{action,expected:String(expected),note:"Synthetic verified evidence",...extra}});
 const proposal={classification:"genuinely_new",barcode:"0012345678910",description:"Test new product",supplierCode:"000HO",invoiceRef:"000HO-INV",pack:"1",unit:"each",invoiceQuantity:"3",invoiceLineNet:"6",unitCost:"2",vat:"0",department:"Grocery"};
 expect((await submit(foreign.token,"draft",0,proposal)).status()).toBe(403);
 expect((await submit(office.token,"draft",0,proposal)).status()).toBe(303);
 expect((await submit(office.token,"approve",1)).status()).toBe(303);
 expect((await submit(office.token,"ho_confirmed",2,{assignedCode:"000HO1",reference:"HO-TICKET"})).status()).toBe(303);
 expect((await submit(office.token,"download_failed",3,{reference:"DL-FAIL"})).status()).toBe(303);
 expect((await submit(office.token,"downloaded",4,{reference:"DL-OK"})).status()).toBe(303);
 expect((await submit(office.token,"verify_rescan",5)).status()).toBe(409);
 const rescan=await createImport("HO-rescan.xlsx");
 await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
 VALUES(${rescan},2,'HO-TEST','2026-12-21','HO-SUP',3,'{"barcode":"0012345678910","supplierProductCode":"000HO","itemCode":"000HO1","productName":"Test new product"}','{}')`;
 expect((await submit(office.token,"verify_rescan",5)).status()).toBe(303);
 const html=await request.get(page,{headers:headers(office.token)});expect(html.status()).toBe(200);expect(await html.text()).toContain("rescan verified");
 expect((await request.get(page,{headers:headers(foreign.token)})).status()).toBe(404);
 const queue=await request.get("/bookkeeping/catalogue?view=all",{headers:headers(office.token)});expect(queue.status()).toBe(200);expect(await queue.text()).toContain("000HO1");
 const [row]=await sql`SELECT normalised_values->>'itemCode' AS item FROM mrms_delivery.observations WHERE import_id=${source} AND source_row=2`;expect(row.item).toBeNull();
});

test("all 13 delivery tabs preserve the selected invoice context and clear basis on navigation",async({page,request},info)=>{
  const office=await account("ui.context.fixture","office_manager",1);
  const foreign=await account("ui.context.foreign.fixture","office_manager",2);
  const day="2026-12-20", supplier="UI-CONTEXT";
  const [delivery]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
    VALUES(1,${office.id},'synthetic-multiple-invoices.xlsx',repeat('b6',32),decode('504b','hex'),'{}',2) RETURNING id`;
  const invoices: {id:string;ref:string}[]=[];
  for(const [row,ref,code,hash] of [[2,"CTX-001","CTX-ITEM-1","b7"],[3,"CTX-002","CTX-ITEM-2","b8"]] as const){
    const [inv]=await sql`INSERT INTO mrms_invoice.invoices(store_id,imported_by,supplier_ref,invoice_ref,invoice_date,file_name,file_sha256,original_file)
      VALUES(1,${office.id},${supplier},${ref},${day},'synthetic-invoice.xlsx',${hash.repeat(32)},decode('504b','hex')) RETURNING id`;
    invoices.push({id:String(inv.id),ref});
    await sql`INSERT INTO mrms_invoice.lines(invoice_id,source_row,item_code,invoiced_units,net_unit_cost)
      VALUES(${inv.id},2,${code},2,3)`;
    await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
      VALUES(${delivery.id},${row},'CTX-DEL',${day},${supplier},2,${sql.json({invoiceNumber:ref,itemCode:code,unitCost:"3",status:"Open"})},'{}')`;
  }
  await page.context().addCookies([{name:"mrms-local-session",value:office.token,url:origin}]);
  await page.setViewportSize({width:1440,height:1040});
  const path="/deliveries/"+delivery.id, selected=invoices[1];
  expect((await page.goto(path))?.status()).toBe(200);
  await expect(page.getByRole("region",{name:"Invoice context"}).getByText("Choose one invoice",{exact:false})).toBeVisible();
  await page.getByLabel("Change invoice context").selectOption(selected.id);
  await page.getByRole("button",{name:"Set context"}).click();
  await expect(page.getByRole("region",{name:"Invoice context"}).getByRole("link",{name:selected.ref+" · Supplier "+supplier})).toBeVisible();
  const nav=page.getByRole("navigation",{name:"Delivery workspace sections"});
  const labels=["Invoice Overview","Invoice Documents","Discrepancies","Missing Products","Price Changes","New Products","Supplier Corrections","Description Corrections","Shop Evidence","Claims","Credit Notes","Booking","Invoice History"];
  await expect(nav.getByRole("link")).toHaveCount(labels.length);
  for(const label of labels){
    await nav.getByRole("link",{name:label,exact:true}).click();
    await expect(nav.getByRole("link",{name:label,exact:true})).toHaveAttribute("aria-current","page");
    expect(new URL(page.url()).searchParams.get("invoice")).toBe(selected.id);
    await expect(page.getByRole("region",{name:"Invoice context"}).getByRole("link",{name:selected.ref+" · Supplier "+supplier})).toBeVisible();
    await expect(page.getByText("Application error",{exact:false})).toHaveCount(0);
  }
  await page.goto(path+"?tab=discrepancies&invoice="+selected.id+"&basis=confirmed");
  await expect(page.getByRole("grid",{name:"Line comparison"}).getByRole("gridcell",{name:"CTX-ITEM-2",exact:true})).toBeVisible();
  await nav.getByRole("link",{name:"Invoice Documents"}).click();
  await expect(nav.getByRole("link",{name:"Invoice Documents"})).toHaveAttribute("aria-current","page");
  expect(new URL(page.url()).searchParams.get("basis")).toBeNull();
  await nav.getByRole("link",{name:"Discrepancies"}).click();
  await expect(page.getByText("Reported values only.",{exact:false})).toBeVisible();
  await page.screenshot({path:info.outputPath("multiple-invoice-context.png"),animations:"disabled"});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({path:info.outputPath("multiple-invoice-context-mobile.png"),animations:"disabled",fullPage:true});
  expect((await request.get(path+"?tab=history&invoice="+selected.id,{headers:headers(foreign.token)})).status()).toBe(404);
});

test("Invoice Desk separates open checking from closed history and held delivery statuses",async({page,request},info)=>{
  const office=await account("inbox.lifecycle.fixture","office_manager",1);
  const day="2026-12-14", supplier="DESK-LIFECYCLE";
  async function add(name:string,hash:string,rows:Array<[string,string|null]>){
    const [d]=await sql`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count)
      VALUES(1,${office.id},${name},${hash.repeat(32)},decode('504b','hex'),'{}',${rows.length}) RETURNING id`;
    for(const [index,[ref,status]] of rows.entries())await sql`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values)
       VALUES(${d.id},${index+2},${ref},${day},${supplier},1,${sql.json({itemCode:"DESK-ITEM",status,invoiceNumber:"DESK-INVOICE"})},'{}')`;
  }
  await add("desk-initial.xlsx","c1",[["DESK-TO-CLOSE","Open"],["DESK-OPEN","Open"],["DESK-SUSPENDED","Suspended"],["DESK-DELETED","Deleted"],["DESK-UNKNOWN",null],["DESK-MIXED","Closed"],["DESK-MIXED","Open"]]);
  await add("desk-closed.xlsx","c2",[["DESK-TO-CLOSE","Close"]]);
  await page.context().addCookies([{name:"mrms-local-session",value:office.token,url:origin}]);
  await page.setViewportSize({width:1440,height:1040});
  const path="/bookkeeping?day="+day+"&state=all";
  await page.goto(path);
  const grid=page.getByRole("grid",{name:"Delivery invoice inbox"});
  const row=(ref:string)=>grid.getByRole("row").filter({has:page.getByRole("gridcell",{name:ref,exact:true})});
  for(const ref of ["DESK-OPEN","DESK-UNKNOWN","DESK-MIXED"])await expect(row(ref)).toBeVisible();
  for(const ref of ["DESK-TO-CLOSE","DESK-SUSPENDED","DESK-DELETED"])await expect(row(ref)).toHaveCount(0);
  await expect(row("DESK-OPEN").getByText("Open · temporary",{exact:true})).toBeVisible();
  const lifecycleNav=page.getByRole("navigation",{name:"Delivery lifecycle filters"});
  await expect(lifecycleNav.getByRole("link",{name:"Open · temporary (1)",exact:true})).toBeVisible();
  await expect(lifecycleNav.getByRole("link",{name:"Closed · reported (1)",exact:true})).toBeVisible();
  await expect(lifecycleNav.getByRole("link",{name:"Checking queue (3)",exact:true})).toBeVisible();
  await expect(row("DESK-MIXED").getByText("Unknown / mixed",{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("invoice-desk-lifecycle-review.png"),animations:"disabled",fullPage:true});
  await page.getByLabel("Delivery lifecycle",{exact:true}).selectOption("closed");
  await page.getByRole("button",{name:"Show deliveries"}).click();
  await expect(row("DESK-TO-CLOSE")).toBeVisible();
  await expect(row("DESK-OPEN")).toHaveCount(0);
  await expect(row("DESK-TO-CLOSE").getByText("Closed · reported",{exact:true})).toBeVisible();
  await page.getByLabel("Delivery lifecycle",{exact:true}).selectOption("suspended");
  await page.getByRole("button",{name:"Show deliveries"}).click();
  await expect(row("DESK-SUSPENDED")).toBeVisible();
  await expect(row("DESK-SUSPENDED").getByRole("link",{name:"Open invoice drafts"})).toHaveCount(0);
  await page.getByLabel("Delivery lifecycle",{exact:true}).selectOption("deleted");
  await page.getByRole("button",{name:"Show deliveries"}).click();
  await expect(row("DESK-DELETED")).toBeVisible();
  await expect(row("DESK-DELETED").getByRole("link",{name:"Open invoice drafts"})).toHaveCount(0);
  const all=await request.get(path+"&lifecycle=all",{headers:headers(office.token)});
  expect((await all.text()).match(/aria-label="Delivery invoice inbox"[\s\S]*?<\/table>/)?.[0]).toContain("DESK-TO-CLOSE");
  const nav=page.getByRole("navigation",{name:"Main navigation"});
  for(const [label,heading] of [["Invoice closeout","Invoice closeout"],["Supplier claim follow-ups","Supplier claim follow-ups"],["Catalogue & HO work queue","Catalogue and HO work queue"],["Payment Book import","Payment Book import"]] as const){
    await nav.getByRole("link",{name:label,exact:true}).click();
    await expect(page.getByRole("heading",{name:heading,exact:true})).toBeVisible();
    await expect(page.getByText("Application error",{exact:false})).toHaveCount(0);
  }
});
