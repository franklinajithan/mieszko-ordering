import { guardApi } from "@/lib/auth/access";
import { db } from '@/db';
import { sql } from 'drizzle-orm';

async function handleGet() {
  try {
    const [summary] = await db.execute(sql`
      WITH local_dates AS (
        SELECT (now() AT TIME ZONE 'Europe/London')::date AS today
      )
      SELECT count(*) FILTER (WHERE created_date=today)::int AS created_today,
             count(*) FILTER (WHERE created_date>=date_trunc('week', today::timestamp)::date AND created_date<=today)::int AS created_this_week,
             count(*) FILTER (WHERE payload->>'end'=to_char(today,'YYYY-MM-DD'))::int AS expiring_today,
             count(*) FILTER (WHERE payload->>'end' BETWEEN to_char(today+1,'YYYY-MM-DD') AND to_char(today+3,'YYYY-MM-DD'))::int AS expiring_in_three_days,
             count(*) FILTER (WHERE payload->>'start'>to_char(today,'YYYY-MM-DD'))::int AS upcoming,
             count(*) FILTER (WHERE payload->>'open'='true' AND payload->>'start'<=to_char(today,'YYYY-MM-DD'))::int AS open_ended
      FROM promotion_register CROSS JOIN local_dates
    `);
    const [storage] = await db.execute(sql`SELECT to_regclass('promotion_poster_batches') IS NOT NULL AS exists`);
    if (!storage.exists) return Response.json({ ...summary, open_drafts: 0, rows_missing_images: 0, batches: [] });
    const [drafts] = await db.execute(sql`
      SELECT count(*)::int AS open_drafts,
             coalesce(sum(jsonb_array_length(jsonb_path_query_array(b.payload, '$[*] ? (!exists(@.image) || @.image == "" || @.image == null)'))),0)::int AS rows_missing_images
      FROM promotion_poster_batches b
      LEFT JOIN promotion_batch_finalisations f ON f.batch_id=b.id
      WHERE f.batch_id IS NULL OR b.updated_at>f.finalised_at
    `);
    const batches = await db.execute(sql`
      SELECT b.id, b.updated_at, jsonb_array_length(b.payload) AS count,
             (f.batch_id IS NULL OR b.updated_at>f.finalised_at) AS draft
      FROM promotion_poster_batches b
      LEFT JOIN promotion_batch_finalisations f ON f.batch_id=b.id
      ORDER BY b.updated_at DESC LIMIT 10
    `);
    return Response.json({ ...summary, ...drafts, batches });
  } catch (error) {
    console.error('Promotion dashboard failed', error instanceof Error ? error.name : 'Unknown error');
    return Response.json({ error: 'Unable to load promotion figures' }, { status: 500 });
  }
}

export const GET = guardApi(handleGet);
