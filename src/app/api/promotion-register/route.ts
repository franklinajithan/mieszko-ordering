import { guardApi } from "@/lib/auth/access";
import ExcelJS from 'exceljs';
import { PassThrough, Readable } from 'node:stream';
import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { batchIdPattern, validDate } from '@/lib/promotions/validation';
import { PromotionInputError } from '@/lib/promotions/server';

const status = sql`CASE
  WHEN payload->>'start' > to_char(now() AT TIME ZONE 'Europe/London', 'YYYY-MM-DD') THEN 'Upcoming'
  WHEN payload->>'end' < to_char(now() AT TIME ZONE 'Europe/London', 'YYYY-MM-DD') THEN 'Expired'
  ELSE 'Active'
END`;

async function handleGet(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const id = params.get('id');
    if (id !== null) {
      if (!/^\d{1,18}$/.test(id)) throw new PromotionInputError('Invalid register ID');
      const [record] = await db.execute(sql`SELECT id::text, item_code, barcode, batch_id, payload, revision, created_at, updated_at FROM promotion_register WHERE id=${id}`);
      if (!record) return Response.json({ error: 'Register entry not found' }, { status: 404 });
      const revisions = await db.execute(sql`
        SELECT revision, batch_id, barcode, payload, archived_at
        FROM promotion_register_revisions WHERE register_id=${id}
        ORDER BY revision DESC
      `);
      return Response.json({ record, revisions });
    }
    const filter = [sql`true`];
    const start = params.get('start') || '';
    const end = params.get('end') || '';
    if ((start && !validDate(start)) || (end && !validDate(end)) || (start && end && start > end)) {
      throw new PromotionInputError('Invalid date range');
    }
    if (start) filter.push(sql`created_date>=${start}::date`);
    if (end) filter.push(sql`created_date<=${end}::date`);
    const periodStart = params.get('periodStart');
    const periodEnd = params.get('periodEnd');
    const expiresStart = params.get('expiresStart');
    const expiresEnd = params.get('expiresEnd');
    for (const [from, to] of [[periodStart, periodEnd], [expiresStart, expiresEnd]]) {
      if ((from !== null || to !== null) && (!from || !to || !validDate(from) || !validDate(to) || from > to)) {
        throw new PromotionInputError('Invalid offer period');
      }
    }
    if (periodStart && periodEnd) {
      filter.push(sql`payload->>'start'<=${periodEnd} AND
        (payload->>'open'='true' OR payload->>'end'>=${periodStart})`);
    }
    if (expiresStart && expiresEnd) {
      filter.push(sql`payload->>'end' BETWEEN ${expiresStart} AND ${expiresEnd} AND payload->>'open'='false'`);
    }
    if (params.get('open') === 'true') filter.push(sql`payload->>'open'='true'`);
    const brand = params.get('brand')?.trim();
    if (brand) filter.push(sql`lower(payload->>'brand')=lower(${brand.slice(0, 200)})`);
    const batch = params.get('batch')?.trim();
    if (batch) {
      if (!batchIdPattern.test(batch)) throw new PromotionInputError('Invalid batch ID');
      filter.push(sql`batch_id=${batch}`);
    }
    const state = params.get('status');
    if (state) {
      if (!['Active', 'Upcoming', 'Expired'].includes(state)) throw new PromotionInputError('Invalid promotion status');
      filter.push(sql`${status}=${state}`);
    }
    const query = params.get('q')?.trim().slice(0, 100);
    if (query) {
      const text = query.replace(/[\\%_]/g, '\\$&');
      filter.push(sql`(item_code ILIKE ${text+'%'} OR barcode ILIKE ${text+'%'} OR payload->>'name' ILIKE ${'%'+text+'%'})`);
    }
    const where = sql.join(filter, sql` AND `);
    const columns = sql`id::text, to_char(created_date,'YYYY-MM-DD') AS created_date, created_at, updated_at,
      item_code, barcode, batch_id, revision, payload - 'image' AS payload, ${status} AS status`;
    if (params.get('format') === 'xlsx') {
      const data = new PassThrough();
      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: data, useStyles: true });
      const sheet = workbook.addWorksheet('Promotion Register', { views: [{ state: 'frozen', ySplit: 1 }] });
      sheet.columns = [
        ['Created date', 15], ['ItemCode', 18], ['Barcode', 20], ['Product name', 45], ['Brand', 20],
        ['Weight', 12], ['Offer', 18], ['Unit', 10], ['Start date', 15], ['End date', 15],
        ['Open-ended', 14], ['Status', 15], ['Batch ID', 38], ['Revision', 10],
      ].map(([header, width]) => ({ header: String(header), width: Number(width) }));
      for (const col of [1, 9, 10]) sheet.getColumn(col).numFmt = 'dd/mm/yyyy';
      for (const col of [2, 3]) sheet.getColumn(col).numFmt = '@';
      sheet.getRow(1).font = { bold: true };
      sheet.getRow(1).commit();
      const [boundary] = await db.execute(sql`SELECT coalesce(max(id), 0)::text AS max FROM promotion_register`);
      void (async () => {
        let last = '0';
        let count = 1;
        while (!request.signal.aborted && !data.destroyed) {
          const rows = await db.execute(sql`
            SELECT ${columns} FROM promotion_register
            WHERE ${where} AND id > ${last}::bigint AND id <= ${String(boundary.max)}::bigint
            ORDER BY promotion_register.id LIMIT 500
          `);
          for (const row of rows) {
            const p = row.payload as Record<string, unknown>;
            const date = (value: unknown) => typeof value === 'string' ? new Date(value + 'T00:00:00Z') : null;
            sheet.addRow([
              date(row.created_date), String(row.item_code), String(row.barcode), p.name, p.brand, p.weight,
              p.price, p.unit, date(p.start), date(p.end), p.open ? 'Yes' : 'No', row.status, row.batch_id, row.revision,
            ]).commit();
            count++;
          }
          if (rows.length < 500) break;
          last = String(rows.at(-1)!.id);
        }
        sheet.autoFilter = 'A1:N' + count;
        await workbook.commit();
      })().catch(error => data.destroy(error instanceof Error ? error : new Error('Promotion export failed')));
      return new Response(Readable.toWeb(data) as ReadableStream, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="Promotion_Register' + (start ? '_' + start : '') + (end ? '_' + end : '') + '.xlsx"',
          'Cache-Control': 'no-store',
        },
      });
    }
    const page = Number(params.get('page') ?? '1');
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw new PromotionInputError('Invalid page');
    const sort = params.get('sort');
    const order = sort === 'oldest' ? sql`created_date ASC, promotion_register.id ASC`
      : sort === 'item' ? sql`item_code ASC, created_date DESC, promotion_register.id DESC`
      : sort === 'start' ? sql`payload->>'start' ASC, promotion_register.id ASC`
      : sql`created_date DESC, promotion_register.id DESC`;
    const rows = await db.execute(sql`
      SELECT ${columns} FROM promotion_register
      WHERE ${where} ORDER BY ${order} LIMIT 51 OFFSET ${(page - 1) * 50}
    `);
    return Response.json({ rows: rows.slice(0, 50), hasNext: rows.length > 50 });
  } catch (error) {
    if (error instanceof PromotionInputError) return Response.json({ error: error.message }, { status: error.status });
    console.error('Promotion register read failed', error instanceof Error ? error.name : 'Unknown error');
    return Response.json({ error: 'Unable to read the promotion register' }, { status: 500 });
  }
}

export const GET = guardApi(handleGet);
