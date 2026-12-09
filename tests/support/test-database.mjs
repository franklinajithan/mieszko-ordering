// Disposable in-memory PostgreSQL. Never reads DATABASE_URL or office credentials.
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const isolated = process.env.MRMS_TEST_AUTOMATION === "1";
const folder = isolated ? await mkdtemp(join(tmpdir(), 'mrms-automation-test-')) : undefined;
const bootstrap = await PGlite.create(folder);
if (isolated) {
  await bootstrap.exec('CREATE DATABASE mieszko_mrms_v2');
  await bootstrap.close();
}
const db = isolated ? await PGlite.create(folder, { database: 'mieszko_mrms_v2' }) : bootstrap;
await db.exec(await readFile('schema.sql','utf8'));
for (const name of ['2026-10-15-data-import-runs.sql','2026-10-15-book-stock-staging.sql','2026-10-15-order-stock-options.sql','2026-10-16-supplier-orders-and-manual-quantities.sql','2026-10-16-integration-corrections.sql','2026-10-16-office-operations.sql','2026-10-16-crm-store-settings.sql','2026-10-20-unmatched-products.sql','2026-10-20-partial-crm-imports.sql','2026-12-01-promotion-drafts.sql','2026-12-01-promotion-image-assets.sql','2026-12-01-promotion-register.sql','2026-12-01-promotion-brands.sql','2026-12-01-promotion-extraction.sql','2026-12-01-promotion-image-rollback.sql']) await db.exec(await readFile(`migrations/manual/${name}`,'utf8'));
await db.exec(await readFile('migrations/manual/2026-12-03-mrms-identity.sql','utf8'));
await db.exec(await readFile('migrations/manual/2026-12-03-mrms-store-authorization.sql','utf8'));
await db.exec(await readFile('migrations/manual/2026-12-03-mrms-delivery-import.sql','utf8'));
await db.exec(await readFile('migrations/manual/2026-12-03-mrms-purchase-history.sql','utf8'));
await db.exec(await readFile('migrations/manual/2026-12-03-mrms-delivery-quality.sql','utf8'));
await db.exec(await readFile('migrations/manual/2026-12-03-mrms-invoices.sql','utf8'));
await db.exec(await readFile('migrations/manual/2026-12-03-mrms-invoice-reviews.sql','utf8'));
const hardening = await readFile('migrations/manual/2026-12-03-mrms-authentication-hardening.sql','utf8');
await db.exec(hardening);
await db.exec(hardening);
const office = await readFile('migrations/manual/2026-12-03-mrms-office-compatibility.sql','utf8');
await db.exec(office);
await db.exec(office);
await db.exec(await readFile('migrations/manual/2026-12-09-mrms-promotion-control.sql','utf8'));
await db.exec(await readFile('migrations/manual/2026-12-09-mrms-schedules.sql','utf8'));
await db.exec(await readFile('tests/fixtures/seven-stores.sql','utf8'));
const server=new PGLiteSocketServer({db,host:'127.0.0.1',port:55432,maxConnections:20});
await server.start();
console.log('DISPOSABLE_TEST_DATABASE_READY 127.0.0.1:55432');
async function close(){await server.stop();await db.close();if (folder) await rm(folder,{recursive:true,force:true});process.exit(0);}
process.on('SIGTERM',close);process.on('SIGINT',close);
