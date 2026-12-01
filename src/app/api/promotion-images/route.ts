import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { identifier } from '@/lib/promotions/validation';
import {
  decodePromotionImage, insertPromotionImage, promotionAssetUrl, PromotionInputError,
  readPromotionJson, requireSameOrigin, snapshotPromotionImage,
} from '@/lib/promotions/server';

async function init() {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS promotion_image_library (
    barcode text PRIMARY KEY, filename text NOT NULL, image text NOT NULL,
    created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
  )`);
}

export async function GET(req: NextRequest) {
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
    const preview = req.nextUrl.searchParams.get('preview');
    const code = preview ?? req.nextUrl.searchParams.get('barcode') ?? '';
    if (!identifier.test(code)) throw new PromotionInputError('Invalid image identifier');
    await init();
    const [entry] = await db.execute(sql`SELECT image FROM promotion_image_library WHERE barcode=${code}`);
    const [legacy] = preview && !entry ? await db.execute(sql`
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

export async function POST(req: NextRequest) {
  try {
    requireSameOrigin(req);
    const body = await readPromotionJson(req, 3_010_000);
    if (!body || typeof body !== 'object') throw new PromotionInputError('Invalid image upload');
    const { barcode, filename, image, replace } = body as Record<string, unknown>;
    if (typeof barcode !== 'string' || !identifier.test(barcode) || typeof image !== 'string' ||
        typeof filename !== 'string' || !/^[a-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(filename) ||
        filename.split('.')[0] !== barcode) throw new PromotionInputError('Invalid image or filename');
    const asset = await decodePromotionImage(image);
    await init();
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
