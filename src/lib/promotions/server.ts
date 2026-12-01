import 'server-only';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { db, type Database } from '@/db';
import { isSameOriginSubmission } from '@/lib/api/same-origin';
import { sql } from 'drizzle-orm';
import { assetPath, imageData } from './validation';

type QueryExecutor = Pick<Database, 'execute'>;

export class PromotionInputError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export async function readPromotionJson(request: Request, limit: number): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > limit) {
    throw new PromotionInputError('Upload exceeds the request limit', 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new PromotionInputError('Request body missing');
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new PromotionInputError('Upload exceeds the request limit', 413);
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    if (error instanceof PromotionInputError) throw error;
    throw new PromotionInputError('Invalid JSON request');
  } finally {
    reader.releaseLock();
  }
}

export function requireSameOrigin(request: Request) {
  if (!isSameOriginSubmission(request) || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new PromotionInputError('Cross-site request rejected', 403);
  }
}

export async function decodePromotionImage(image: string) {
  const match = image.length <= 3_000_000 && image.match(imageData);
  if (!match) throw new PromotionInputError('Invalid image format or size');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.toString('base64').replace(/=+$/, '') !== match[2].replace(/=+$/, '')) {
    throw new PromotionInputError('Invalid image encoding');
  }
  try {
    const input = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning' });
    const metadata = await input.metadata();
    if (metadata.format !== match[1] || (metadata.pages ?? 1) > 1) throw new Error();
    const output = await input.rotate().webp({ quality: 90 })
      .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .toBuffer();
    return { digest: createHash('sha256').update(output).digest('hex'), bytes: output, mime: 'image/webp' };
  } catch {
    throw new PromotionInputError('Image content is invalid or exceeds supported dimensions');
  }
}

export async function insertPromotionImage(executor: QueryExecutor, asset: Awaited<ReturnType<typeof decodePromotionImage>>) {
  await executor.execute(sql`
    INSERT INTO promotion_image_assets (digest, mime, bytes)
    VALUES (${asset.digest}, ${asset.mime}, ${asset.bytes}) ON CONFLICT (digest) DO NOTHING
  `);
}

export function promotionAssetUrl(digest: string) {
  return '/api/promotion-images?asset=' + digest;
}

export async function snapshotPromotionImage(image: unknown) {
  if (typeof image !== 'string' || !image || assetPath.test(image)) return typeof image === 'string' ? image : '';
  try {
    const asset = await decodePromotionImage(image);
    await insertPromotionImage(db, asset);
    return promotionAssetUrl(asset.digest);
  } catch (error) {
    if (error instanceof PromotionInputError) return '';
    throw error;
  }
}

let legacyTables: Promise<void> | undefined;

export function ensureLegacyPromotionTables() {
  legacyTables ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('mieszko-promotion-storage', 0))`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS promotion_poster_batches (
      id text PRIMARY KEY, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS promotion_poster_records (
      id text PRIMARY KEY, barcode text NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS promotion_image_library (
      barcode text PRIMARY KEY, filename text NOT NULL, image text NOT NULL,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
    )`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS promotion_poster_catalog (barcode text PRIMARY KEY, payload jsonb NOT NULL)`);
  }).catch(error => {
    legacyTables = undefined;
    throw error;
  });
  return legacyTables;
}
