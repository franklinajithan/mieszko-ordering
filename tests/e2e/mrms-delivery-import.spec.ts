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

async function workbook(store: string, delivery = "00012") {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Fixture");
  sheet.addRow(["Delivery", "Date", "Shop", "Supplier", "Quantity", "Barcode", "ItemCode", "Vendor code", "Unit cost", "Case size"]);
  sheet.addRow([delivery, "2026-11-30", store, "0004", "3.2500", "0000000123", "000321", "00073", "1.235600", "12"]);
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
  await expect(page.getByRole("cell", { name: "0000000123" })).toBeVisible();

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
  for (const token of [otherStore, deliveryOnly]) {
    const hidden = await request.get(url, { headers: { cookie: `mrms-local-session=${token}` } });
    expect(hidden.status()).toBe(404);
  }

  const deniedDetails = await request.get(`/deliveries/${saved.id}`, { headers: { cookie: `mrms-local-session=${otherStore}` } });
  expect(deniedDetails.status()).toBe(404);
  const otherHistory = await request.get("/deliveries", { headers: { cookie: `mrms-local-session=${otherStore}` } });
  expect(await otherHistory.text()).not.toContain("fixture.xlsx");
  await page.goto("/purchase-history");
  await page.getByLabel("Identifier type").selectOption("barcode");
  await page.getByLabel("Product identifier").fill("0000000123");
  await page.getByRole("button", { name: "Search history" }).click();
  await expect(page.getByRole("cell", { name: "1.235600", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "0004", exact: true })).toBeVisible();
  const purchaseQuery = "/purchase-history?kind=supplier&code=00073";
  const otherPurchases = await request.get(purchaseQuery, { headers: { cookie: `mrms-local-session=${otherStore}` } });
  expect(await otherPurchases.text()).toContain("No purchase observations match this identifier");
  const deliveryPurchases = await request.get(purchaseQuery, { headers: { cookie: `mrms-local-session=${deliveryOnly}` } });
  expect(deliveryPurchases.status()).toBe(404);
  const [{ count }] = await sql`SELECT count(*)::int AS count FROM mrms_delivery.imports`;
  expect(count).toBe(1);

  await page.goto("/deliveries");
  await page.getByLabel("Store", { exact: true }).selectOption("1");
  const mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  await page.getByLabel("XLSX workbook").setInputFiles([
    { name: "repeat.xlsx", mimeType, buffer: bytes },
    { name: "second.xlsx", mimeType, buffer: await workbook("Hounslow", "00013") },
    { name: "wrong-store.xlsx", mimeType, buffer: await workbook("Another store", "00014") },
  ]);
  await page.getByLabel("Column mapping").fill(mapping);
  await page.getByRole("button", { name: "Import workbook" }).click();
  await expect(page.getByRole("status")).toHaveText("1 imported · 1 already imported · 1 failed");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("does not match the selected store");
  const [{ total }] = await sql`SELECT count(*)::int AS total FROM mrms_delivery.imports`;
  expect(total).toBe(2);
});
