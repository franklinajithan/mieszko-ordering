import { guardApi } from "@/lib/auth/access";
import { createHash } from 'node:crypto';
import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { assetPath, batchIdPattern, parseOffer, posterErrors, rowMessage, type PromotionRow } from '@/lib/promotions/validation';
import { PromotionInputError, readPromotionJson, requireSameOrigin } from '@/lib/promotions/server';

const input = z.object({ id: z.string().regex(batchIdPattern), revision: z.string().min(1).max(70) });

async function handlePost(request: Request) {
  try {
    requireSameOrigin(request);
    const parsed = input.safeParse(await readPromotionJson(request, 4096));
    if (!parsed.success) throw new PromotionInputError('Save the batch before finalising');
    const { id, revision } = parsed.data;
    const result = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
      const [saved] = await tx.execute(sql`
        SELECT payload, updated_at::text AS revision FROM promotion_poster_batches WHERE id=${id}
      `);
      if (!saved || saved.revision !== revision) throw new PromotionInputError('Save the latest batch revision first', 409);
      const rows = saved.payload as PromotionRow[];
      if (!rows.length) throw new PromotionInputError('Add products before finalising');
      const errors = rows.flatMap((row, index) => posterErrors(row).map(error => rowMessage(row, index, error)));
      for (const [index, row] of rows.entries()) {
        if (row.image && !assetPath.test(row.image)) errors.push(rowMessage(row, index, 'Save the image before finalising'));
      }
      if (errors.length) return { errors };
      const fingerprint = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
      const [previous] = await tx.execute(sql`
        SELECT fingerprint FROM promotion_batch_finalisations WHERE batch_id=${id}
      `);
      if (previous?.fingerprint === fingerprint) {
        await tx.execute(sql`
          UPDATE promotion_batch_finalisations SET finalised_at=clock_timestamp()
          WHERE batch_id=${id} AND finalised_at < ${revision}::timestamptz
        `);
        return { ok: true, alreadyFinalised: true };
      }
      const keys = JSON.stringify(rows.map((row, index) => ({
        position: index, item_code: row.itemCode?.toUpperCase() || '', barcode: row.barcode,
      })));
      const matches = await tx.execute(sql`
        SELECT DISTINCT k.position, upper(s.store_product_code) AS item_code, p.id AS product_id
        FROM jsonb_to_recordset(${keys}::jsonb) AS k(position integer, item_code text, barcode text)
        JOIN store_products s ON s.is_active AND (
          upper(s.store_product_code) = k.item_code OR
          (k.item_code = '' AND EXISTS (
            SELECT 1 FROM product_barcodes b WHERE b.store_product_id=s.id AND b.barcode=k.barcode
          ))
        )
        JOIN products p ON p.id=s.product_id AND p.is_active
        WHERE (k.barcode='' OR EXISTS (
          SELECT 1 FROM product_barcodes b
          JOIN store_products aliases ON aliases.id=b.store_product_id AND aliases.is_active
          WHERE b.barcode=k.barcode AND aliases.product_id=p.id
        ))
      `);
      const byRow = new Map<number, Record<string, unknown>[]>();
      for (const match of matches) {
        const index = Number(match.position);
        const found = byRow.get(index) ?? [];
        found.push(match);
        byRow.set(index, found);
      }
      const records = new Map<string, { item_code: string; barcode: string; product_id: number; payload: Record<string, unknown> }>();
      for (const [index, row] of rows.entries()) {
        const mapped = byRow.get(index);
        if (mapped?.length !== 1 || (row.productId && Number(mapped[0].product_id) !== row.productId)) {
          errors.push(rowMessage(row, index, 'Product must map to one verified ItemCode'));
          continue;
        }
        const item_code = String(mapped[0].item_code);
        const offer = parseOffer(row.price)!;
        const record = {
          item_code, barcode: row.barcode, product_id: Number(mapped[0].product_id),
          payload: {
            name: row.name.trim(), brand: row.brand.trim(), weight: row.weight.trim(), image: row.image,
            price: offer.label, offer, unit: offer.unit || row.unit,
            start: row.start, end: row.open ? null : row.end, open: row.open,
          },
        };
        const existing = records.get(item_code);
        if (existing && JSON.stringify(existing) !== JSON.stringify(record)) {
          errors.push(rowMessage(row, index, 'Duplicate ItemCode has conflicting poster details'));
        } else records.set(item_code, record);
      }
      if (errors.length) return { errors };
      await tx.execute(sql`
        INSERT INTO promotion_register(item_code, barcode, product_id, batch_id, payload)
        SELECT item_code, barcode, product_id, ${id}, payload
        FROM jsonb_to_recordset(${JSON.stringify([...records.values()])}::jsonb)
          AS records(item_code text, barcode text, product_id integer, payload jsonb)
        ORDER BY item_code
        ON CONFLICT (created_date, item_code) DO UPDATE SET
          barcode=excluded.barcode, product_id=excluded.product_id,
          batch_id=excluded.batch_id, payload=excluded.payload
        WHERE (promotion_register.barcode, promotion_register.product_id, promotion_register.payload)
          IS DISTINCT FROM (excluded.barcode, excluded.product_id, excluded.payload)
      `);
      await tx.execute(sql`
        INSERT INTO promotion_batch_finalisations(batch_id, fingerprint, finalised_at) VALUES (${id}, ${fingerprint}, clock_timestamp())
        ON CONFLICT (batch_id) DO UPDATE SET fingerprint=excluded.fingerprint, finalised_at=clock_timestamp()
      `);
      return { ok: true };
    });
    if (result.errors) return Response.json({ error: result.errors[0], errors: result.errors }, { status: 422 });
    return Response.json(result);
  } catch (error) {
    if (error instanceof PromotionInputError) return Response.json({ error: error.message }, { status: error.status });
    console.error('Promotion finalisation failed', error instanceof Error ? error.name : 'Unknown error');
    return Response.json({ error: 'Unable to finalise the promotion batch' }, { status: 500 });
  }
}

export const POST = guardApi(handlePost);
