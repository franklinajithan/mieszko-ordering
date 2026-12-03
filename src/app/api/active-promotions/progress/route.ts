import { guardApi } from "@/lib/auth/access";
import { NextResponse } from 'next/server';
import { db } from '@/db';
import { sql } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

function rowsOf(result: any): any[] {
  return Array.isArray(result) ? result : result.rows ?? [];
}

async function handleGET() {
  try {
    const runs = rowsOf(await db.execute(sql`
      SELECT id, status, started_at, finished_at
      FROM nebula_promotion_runs
      ORDER BY started_at DESC
      LIMIT 1
    `));

    const run = runs[0];

    if (!run) {
      return NextResponse.json({
        run: null,
        shops: []
      });
    }

    const [table] = await db.execute<{ available: boolean }>(sql`
      SELECT to_regclass('public.nebula_promotion_checks') IS NOT NULL AS available
    `);
    if (!table.available) return NextResponse.json({ run, shops: [] });

    const progress = rowsOf(await db.execute(sql`
      SELECT
        store,
        COUNT(*)::int AS checked,
        COUNT(*) FILTER (
          WHERE UPPER(status) = 'SUCCESS'
        )::int AS successful,
        COUNT(*) FILTER (
          WHERE UPPER(status) = 'FAILED'
        )::int AS failed,
        COALESCE(SUM(deal_count), 0)::int AS deals,
        MIN(checked_at) AS first_check,
        MAX(checked_at) AS last_check
      FROM nebula_promotion_checks
      WHERE run_id = ${run.id}
      GROUP BY store
    `));

    const latest = rowsOf(await db.execute(sql`

      WITH latest_checks AS MATERIALIZED (
        SELECT DISTINCT ON (c.store)
          c.store,
          c.item_code,
          c.barcode,
          c.checked_at,
          c.status
        FROM nebula_promotion_checks c
        WHERE c.run_id = ${run.id}
        ORDER BY c.store, c.checked_at DESC
      )
      SELECT
        c.store,
        c.item_code,
        c.barcode,
        c.checked_at,
        c.status,
        (
          SELECT p.name
          FROM store_products s
          JOIN products p ON p.id = s.product_id
          WHERE s.store_product_code::text = c.item_code
          LIMIT 1
        ) AS product_name
      FROM latest_checks c
      ORDER BY c.store

    `));

    const shops = progress.map(p => ({
      ...p,
      latest: latest.find(l => l.store === p.store) ?? null
    }));

    return NextResponse.json({
      run,
      shops,
      refreshedAt: new Date().toISOString()
    }, {
      headers: {
        'Cache-Control': 'no-store'
      }
    });

  } catch (error) {
    console.error('Promotion progress error:', error);

    return NextResponse.json(
      { error: 'Unable to retrieve promotion progress' },
      { status: 500 }
    );
  }
}

export const GET = guardApi(async (_request: Request) => handleGET());
