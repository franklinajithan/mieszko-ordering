import { guardApi, disabledOfficeAction } from "@/lib/auth/access";
import { NextResponse } from 'next/server';
import { db } from '@/db';
import { sql } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

function rowsOf(result: any): any[] {
  return Array.isArray(result)
    ? result
    : result.rows ?? [];
}

async function handleGET() {
  try {
    const [table] = await db.execute<{ available: boolean }>(sql`
      SELECT to_regclass('public.nebula_promotion_retry_queue') IS NOT NULL AS available
    `);
    const rows = table.available ? rowsOf(await db.execute(sql`
      SELECT status, COUNT(*)::int AS count
      FROM nebula_promotion_retry_queue
      WHERE run_id = (
        SELECT id
        FROM nebula_promotion_runs
        ORDER BY started_at DESC
        LIMIT 1
      )
      GROUP BY status
    `)) : [];

    const counts: Record<string, number> = {};

    for (const row of rows) {
      counts[row.status] = Number(row.count);
    }

    return NextResponse.json({
      queued: counts.QUEUED || 0,
      running: counts.RUNNING || 0,
      completed: counts.COMPLETED || 0,
      failed: counts.FAILED || 0,
      skipped: counts.SKIPPED || 0
    }, {
      headers: { 'Cache-Control': 'no-store' }
    });

  } catch (error) {
    console.error('Retry status error:', error);

    return NextResponse.json(
      { error: 'Unable to load retry status' },
      { status: 500 }
    );
  }
}


export const GET = guardApi(async (_request: Request) => handleGET());
export const POST = guardApi(disabledOfficeAction);
