import { guardApi } from "@/lib/auth/access";
import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function extractRows(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result;

  if (result && typeof result === 'object' && 'rows' in result) {
    const rows = (result as {rows:unknown}).rows;
    if (Array.isArray(rows)) return rows;
  }

  return [];
}

async function handleGET(req: NextRequest) {
  try {
    const shop = req.nextUrl.searchParams.get('shop') || '';
    const search = req.nextUrl.searchParams.get('search')?.slice(0, 100) || '';

    const rawPage = Number(
      req.nextUrl.searchParams.get('page') || '1'
    );

    const page = Number.isFinite(rawPage)
      ? Math.min(100_000, Math.max(1, Math.floor(rawPage)))
      : 1;

    const limit = 100;
    const offset = (page-1)*limit;
    const term = '%' + search + '%';

    const condition = sql`
      status IN ('ACTIVE','UPCOMING')
      AND (
        until_further_notice = true
        OR (
          start_date <= now()
          AND end_date >= now()
        )
      )
      AND (${shop} = '' OR store = ${shop})
      AND (
        item_code ILIKE ${term}
        OR barcode ILIKE ${term}
        OR COALESCE(product_name,'') ILIKE ${term}
        OR COALESCE(promotion_name,'') ILIKE ${term}
      )
    `;

    const rows = extractRows(await db.execute(sql`
      SELECT *
      FROM nebula_promotion_deals
      WHERE ${condition}
      ORDER BY store,item_code,deal_key
      LIMIT ${limit}
      OFFSET ${offset}
    `));

    const totals = extractRows(await db.execute(sql`
      SELECT count(*)::integer AS total
      FROM nebula_promotion_deals
      WHERE ${condition}
    `));

    const shops = extractRows(await db.execute(sql`
      SELECT DISTINCT store
      FROM nebula_promotion_deals
      ORDER BY store
    `));

    const runs = extractRows(await db.execute(sql`
      SELECT *
      FROM nebula_promotion_runs
      ORDER BY started_at DESC
      LIMIT 10
    `));

    return NextResponse.json({
      rows,
      total:Number(totals[0]?.total || 0),
      shops,
      runs,
      page,
      limit
    });

  } catch(error) {
    console.error('Active promotions:',error);

    return NextResponse.json({
      error:'Unable to load promotion database'
    },{status:500});
  }
}

export const GET = guardApi(handleGET);
