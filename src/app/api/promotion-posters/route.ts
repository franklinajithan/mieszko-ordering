import { guardApi } from "@/lib/auth/access";
import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { searchPromotionProducts } from '@/lib/promotions/product-search';
import { assetPath, batchIdPattern, identifier, rowMessage } from '@/lib/promotions/validation';
import {
  decodePromotionImage, insertPromotionImage, promotionAssetUrl,
  PromotionInputError, readPromotionJson, requireSameOrigin, snapshotPromotionImage,
} from '@/lib/promotions/server';

export const runtime = 'nodejs';
async function handleGet(req: NextRequest){
 const query = req.nextUrl.searchParams.get('q');
 if (query !== null) {
   const search = query.trim();
   const page = Number(req.nextUrl.searchParams.get('page') ?? '1');
   const brandId = req.nextUrl.searchParams.get('brand');
   const missingImage = req.nextUrl.searchParams.get('image') === 'missing';
   if (brandId !== null && (!/^\d{1,10}$/.test(brandId) || Number(brandId) < 1 || Number(brandId) > 2_147_483_647)) {
     return NextResponse.json({ error: 'Invalid brand' }, { status: 400 });
   }
   if ((!brandId && !missingImage && search.length < 2) || search.length > 100 || !Number.isSafeInteger(page) || page < 1 || page > 5000) {
     return NextResponse.json({ error: 'Use 2–100 search characters and a valid page' }, { status: 400 });
   }
   try {
     return NextResponse.json(await searchPromotionProducts(search, page, brandId ? Number(brandId) : undefined, missingImage));
   } catch (error) {
     console.error('Promotion product search failed', error instanceof Error ? error.name : 'Unknown error');
     return NextResponse.json({ error: 'Unable to search the product catalogue' }, { status: 500 });
   }
 }
 const b=req.nextUrl.searchParams.get('barcode');
 if(!b) {
 const batch=req.nextUrl.searchParams.get('batch');
 if (batch) {
   const [found] = await db.execute(sql`
     SELECT b.*, b.updated_at::text AS revision,
       EXISTS (SELECT 1 FROM promotion_batch_finalisations f
         WHERE f.batch_id=b.id AND f.finalised_at>=b.updated_at)
       OR EXISTS (SELECT 1 FROM promotion_legacy_reprint_batches legacy
         WHERE legacy.batch_id=b.id AND legacy.saved_revision=b.updated_at) AS "canReprint"
     FROM promotion_poster_batches b WHERE b.id=${batch}
   `);
   if (found) return NextResponse.json(found);
   const [legacy] = await db.execute(sql`
     SELECT id, jsonb_build_array(payload) AS payload, created_at, created_at AS updated_at, true AS "canReprint"
     FROM promotion_poster_records WHERE id=${batch}
   `);
   return legacy ? NextResponse.json(legacy) : NextResponse.json({ error: 'Batch not found' }, { status: 404 });
 }
 return NextResponse.json(await db.execute(sql`SELECT id,created_at,updated_at,jsonb_array_length(payload) AS count FROM promotion_poster_batches UNION ALL SELECT id,created_at,created_at AS updated_at,1 AS count FROM promotion_poster_records WHERE NOT EXISTS (SELECT 1 FROM promotion_poster_batches b WHERE b.id=promotion_poster_records.id) ORDER BY updated_at DESC LIMIT 200`));
 }
 const code=b.trim();
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(code)) return NextResponse.json({error:'Invalid barcode or ItemCode'},{status:400});
 const matches=await db.execute(sql`
 SELECT DISTINCT p.id AS product_id,p.name,s.store_product_code AS item_code
 FROM store_products s JOIN products p ON p.id=s.product_id
 WHERE s.is_active AND p.is_active AND (upper(s.store_product_code)=upper(${code}) OR EXISTS (SELECT 1 FROM product_barcodes x WHERE x.store_product_id=s.id AND x.barcode=${code}))
 ORDER BY p.id,s.store_product_code
 `);
 const ids=[...new Set(matches.map(x=>Number(x.product_id)))];
 if(ids.length>1)return NextResponse.json({error:'Identifier matches multiple products; use a unique barcode'},{status:409});
 if(!ids.length){
 if(!/^\d+$/.test(code))return NextResponse.json({error:'ItemCode not found'},{status:404});
 const saved=await db.execute(sql`SELECT payload FROM promotion_poster_catalog WHERE barcode=${code}`);
 const image=await db.execute(sql`SELECT image FROM promotion_image_library WHERE barcode=${code}`);
 return NextResponse.json({...((saved[0]?.payload||{}) as Record<string,unknown>),barcode:code,image:await snapshotPromotionImage(image[0]?.image||((saved[0]?.payload||{}) as Record<string,unknown>).image)});
 }
 const productId=ids[0];
 const aliases=await db.execute(sql`
 SELECT b.barcode,max(b.created_at) AS added FROM product_barcodes b JOIN store_products s ON s.id=b.store_product_id
 WHERE s.product_id=${productId} AND s.is_active GROUP BY b.barcode ORDER BY added DESC,b.barcode
 `);
 const barcodes=aliases.map(x=>String(x.barcode)).filter(x=>/^\d+$/.test(x));
 const barcode=barcodes.includes(code)?code:barcodes[0];
 if(!barcode)return NextResponse.json({error:'Product has no usable barcode'},{status:422});
 const itemCodes = [...new Set(matches.map(match => String(match.item_code).toUpperCase()))];
 const itemCode = itemCodes.includes(code.toUpperCase()) ? code.toUpperCase() : itemCodes[0];
 if (itemCodes.length > 1 && !itemCodes.includes(code.toUpperCase())) {
   return NextResponse.json({ error: 'Barcode has multiple ItemCodes. Choose the correct alias in the catalogue.' }, { status: 409 });
 }
 const keys=[...new Set([barcode,itemCode,...barcodes])];
 const metadata = await db.execute(sql`
   SELECT k.code, c.payload - 'image' AS details,
          coalesce(nullif(l.image, ''), c.payload->>'image') AS image
   FROM unnest(ARRAY[${sql.join(keys.map(key => sql`${key}`), sql`, `)}]::text[]) WITH ORDINALITY k(code, position)
   LEFT JOIN promotion_poster_catalog c ON c.barcode=k.code
   LEFT JOIN promotion_image_library l ON l.barcode=k.code
   ORDER BY k.position
 `);
 const [brand] = await db.execute(sql`
   SELECT n.name FROM promotion_product_brands pb JOIN promotion_brand_names n ON n.brand_id=pb.brand_id AND n.canonical
   WHERE pb.product_id=${productId}
 `);
 const details: Record<string, unknown> = { brand: brand?.name };
 let image = '', imageCode = '';
 for (const entry of metadata) {
   const payload = (entry.details || {}) as Record<string, unknown>;
   if (!details.brand && payload.brand) details.brand = payload.brand;
   if (!details.unit && payload.unit) details.unit = payload.unit;
   if (!details.weight && payload.weight) details.weight = payload.weight;
   if (!image && entry.image) {
     image = await snapshotPromotionImage(entry.image);
     if (image) imageCode = String(entry.code);
   }
 }
 return NextResponse.json({...details,name:matches[0].name,barcode,itemCode,productId,image,imageCode,barcodes});
}

const draftRow = z.object({
  id: z.string().regex(batchIdPattern),
  barcode: z.string().max(100).refine(value => !value || identifier.test(value), 'Invalid barcode or PLU'),
  itemCode: z.string().max(100).refine(value => !value || identifier.test(value), 'Invalid ItemCode').optional(),
  productId: z.number().int().positive().safe().optional(),
  imageCode: z.string().regex(identifier).optional().or(z.literal('')),
  name: z.string().max(500),
  brand: z.string().max(200),
  weight: z.string().max(100),
  price: z.string().max(100),
  start: z.string().max(40),
  end: z.string().max(40),
  open: z.boolean(),
  unit: z.string().max(40),
  image: z.string().max(3_000_000),
  created: z.string().max(100).optional(),
  sourceFile: z.string().max(300).optional(),
  importedAt: z.string().max(100).optional(),
  importWarnings: z.array(z.string().max(500)).max(30).optional(),
  originalPeriod: z.string().max(500).optional(),
});
const draftBody = z.object({
  id: z.string().regex(batchIdPattern),
  revision: z.string().max(70).nullable().optional(),
  rows: z.array(z.unknown()).max(1500),
});

async function handlePost(req: NextRequest) {
  try {
    requireSameOrigin(req);
    const parsed = draftBody.safeParse(await readPromotionJson(req, 16 * 1024 * 1024));
    if (!parsed.success) throw new PromotionInputError('Provide a valid batch ID and at most 1,500 rows');
    const { id, revision, rows } = parsed.data;
    const errors: string[] = [];
    const ids = new Set<string>();
    const references = new Map<string, number>();
    const uploads = new Map<string, Awaited<ReturnType<typeof decodePromotionImage>>>();
    const replacedImages: Record<string, string> = {};
    const payload: z.infer<typeof draftRow>[] = [];
    for (const [index, raw] of rows.entries()) {
      const result = draftRow.safeParse(raw);
      if (!result.success) {
        const issue = result.error.issues[0];
        errors.push('Row ' + (index + 1) + ': ' + issue.path.join('.') + ' — ' + issue.message);
        continue;
      }
      const row = result.data;
      if (ids.has(row.id)) errors.push(rowMessage(row, index, 'Duplicate row ID'));
      ids.add(row.id);
      const reference = row.image.match(assetPath);
      if (reference) references.set(reference[1], index);
      else if (row.image) {
        try {
          let asset = uploads.get(row.image);
          if (!asset) {
            asset = await decodePromotionImage(row.image);
            uploads.set(row.image, asset);
          }
          row.image = promotionAssetUrl(asset.digest);
          replacedImages[row.id] = row.image;
        } catch (error) {
          if (!(error instanceof PromotionInputError)) throw error;
          errors.push(rowMessage(row, index, error.message));
        }
      }
      payload.push(row);
    }
    if (errors.length) return NextResponse.json({ error: errors[0], errors }, { status: 400 });
    const serialized = JSON.stringify(payload);
    const savedRevision = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
      const [current] = await tx.execute(sql`
        SELECT updated_at::text AS revision, payload = ${serialized}::jsonb AS identical
        FROM promotion_poster_batches WHERE id=${id}
      `);
      if (current?.identical) return String(current.revision);
      if ((current?.revision ?? null) !== (revision ?? null)) {
        throw new PromotionInputError('This batch changed elsewhere. Open the latest saved copy from History before retrying.', 409);
      }
      if (references.size) {
        const found = await tx.execute(sql`
          SELECT digest FROM promotion_image_assets
          WHERE digest IN (${sql.join([...references.keys()].map(digest => sql`${digest}`), sql`, `)})
        `);
        for (const { digest } of found) references.delete(String(digest));
        const missing = references.values().next().value;
        if (missing !== undefined) throw new PromotionInputError(rowMessage(payload[missing], missing, 'Image reference not found'));
      }
      for (const asset of uploads.values()) await insertPromotionImage(tx, asset);
      const [saved] = await tx.execute(sql`
        INSERT INTO promotion_poster_batches(id,payload,created_at)
        VALUES (${id},${serialized}::jsonb,COALESCE((SELECT created_at FROM promotion_poster_records WHERE id=${id}),now()))
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=clock_timestamp()
        RETURNING updated_at::text AS revision
      `);
      return String(saved.revision);
    });
    return NextResponse.json({ ok: true, id, revision: savedRevision, replacedImages });
  } catch (error) {
    if (error instanceof PromotionInputError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Promotion draft save failed', error instanceof Error ? error.name : 'Unknown error');
    return NextResponse.json({ error: 'Unable to save the batch. Retry Save Data.' }, { status: 500 });
  }
}

export const GET = guardApi(handleGet);

export const POST = guardApi(handlePost);
