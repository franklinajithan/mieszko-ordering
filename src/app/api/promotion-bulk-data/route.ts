import { guardApi } from "@/lib/auth/access";
import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

async function handleGET() {
  const rows = await db.execute(sql`
    SELECT import_id, source_file,
           count(*)::integer AS total,
           min(created_at) AS created_at
    FROM promotion_bulk_data
    GROUP BY import_id, source_file
    ORDER BY min(created_at) DESC
    LIMIT 100
  `);

  return NextResponse.json(rows);
}

async function handlePOST(req: NextRequest) {
  try {
    const body = await req.json();

    if (
      typeof body.importId !== 'string' ||
      typeof body.filename !== 'string' ||
      !Array.isArray(body.rows) ||
      body.rows.length > 50
    ) {
      return NextResponse.json(
        {error:'Invalid import batch'},
        {status:400}
      );
    }

      await db.transaction(async tx => {
      for (const row of body.rows) {
        if (!Number.isInteger(row.rowNumber) ||
            row.rowNumber < 1 ||
            !Array.isArray(row.raw)) {
          throw Error('Invalid row structure');
        }

        await tx.execute(sql`
          INSERT INTO promotion_bulk_data (
            import_id,
            row_number,
            barcode,
            source_file,
            payload
          )
          VALUES (
            ${body.importId},
            ${row.rowNumber},
            ${String(row.barcode || '')},
            ${body.filename},
            ${JSON.stringify(row)}::jsonb
          )
          ON CONFLICT (import_id, row_number)
          DO UPDATE SET
            payload = excluded.payload,
            barcode = excluded.barcode,
            updated_at = now()
        `);
      }
    });

    return NextResponse.json({
      ok:true,
      saved:body.rows.length
    });

  } catch (error) {
    console.error('Promotion bulk import:', error);

    return NextResponse.json(
      {error:'Database import failed'},
      {status:500}
    );
  }
}

export const GET = guardApi(async (_request: Request) => handleGET());

export const POST = guardApi(handlePOST);
