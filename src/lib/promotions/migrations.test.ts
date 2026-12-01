import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('applies promotion migrations twice and preserves legacy rows and archived revisions', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      CREATE TABLE products (id integer PRIMARY KEY);
      CREATE TABLE promotion_poster_batches (id text PRIMARY KEY, payload jsonb);
      INSERT INTO promotion_poster_batches VALUES ('legacy', '[{"barcode":"0000123"}]');
      CREATE TABLE promotion_image_library (barcode text PRIMARY KEY, image text NOT NULL);
      INSERT INTO promotion_image_library VALUES ('0000123', 'original image');
    `);
    const names = ['drafts', 'image-assets', 'register', 'brands', 'extraction', 'image-rollback'];
    const migrations = await Promise.all(names.map(name =>
      readFile('migrations/manual/2026-12-01-promotion-' + name + '.sql', 'utf8')));
    for (const migration of migrations) await db.exec(migration);
    await db.exec(`
      INSERT INTO promotion_register (created_date,item_code,barcode,product_id,batch_id,payload)
      VALUES ('2026-06-30','M0001','0000123',1,'batch','{"price":"£1.00"}');
      UPDATE promotion_register SET payload='{"price":"89p"}' WHERE item_code='M0001';
    `);
    for (const migration of migrations) await db.exec(migration);
    expect((await db.query('SELECT image FROM promotion_image_library')).rows).toEqual([{ image: 'original image' }]);
    expect((await db.query('SELECT payload FROM promotion_poster_batches')).rows[0]).toEqual({ payload: [{ barcode: '0000123' }] });
    expect((await db.query('SELECT revision, payload FROM promotion_register_revisions')).rows).toEqual([
      { revision: 1, payload: { price: '£1.00' } },
    ]);
    const digest = 'a'.repeat(64);
    const reference = '/api/promotion-images?asset=' + digest;
    await db.query("INSERT INTO promotion_image_assets(digest,mime,bytes) VALUES ($1,'image/webp',decode('aabb','hex'))", [digest]);
    await db.query("INSERT INTO promotion_image_library(barcode,image) VALUES ('00099',$1)", [reference]);
    await db.query("INSERT INTO promotion_poster_batches VALUES ('modern',$1::jsonb)",
      [JSON.stringify([{ image: reference }, { image: 'legacy value' }])]);
    await db.exec('SELECT promotion_materialise_legacy_images()');
    await db.exec('SELECT promotion_materialise_legacy_images()');
    expect((await db.query("SELECT image FROM promotion_image_library WHERE barcode='00099'")).rows)
      .toEqual([{ image: 'data:image/webp;base64,qrs=' }]);
    expect((await db.query("SELECT payload FROM promotion_poster_batches WHERE id='modern'")).rows)
      .toEqual([{ payload: [{ image: 'data:image/webp;base64,qrs=' }, { image: 'legacy value' }] }]);
    expect((await db.query('SELECT digest FROM promotion_image_assets')).rows).toEqual([{ digest }]);
    await db.query("INSERT INTO promotion_image_library(barcode,image) VALUES ('missing',$1)", ['/api/promotion-images?asset=' + 'b'.repeat(64)]);
    await expect(db.exec('SELECT promotion_materialise_legacy_images()')).rejects.toThrow('Missing promotion image bytes');
    const boundary = await db.query(`
      SELECT
        ((timestamptz '2026-06-30 23:00:00+00' AT TIME ZONE 'Europe/London')::date)::text AS summer,
        ((timestamptz '2026-12-01 23:00:00+00' AT TIME ZONE 'Europe/London')::date)::text AS winter
    `);
    expect(boundary.rows).toEqual([{ summer: '2026-07-01', winter: '2026-12-01' }]);
  } finally {
    await db.close();
  }
}, 15000);
