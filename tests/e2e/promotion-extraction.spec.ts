import { execFileSync } from 'node:child_process';
import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';

const fixture = `
import os, psycopg
from psycopg import ClientCursor
def connect():
    # PGlite's socket bridge shares prepared-statement state with the web fixture.
    return psycopg.connect(os.environ["DATABASE_URL"], autocommit=True, cursor_factory=ClientCursor)
from automation.promotion_extraction.worker import SHOPS, open_run, save_check
config = {name: {"store_id": id} for name, id in zip(SHOPS,(1,7,5,6,3,4,2))}
with connect() as db:
    run = open_run(db, config, False, None)
    assert len(db.execute("SELECT shop FROM promotion_extraction_stores WHERE run_id=%s", (run,)).fetchall())==7
    db.execute("""INSERT INTO promotion_extraction_checks(run_id,shop,item_code,barcode,product_name)
      VALUES (%s,'Hounslow','FIXTURE','00000456','Fixture Product')""", (run,))
    db.execute("UPDATE promotion_extraction_stores SET planned=planned+1 WHERE run_id=%s AND shop='Hounslow'", (run,))
    check = db.execute("SELECT id FROM promotion_extraction_checks WHERE run_id=%s AND item_code='FIXTURE'", (run,)).fetchone()[0]
    db.execute("""INSERT INTO promotion_register (item_code,barcode,product_id,batch_id,payload,updated_at)
      VALUES ('FIXTURE','00000456',1,'fixture','{"name":"Fixture Product","price":"89p","open":true,"start":"2026-01-01","unit":"EACH"}',now()-interval '1 minute')""")
    save_check(db, check, run, "Hounslow", "observed", [("1", "Test Deal", "Buy 1 @ 89 p", "On")], None)
    assert open_run(db, config, False, None)==run
    assert db.execute("SELECT checked FROM promotion_extraction_stores WHERE run_id=%s AND shop='Hounslow'", (run,)).fetchone()[0]==1
print(run)
`;

function python(code: string) {
  return execFileSync('python3', ['-c',code], {
    encoding: 'utf8', env: { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable' },
  }).trim();
}

test('reports seven-store checkpoints, observed offers, exports, verification, calendar and safe retry', async ({ request, page }) => {
  const run = python(fixture);
  const statuses = await request.get('/api/promotion-extraction?view=runs&latest=1');
  expect(statuses.ok(), await statuses.text()).toBeTruthy();
  const current = (await statuses.json()).rows[0];
  expect(current.stores.map((s: {shop:string})=>s.shop)).toEqual(['Hounslow','Streatham','Gravesend','Watford','East Ham','Hayes','Perivale']);
  expect(current.stores[0]).toMatchObject({ checked: 1, observed: 1, deals: 1 });
  expect(current.stores[0].planned).toBeGreaterThan(1);

  const active = await request.get('/api/promotion-extraction?shop=Hounslow');
  expect(active.ok(), await active.text()).toBeTruthy();
  expect((await active.json()).rows[0]).toMatchObject({ item_code: 'FIXTURE', barcode: '00000456', status: 'Active', stale: false });

  const inactive = await request.get('/api/promotion-extraction?shop=Hounslow&status=Inactive');
  expect((await inactive.json()).rows).toHaveLength(0);
  expect((await request.get('/api/promotion-extraction?status=Invalid')).status()).toBe(400);

  const verification = await request.get('/api/promotion-extraction?view=verification&shop=Hounslow');
  expect(verification.ok(), await verification.text()).toBeTruthy();
  expect((await verification.json()).rows.find((r: {item_code:string})=>r.item_code==='FIXTURE').result).toBe('Price verified · start date unconfirmed');

  const verificationExport = await request.get('/api/promotion-extraction?view=verification&shop=Hounslow&format=xlsx');
  expect(verificationExport.ok(), await verificationExport.text()).toBeTruthy();
  const verificationBook = new ExcelJS.Workbook();
  await verificationBook.xlsx.load((await verificationExport.body()) as unknown as Parameters<typeof verificationBook.xlsx.load>[0]);
  expect(verificationBook.getWorksheet('Verification')?.getCell('C2').value).toBe('00000456');
  expect(verificationBook.getWorksheet('Verification')?.getCell('I2').value).toBe('Price verified · start date unconfirmed');

  const day = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/London'}).format(new Date());
  const range = '/api/promotion-extraction?view=observations&from=2026-01-01&date=' + day;
  expect((await request.get(range + '&q=does-not-exist').then(res => res.json())).rows).toHaveLength(0);
  expect((await request.get('/api/promotion-extraction?view=observations&from=2099-01-01&date=' + day)).status()).toBe(400);
  const history = await request.get(range + '&q=00000456&format=xlsx');
  expect(history.ok()).toBeTruthy();
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await history.body()) as unknown as Parameters<typeof book.xlsx.load>[0]);
  expect(book.worksheets).toHaveLength(8);
  expect(book.getWorksheet('Summary')?.getCell('G4').value).toBe(1);
  expect(book.getWorksheet('Summary')?.getCell('E4').value).toBeGreaterThan(1);
  expect(book.getWorksheet('Hounslow')?.getCell('B2').value).toBe('00000456');

  await page.goto('/active-promotions');
  await expect(page.getByRole('heading', { name: 'Live Extraction Progress' })).toBeVisible();
  await page.getByRole('button', { name: 'Promotion observations and Excel export' }).click();
  await expect(page.getByText('Test Deal')).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Perivale progress' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Overall extraction progress' })).toHaveAttribute('value', '1');

  const retry = python(`
import os, psycopg
from psycopg import ClientCursor
def connect():
    # PGlite's socket bridge shares prepared-statement state with the web fixture.
    return psycopg.connect(os.environ["DATABASE_URL"], autocommit=True, cursor_factory=ClientCursor)
from automation.promotion_extraction.worker import SHOPS, open_run, save_check
config = {name: {"store_id": id} for name, id in zip(SHOPS,(1,7,5,6,3,4,2))}
with connect() as db:
    assert open_run(db, config, False, None)==${run}
    failure = db.execute("SELECT id FROM promotion_extraction_checks WHERE run_id=%s AND shop='Hounslow' AND state='pending' ORDER BY id LIMIT 1",(${run},)).fetchone()[0]
    save_check(db, failure, ${run}, "Hounslow", "failed", [], "fixture failure")
    db.execute("UPDATE promotion_extraction_runs SET state='partial' WHERE id=%s",(${run},))
    check_run = open_run(db, config, False, ${run}, shops=("Hounslow",), worker_limit=1)
    assert db.execute("SELECT worker_limit FROM promotion_extraction_runs WHERE id=%s", (check_run,)).fetchone()[0]==1
    assert db.execute("SELECT shop FROM promotion_extraction_stores WHERE run_id=%s", (check_run,)).fetchall()==[("Hounslow",)]
    assert db.execute("SELECT count(*) FROM promotion_extraction_checks WHERE run_id=%s",(check_run,)).fetchone()[0]==1
    assert db.execute("SELECT count(*) FROM promotion_extraction_observations").fetchone()[0]==1
    newer = db.execute("""INSERT INTO promotion_extraction_checks(run_id,shop,item_code,barcode,product_name)
        VALUES (%s,'Hounslow','FIXTURE','00000456','Fixture Product') RETURNING id""", (check_run,)).fetchone()[0]
    save_check(db, newer, check_run, "Hounslow", "unverified", [], "fixture uncertain empty search")
    assert db.execute("SELECT count(*) FROM promotion_extraction_observations").fetchone()[0]==1
print(check_run)
`);
  expect(Number(retry)).toBeGreaterThan(Number(run));
  const failures = await request.get('/api/promotion-extraction?view=checks&run='+run);
  expect((await failures.json()).rows).toEqual([expect.objectContaining({ state: 'failed', error: 'fixture failure' })]);
  const failedExport = await request.get('/api/promotion-extraction?view=checks&run=' + run + '&shop=Hounslow&page=2&format=xlsx');
  expect(failedExport.ok(), await failedExport.text()).toBeTruthy();
  const failedBook = new ExcelJS.Workbook();
  await failedBook.xlsx.load((await failedExport.body()) as unknown as Parameters<typeof failedBook.xlsx.load>[0]);
  expect(failedBook.getWorksheet('Failed and unverified')?.getCell('G2').value).toBe('fixture failure');
  expect((await (await request.get('/api/promotion-extraction?shop=Hounslow')).json()).rows)
    .toEqual([expect.objectContaining({ item_code: 'FIXTURE', status: 'Active', stale: true })]);
});
