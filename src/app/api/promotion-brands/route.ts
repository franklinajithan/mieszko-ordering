import { guardApi } from "@/lib/auth/access";
import { db } from '@/db';
import { sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { PromotionInputError, readPromotionJson, requireSameOrigin } from '@/lib/promotions/server';

const positiveId = z.number().int().min(1).max(2_147_483_647);
const label = z.string().trim().min(1).max(200);
const products = z.array(positiveId).min(1).max(1500);
const actions = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), name: label }),
  z.object({ action: z.literal('rename'), brandId: positiveId, name: label }),
  z.object({ action: z.literal('alias'), brandId: positiveId, name: label }),
  z.object({ action: z.literal('assign'), brandId: positiveId, productIds: products }),
  z.object({ action: z.literal('unassign'), brandId: positiveId, productIds: products }),
  z.object({ action: z.literal('merge'), sourceId: positiveId, targetId: positiveId }),
]);

function errorResponse(error: unknown) {
  if (error instanceof PromotionInputError) return Response.json({ error: error.message }, { status: error.status });
  console.error('Promotion brands operation failed', error instanceof Error ? error.name : 'Unknown error');
  return Response.json({ error: 'Unable to process brands' }, { status: 500 });
}

async function handleGet(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const term = (params.get('q') || '').trim().slice(0, 100).replace(/[\\%_]/g, '\\$&');
    const page = Number(params.get('page') ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new PromotionInputError('Invalid page');
    const selected = positiveId.safeParse(Number(params.get('brand')));
    if (params.has('brand') && !selected.success) throw new PromotionInputError('Invalid brand ID');
    const matching = '%' + term + '%';
    if (!selected.success) {
      const rows = await db.execute(sql`
        SELECT n.brand_id AS id, n.name,
          (SELECT count(*)::int FROM promotion_product_brands pb WHERE pb.brand_id=n.brand_id) AS product_count
        FROM promotion_brand_names n
        WHERE n.canonical AND EXISTS (
          SELECT 1 FROM promotion_brand_names searchable
          WHERE searchable.brand_id=n.brand_id AND searchable.name ILIKE ${matching}
        )
        ORDER BY n.name,n.brand_id LIMIT 51 OFFSET ${(page - 1) * 50}
      `);
      return Response.json({ rows: rows.slice(0, 50), hasNext: rows.length > 50 });
    }
    const id = selected.data;
    const [brand] = await db.execute(sql`
      SELECT name, (SELECT array_agg(a.name ORDER BY a.name) FROM promotion_brand_names a
        WHERE a.brand_id=${id} AND NOT a.canonical) AS aliases
      FROM promotion_brand_names WHERE brand_id=${id} AND canonical
    `);
    if (!brand) throw new PromotionInputError('Brand not found', 404);
    const columns = sql`p.id, p.name, coalesce(a.codes, '') AS item_codes, coalesce(a.barcodes, '') AS barcodes`;
    const from = sql`
      FROM promotion_product_brands pb
      JOIN products p ON p.id=pb.product_id
      LEFT JOIN LATERAL (
        SELECT string_agg(DISTINCT s.store_product_code, ', ' ORDER BY s.store_product_code) AS codes,
               string_agg(DISTINCT b.barcode, ', ' ORDER BY b.barcode) AS barcodes
        FROM store_products s LEFT JOIN product_barcodes b ON b.store_product_id=s.id
        WHERE s.product_id=p.id AND s.is_active
      ) a ON true
      WHERE pb.brand_id=${id}
    `;
    if (params.get('format') === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Brand Products', { views: [{ state: 'frozen', ySplit: 1 }] });
      sheet.columns = [
        { header: 'Product name', width: 45 }, { header: 'ItemCodes', width: 25 },
        { header: 'Barcodes / PLUs', width: 30 }, { header: 'Brand', width: 20 },
      ];
      sheet.getRow(1).font = { bold: true };
      for (const number of [2, 3]) sheet.getColumn(number).numFmt = '@';
      let last = 0;
      while (true) {
        const rows = await db.execute(sql`SELECT ${columns} ${from} AND p.id>${last} ORDER BY p.id LIMIT 500`);
        for (const row of rows) sheet.addRow([row.name, row.item_codes, row.barcodes, brand.name]);
        if (rows.length < 500 || request.signal.aborted) break;
        last = Number(rows.at(-1)!.id);
      }
      sheet.autoFilter = 'A1:D' + sheet.rowCount;
      return new Response(new Uint8Array(await workbook.xlsx.writeBuffer()), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="Promotion_Brand_' + id + '.xlsx"',
          'Cache-Control': 'no-store',
        },
      });
    }
    const rows = await db.execute(sql`SELECT ${columns} ${from}
      AND (p.name ILIKE ${matching} OR a.codes ILIKE ${matching} OR a.barcodes ILIKE ${matching})
      ORDER BY p.name,p.id LIMIT 51 OFFSET ${(page - 1) * 50}
    `);
    return Response.json({ brand, rows: rows.slice(0, 50), hasNext: rows.length > 50 });
  } catch (error) { return errorResponse(error); }
}

async function handlePost(request: Request) {
  try {
    requireSameOrigin(request);
    const parsed = actions.safeParse(await readPromotionJson(request, 32 * 1024));
    if (!parsed.success) throw new PromotionInputError('Invalid brand action');
    const action = parsed.data;
    const result = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('mieszko-promotion-brand-writes', 0))`);
      async function ensureBrand(id: number) {
        const [brand] = await tx.execute(sql`SELECT id FROM promotion_brands WHERE id=${id}`);
        if (!brand) throw new PromotionInputError('Brand not found', 404);
      }
      if (action.action === 'merge') {
        if (action.sourceId === action.targetId) throw new PromotionInputError('Choose two different brands');
        await ensureBrand(action.sourceId);
        await ensureBrand(action.targetId);
        await tx.execute(sql`UPDATE promotion_product_brands SET brand_id=${action.targetId} WHERE brand_id=${action.sourceId}`);
        await tx.execute(sql`UPDATE promotion_brand_names SET canonical=false, brand_id=${action.targetId} WHERE brand_id=${action.sourceId}`);
        await tx.execute(sql`DELETE FROM promotion_brands WHERE id=${action.sourceId}`);
        return { ok: true, id: action.targetId };
      }
      if (action.action === 'assign' || action.action === 'unassign') {
        await ensureBrand(action.brandId);
        const ids = [...new Set(action.productIds)];
        const list = sql.join(ids.map(id => sql`${id}`), sql`, `);
        if (action.action === 'unassign') {
          await tx.execute(sql`DELETE FROM promotion_product_brands WHERE brand_id=${action.brandId} AND product_id IN (${list})`);
        } else {
          const found = await tx.execute(sql`SELECT id FROM products WHERE id IN (${list}) AND is_active`);
          if (found.length !== ids.length) throw new PromotionInputError('One or more products are unavailable');
          await tx.execute(sql`INSERT INTO promotion_product_brands(product_id, brand_id)
            SELECT id, ${action.brandId} FROM products WHERE id IN (${list}) ORDER BY id
            ON CONFLICT(product_id) DO UPDATE SET brand_id=excluded.brand_id,assigned_at=clock_timestamp()
            WHERE promotion_product_brands.brand_id<>excluded.brand_id`);
        }
        return { ok: true, id: action.brandId };
      }
      const [existing] = await tx.execute(sql`
        SELECT id, brand_id, canonical FROM promotion_brand_names WHERE lower(name)=lower(${action.name})
      `);
      if (action.action === 'create') {
        if (existing) throw new PromotionInputError('A brand or alias with this name already exists', 409);
        const [brand] = await tx.execute(sql`INSERT INTO promotion_brands DEFAULT VALUES RETURNING id`);
        await tx.execute(sql`INSERT INTO promotion_brand_names(brand_id, name, canonical) VALUES (${brand.id}, ${action.name}, true)`);
        return { ok: true, id: brand.id };
      }
      await ensureBrand(action.brandId);
      if (existing && Number(existing.brand_id) !== action.brandId) {
        throw new PromotionInputError('A different brand already uses this name', 409);
      }
      if (action.action === 'alias') {
        if (!existing) await tx.execute(sql`INSERT INTO promotion_brand_names(brand_id, name) VALUES (${action.brandId}, ${action.name})`);
      } else if (existing?.canonical) {
        await tx.execute(sql`UPDATE promotion_brand_names SET name=${action.name} WHERE id=${existing.id}`);
      } else {
        await tx.execute(sql`UPDATE promotion_brand_names SET canonical=false WHERE brand_id=${action.brandId} AND canonical`);
        if (existing) await tx.execute(sql`UPDATE promotion_brand_names SET name=${action.name},canonical=true WHERE id=${existing.id}`);
        else await tx.execute(sql`INSERT INTO promotion_brand_names(brand_id, name, canonical) VALUES (${action.brandId}, ${action.name}, true)`);
      }
      return { ok: true, id: action.brandId };
    });
    return Response.json(result);
  } catch (error) { return errorResponse(error); }
}

export const GET = guardApi(handleGet);

export const POST = guardApi(handlePost);
