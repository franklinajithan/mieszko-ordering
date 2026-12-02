import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';
import type { PromotionRow } from '../../src/lib/promotions/validation';

const draftRow = (changes: Partial<PromotionRow> = {}): PromotionRow => ({
  id: randomUUID(), barcode: '5901234560001', itemCode: '10001', productId: 1,
  name: 'MLEKPOL Milk 1L', brand: '', weight: '', image: '', price: '',
  start: '', end: '', open: false, unit: 'EACH', ...changes,
});

async function picture(colour: string) {
  const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: colour } }).png().toBuffer();
  return 'data:image/png;base64,' + png.toString('base64');
}

test('drafts accept missing fields, retain edits, and reject stale or unsafe changes', async ({ request }) => {
  const id = randomUUID();
  const row = draftRow({ barcode: '000012345', itemCode: undefined });
  const first = await request.post('/api/promotion-posters', { data: { id, rows: [row], revision: null } });
  expect(first.ok(), await first.text()).toBeTruthy();
  const { revision } = await first.json();
  const reopened = await request.get('/api/promotion-posters?batch=' + id);
  expect((await reopened.json()).payload).toEqual([row]);
  const finalise = await request.post('/api/promotion-register/finalise', { data: { id, revision } });
  expect(finalise.status()).toBe(422);
  expect((await finalise.json()).errors).toEqual(expect.arrayContaining([expect.stringContaining('Offer price missing')]));

  const edited = { ...row, price: '89p' };
  const update = await request.post('/api/promotion-posters', { data: { id, rows: [edited], revision } });
  expect(update.ok(), await update.text()).toBeTruthy();
  const retry = await request.post('/api/promotion-posters', { data: { id, rows: [edited], revision } });
  expect(retry.ok()).toBeTruthy();
  expect((await retry.json()).revision).toBe((await update.json()).revision);
  const stale = await request.post('/api/promotion-posters', { data: { id, rows: [row], revision } });
  expect(stale.status()).toBe(409);
  const missingRevision = await request.post('/api/promotion-posters', { data: { id, rows: [row] } });
  expect(missingRevision.status()).toBe(409);
  const invalid = await request.post('/api/promotion-posters', { data: {
    id, rows: [{ ...row, image: 'data:image/png;base64,SGVsbG8=' }],
  } });
  expect(invalid.status()).toBe(400);
  expect((await invalid.json()).error).toContain('Row 1');
});

test('finalisation is concurrent and idempotent, revisions persist, and Excel contains text identifiers', async ({ request }) => {
  const rows = [draftRow({ image: await picture('#148658'), price: '2 FOR £1.00', start: '2026-12-01', end: '2099-12-31' })];
  const id = randomUUID();
  const initial = await request.post('/api/promotion-posters', { data: { id, rows, revision: null } });
  expect(initial.ok(), await initial.text()).toBeTruthy();
  const { revision } = await initial.json();
  const [{ payload }, red] = await Promise.all([
    (await request.get('/api/promotion-posters?batch=' + id)).json(),
    picture('#cc0000'),
  ]);
  expect(payload[0].image).toMatch(/^\/api\/promotion-images\?asset=/);
  const bytesBefore = await (await request.get(payload[0].image)).body();

  const replacement = await request.post('/api/promotion-images', { data: {
    barcode: rows[0].barcode, filename: rows[0].barcode + '.png', image: red, replace: true,
  } });
  expect(replacement.ok(), await replacement.text()).toBeTruthy();
  const imageAfter = await replacement.json();
  expect(imageAfter.image).not.toBe(payload[0].image);
  expect(await (await request.get(payload[0].image)).body()).toEqual(bytesBefore);

  async function finalise(batchId: string, savedRevision: string) {
    const response = await request.post('/api/promotion-register/finalise', { data: { id: batchId, revision: savedRevision } });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  }

  const secondId = randomUUID();
  const second = await request.post('/api/promotion-posters', { data: { id: secondId, rows: payload, revision: null } });
  expect(second.ok(), await second.text()).toBeTruthy();
  const secondRevision = (await second.json()).revision;
  await Promise.all([finalise(id, revision), finalise(secondId, secondRevision)]);
  expect((await finalise(id, revision)).alreadyFinalised).toBeTruthy();
  const list = async () => (await (await request.get('/api/promotion-register?q=10001')).json()).rows;
  const [entry] = await list();
  expect(await list()).toHaveLength(1);
  expect(entry.revision).toBe(1);

  const update = await request.post('/api/promotion-posters', { data: {
    id, revision, rows: [{ ...payload[0], price: '3 FOR £5.00' }],
  } });
  expect(update.ok(), await update.text()).toBeTruthy();
  await finalise(id, (await update.json()).revision);
  const detail = await (await request.get('/api/promotion-register?id=' + entry.id)).json();
  expect(detail.record.revision).toBe(2);
  expect(detail.revisions[0].payload.price).toBe('2 FOR £1.00');

  const exportResponse = await request.get('/api/promotion-register?format=xlsx&q=10001');
  expect(exportResponse.ok()).toBeTruthy();
  const workbook = new ExcelJS.Workbook();
  const bytes = await exportResponse.body();
  await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.getWorksheet('Promotion Register')!;
  expect(sheet.getCell('B2').value).toBe('10001');
  expect(sheet.getCell('C2').value).toBe('5901234560001');
  expect(sheet.getCell('G2').value).toBe('3 FOR £5.00');
  expect(sheet.views[0].state).toBe('frozen');
  expect(sheet.autoFilter).toBeTruthy();
});

test('browser autosaves and reloads an incomplete draft', async ({ page }) => {
  await page.goto('/promotion-posters');
  await page.getByPlaceholder('Barcode or ItemCode').fill('10002');
  await page.getByRole('button', { name: 'Add product' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Last saved' })).toContainText('Saved ·');
  await page.getByRole('textbox', { name: 'price', exact: true }).fill('89p');
  await expect(page.getByRole('status').filter({ hasText: 'Unsaved changes' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Last saved' })).toContainText('Saved ·');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'price', exact: true })).toHaveValue('89p');
  await page.getByRole('button', { name: 'Finalise and Print / PDF' }).first().click();
  await expect(page.getByRole('status').filter({ hasText: 'End date missing' }).first()).toBeVisible();
});

test('handles a 1,200-row draft without creating register entries', async ({ request }) => {
  const id = randomUUID();
  const rows = Array.from({ length: 1200 }, () => draftRow());
  const response = await request.post('/api/promotion-posters', { data: { id, rows, revision: null } });
  expect(response.ok(), await response.text()).toBeTruthy();
  const history = await (await request.get('/api/promotion-posters')).json();
  expect(history.find((row: { id: string }) => row.id === id).count).toBe(1200);
  const register = await (await request.get('/api/promotion-register?batch=' + id)).json();
  expect(register.rows).toHaveLength(0);
});

test('rejects cross-site draft writes', async ({ request }) => {
  const response = await request.post('/api/promotion-posters', {
    headers: { 'Sec-Fetch-Site': 'cross-site' },
    data: { id: randomUUID(), rows: [draftRow()] },
  });
  expect(response.status()).toBe(403);
});

test('searches the catalogue, bulk edits, imports multiple spreadsheets and preserves text barcodes', async ({ page }) => {
  await page.goto('/promotion-posters');
  await page.getByRole('button', { name: 'Search catalogue' }).click();
  await page.getByRole('textbox', { name: 'Search product catalogue' }).fill('yogurt');
  await page.getByRole('checkbox', { name: 'Select Natural Yogurt 200G' }).check();
  await page.getByRole('button', { name: 'Add selected (1)' }).click();
  await page.getByRole('checkbox', { name: 'Select filtered rows' }).check();
  await page.getByLabel('Value', { exact: true }).fill('£2.99 per KG');
  await page.getByRole('button', { name: 'Apply to 1 selected' }).click();
  await expect(page.getByRole('textbox', { name: 'price', exact: true })).toHaveValue('£2.99 per KG');
  await page.getByRole('button', { name: 'Spreadsheet paste' }).click();
  await page.getByLabel('Spreadsheet cells').fill('price\tstart\topen\n2 FOR £1.50\t02/12/2026\tYes');
  await page.getByRole('button', { name: 'Apply pasted rows' }).click();
  await expect(page.getByRole('textbox', { name: 'price', exact: true })).toHaveValue('2 FOR £1.50');


  const sheets = ['0000020001', '0000020002'].map((identifier, i) => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Barcode', 'Brand', 'Unit', 'Weight', 'Name', 'Price', 'Image', 'Period'],
      [identifier, '', 'EACH', '', 'Imported product ' + i, '', '', ''],
    ]));
    return { name: 'promotion-' + i + '.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) };
  });
  await page.getByLabel('Import promotion spreadsheets').setInputFiles(sheets);
  await expect(page.getByRole('status').filter({ hasText: '2 products imported' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '0000020001', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '0000020002', exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Last saved' })).toContainText('Saved ·');
});

test('downloads print-quality PNGs and JPGs from saved posters without registering a reprint', async ({ page, request }) => {
  const id = randomUUID();
  const data = await picture('#278658');
  const response = await request.post('/api/promotion-posters', { data: { id, revision: null, rows: [
    draftRow({ price: '89p', image: data, start: '2026-12-01', open: true }),
    draftRow({ itemCode: '10002', barcode: '5901234560002', productId: 2, name: 'Natural Yogurt 200G',
      price: '£1.25', image: data, start: '2026-12-01', open: true }),
  ] } });
  expect(response.ok(), await response.text()).toBeTruthy();
  const draft = await response.json();
  await page.goto('/promotion-posters?batch=' + id);
  await expect(page.getByRole('checkbox', { name: 'Select row 10001' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Reprint downloads' })).toHaveCount(0);
  const finalised = await request.post('/api/promotion-register/finalise', { data: { id, revision: draft.revision } });
  expect(finalised.ok(), await finalised.text()).toBeTruthy();
  const [before, baseline] = await Promise.all([
    request.get('/api/promotion-register?batch=' + id).then(res => res.json()),
    request.get('/api/promotion-register').then(res => res.json()),
  ]);
  expect(before.rows).toHaveLength(2);
  await page.goto('/promotion-posters?batch=' + id);
  await page.getByRole('checkbox', { name: 'Reprint downloads' }).check();
  await page.getByRole('checkbox', { name: 'Select row 10001' }).check();
  const [png] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Download PNG selected' }).click(),
  ]);
  const actual = sharp((await png.path())!);
  expect(await actual.metadata()).toMatchObject({ width: 3508, height: 2480, format: 'png' });
  const { data: pixel } = await actual.extract({ left: 10, top: 100, width: 1, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  expect(pixel[0]).toBeGreaterThan(120);
  expect(pixel[1]).toBeLessThan(40);
  await page.getByRole('checkbox', { name: 'Select row 10001' }).uncheck();
  const [archive] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'ZIP JPG' }).click(),
  ]);
  const { readFile } = await import('node:fs/promises');
  const zip = await JSZip.loadAsync(await readFile((await archive.path())!));
  const files = Object.values(zip.files);
  expect(files).toHaveLength(2);
  expect(await sharp(await files[0].async('nodebuffer')).metadata()).toMatchObject({ width: 3508, height: 2480, format: 'jpeg' });
  const [pdf] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF', exact: true }).click(),
  ]);
  const document = await PDFDocument.load(await readFile((await pdf.path())!));
  expect(document.getPageCount()).toBe(2);
  expect(document.getPage(0).getWidth()).toBeCloseTo(841.89, 1);
  expect(document.getPage(0).getHeight()).toBeCloseTo(595.28, 1);
  const register = await (await request.get('/api/promotion-register?batch=' + id)).json();
  expect(register.rows).toEqual(before.rows);
  expect((await (await request.get('/api/promotion-register')).json()).rows).toEqual(baseline.rows);
});

test('creates, assigns, aliases and merges brands across barcode aliases', async ({ request }) => {
  async function action(data: object, status = 200) {
    const response = await request.post('/api/promotion-brands', { data });
    expect(response.status(), await response.text()).toBe(status);
    return response.json();
  }
  const brand = await action({ action: 'create', name: ' Example Foods ' });
  const other = await action({ action: 'create', name: 'Example Foods UK' });
  await action({ action: 'create', name: 'example foods' }, 409);
  await action({ action: 'alias', brandId: brand.id, name: 'Example alias' });
  await action({ action: 'assign', brandId: brand.id, productIds: [1, 2] });
  const lookup = async (barcode: string) => (await (await request.get('/api/promotion-posters?barcode=' + barcode)).json());
  expect((await lookup('10001')).brand).toBe('Example Foods');
  expect((await lookup('5901234560002')).brand).toBe('Example Foods');
  await action({ action: 'rename', brandId: brand.id, name: 'Example Food' });
  expect((await lookup('10001')).brand).toBe('Example Food');
  await action({ action: 'merge', sourceId: brand.id, targetId: other.id });
  const suggestions = await (await request.get('/api/promotion-brands?q=Example+alias')).json();
  expect(suggestions.rows).toEqual([{ id: other.id, name: 'Example Foods UK', product_count: 2 }]);
  const selection = await (await request.get('/api/promotion-posters?q=&brand=' + other.id)).json();
  expect(selection.rows.map((row: { productId: number }) => row.productId).sort()).toEqual([1, 2]);
  await action({ action: 'unassign', brandId: other.id, productIds: [1] });
  expect((await lookup('10001')).brand).toBeUndefined();
});

test('dashboard reports actual drafts and register figures', async ({ request }) => {
  const before = await request.get('/api/promotion-dashboard');
  expect(before.ok(), await before.text()).toBeTruthy();
  const previous = await before.json();
  const id = randomUUID();
  const saved = await request.post('/api/promotion-posters', { data: { id, revision: null, rows: [draftRow()] } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const dashboard = await request.get('/api/promotion-dashboard');
  expect(dashboard.ok(), await dashboard.text()).toBeTruthy();
  const actual = await dashboard.json();
  expect(actual.open_drafts).toBe(previous.open_drafts + 1);
  expect(actual.rows_missing_images).toBe(previous.rows_missing_images + 1);
  expect(actual.created_today).toBe(previous.created_today);
  expect(actual.batches[0]).toMatchObject({ id, draft: true, count: 1 });
});

test('Image Library shows missing catalogue images and flags unmatched ZIP uploads', async ({ page, request }) => {
  const missing = await request.get('/api/promotion-posters?q=Corn+Bread&image=missing');
  expect(missing.ok(), await missing.text()).toBeTruthy();
  expect((await missing.json()).rows).toHaveLength(1);
  await page.goto('/product-image-library');
  await page.getByRole('button', { name: 'Search catalogue' }).click();
  await page.getByRole('checkbox', { name: 'Missing images only' }).check();
  await page.getByRole('textbox', { name: 'Search product catalogue' }).fill('Corn Bread');
  await page.getByRole('checkbox', { name: 'Select Corn Bread 400G' }).check();
  await page.getByRole('button', { name: 'Show selected (1)' }).click();
  await expect(page.getByText('Missing image', { exact: true })).toBeVisible();

  const archive = new JSZip();
  const png = Buffer.from((await picture('#f2b900')).split(',')[1], 'base64');
  archive.file('upload/000000999 (1).png', png);
  await page.getByLabel('Upload product images').setInputFiles({
    name: 'images.zip', mimeType: 'application/zip', buffer: await archive.generateAsync({ type: 'nodebuffer' }),
  });
  await expect(page.getByRole('status').filter({ hasText: '1 images saved · 0 existing images skipped · 0 errors' })).toBeVisible();
  await page.getByRole('button', { name: 'Show unmatched uploads' }).click();
  await expect(page.getByText('000000999.webp · No catalogue match')).toBeVisible();
});

test('calendar queries filter by offer dates independently of the register date', async ({ request }) => {
  const id = randomUUID();
  const saved = await request.post('/api/promotion-posters', { data: { id, revision: null, rows: [
    draftRow({ image: await picture('#adce54'), price: '89p', start: '2099-02-01', end: '2099-02-28' }),
  ] } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const { revision } = await saved.json();
  const finalised = await request.post('/api/promotion-register/finalise', { data: { id, revision } });
  expect(finalised.ok(), await finalised.text()).toBeTruthy();
  const period = '&periodStart=2099-02-15&periodEnd=2099-02-28';
  const result = await request.get('/api/promotion-register?batch=' + id + period);
  expect((await result.json()).rows).toHaveLength(1);
  const expiry = await request.get('/api/promotion-register?batch=' + id + '&expiresStart=2099-02-28&expiresEnd=2099-02-28');
  expect((await expiry.json()).rows).toHaveLength(1);
  const later = await request.get('/api/promotion-register?batch=' + id + '&periodStart=2099-03-01&periodEnd=2099-03-07');
  expect((await later.json()).rows).toHaveLength(0);
  const invalid = await request.get('/api/promotion-register?periodStart=2099-02-29&periodEnd=2099-03-07');
  expect(invalid.status()).toBe(400);
});
