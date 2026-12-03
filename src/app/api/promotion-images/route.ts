import { guardApi } from "@/lib/auth/access";
import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { assetPath, identifier } from '@/lib/promotions/validation';
import {
  decodePromotionImage, insertPromotionImage, promotionAssetUrl, PromotionInputError,
  readPromotionJson, requireSameOrigin, snapshotPromotionImage,
} from '@/lib/promotions/server';

async function handleGet(req: NextRequest) {
  try {
    const digest = req.nextUrl.searchParams.get('asset');
    if (digest !== null) {
      if (!/^[a-f0-9]{64}$/.test(digest)) return new Response(null, { status: 400 });
      const [asset] = await db.execute(sql`SELECT bytes, mime FROM promotion_image_assets WHERE digest=${digest}`);
      if (!asset || !Buffer.isBuffer(asset.bytes)) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(asset.bytes), {
        headers: {
          'Content-Type': String(asset.mime),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, max-age=31536000, immutable',
        },
      });
    }
    if (req.nextUrl.searchParams.get('unmatched') === '1') {
      const page = Number(req.nextUrl.searchParams.get('page') ?? 1);
      if (!Number.isInteger(page) || page < 1 || page > 5000) throw new PromotionInputError('Invalid page');
      const rows = await db.execute(sql`
        SELECT l.barcode, l.filename, l.updated_at,
          CASE WHEN l.image ~ '^/api/promotion-images[?]asset=[a-f0-9]{64}$' THEN l.image END AS image,
          m.matches
        FROM promotion_image_library l
        JOIN LATERAL (
          SELECT count(DISTINCT p.id)::int AS matches
          FROM store_products s JOIN products p ON p.id=s.product_id AND p.is_active
          WHERE s.is_active AND (upper(s.store_product_code)=upper(l.barcode) OR EXISTS (
            SELECT 1 FROM product_barcodes b WHERE b.store_product_id=s.id AND b.barcode=l.barcode
          ))
        ) m ON m.matches<>1
        ORDER BY l.updated_at DESC NULLS LAST, l.barcode
        LIMIT 51 OFFSET ${(page - 1) * 50}
      `);
      return NextResponse.json({ hasNext: rows.length > 50, rows: rows.slice(0, 50).map(row => ({
        ...row, image: typeof row.image === 'string' && assetPath.test(row.image)
          ? row.image : '/api/promotion-images?preview=' + encodeURIComponent(String(row.barcode)),
      })) });
    }
    const preview = req.nextUrl.searchParams.get('preview');
    const code = preview ?? req.nextUrl.searchParams.get('barcode') ?? '';
    if (!identifier.test(code)) throw new PromotionInputError('Invalid image identifier');
    const [entry] = await db.execute(sql`SELECT image FROM promotion_image_library WHERE barcode=${code}`);
    const [legacy] = preview && !entry?.image ? await db.execute(sql`
      SELECT payload->>'image' AS image FROM promotion_poster_catalog WHERE barcode=${code}
    `) : [];
    const image = await snapshotPromotionImage(entry?.image || legacy?.image);
    if (preview !== null) return image
      ? new Response(null, { status: 307, headers: { Location: image } })
      : new Response(null, { status: 404 });
    return NextResponse.json(entry ? { image } : null);
  } catch (error) {
    return imageError(error);
  }
}

async function handlePost(req: NextRequest) {
  try {
    requireSameOrigin(req);
    const body = await readPromotionJson(req, 3_010_000);
    if (!body || typeof body !== 'object') throw new PromotionInputError('Invalid image upload');
    const { barcode, filename, image, replace } = body as Record<string, unknown>;
    if (typeof barcode !== 'string' || !identifier.test(barcode) || typeof image !== 'string' ||
        typeof filename !== 'string' || !/^[a-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(filename) ||
        filename.split('.')[0] !== barcode) throw new PromotionInputError('Invalid image or filename');
    const asset = await decodePromotionImage(image);
    const url = await db.transaction(async tx => {
      await insertPromotionImage(tx, asset);
      const snapshot = promotionAssetUrl(asset.digest);
      const [written] = await tx.execute(sql`
        INSERT INTO promotion_image_library(barcode,filename,image)
        VALUES(${barcode},${filename},${snapshot})
        ON CONFLICT(barcode) ${replace === true
          ? sql`DO UPDATE SET image=excluded.image,filename=excluded.filename,updated_at=now()`
          : sql`DO NOTHING`}
        RETURNING image
      `);
      return written ? snapshot : null;
    });
    return NextResponse.json({ ok: true, image: url });
  } catch (error) {
    return imageError(error);
  }
}

function imageError(error: unknown) {
  if (error instanceof PromotionInputError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error('Promotion image operation failed', error instanceof Error ? error.name : 'Unknown error');
  return NextResponse.json({ error: 'Image library unavailable' }, { status: 500 });
}

export const GET = guardApi(handleGet);

export const POST = guardApi(handlePost);
