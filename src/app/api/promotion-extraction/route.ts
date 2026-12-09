import { guardApi } from "@/lib/auth/access";
import path from "node:path";
import { z } from "zod";
import { launchAutomationWorker, mrmsAutomationEnabled } from "@/lib/mrms-automation";
import ExcelJS from 'exceljs';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { validDate } from '@/lib/promotions/validation';
import { parseOffer } from '@/lib/promotions/validation';

const observedStatuses = ['Active', 'Upcoming', 'Expired', 'Inactive', 'Review', 'all'];
const shops = ['Hounslow','Streatham','Gravesend','Watford','East Ham','Hayes','Perivale'];

async function handleGet(request: Request) {
  const params = new URL(request.url).searchParams;
  const view = params.get('view') || 'active';
  const shop = params.get('shop') || '';
  const date = params.get('date') || '';
  const from = params.get('from') || '';
  const query = (params.get('q') || '').trim().toLowerCase();
  if ((from && (view !== 'observations' || !validDate(from) || (date && from > date))) ||
      (query && (!['active', 'observations'].includes(view) || query.length > 100))) {
    return Response.json({ error: 'Invalid search or observation date range' }, { status: 400 });
  }
  const run = params.get('run') || '';
  const page = Number(params.get('page') || '1');
  const state = params.get('status') || (view === 'active' ? 'Active' : 'all');
  if ((shop && !shops.includes(shop)) || (date && !validDate(date)) || (run && !/^\d{1,18}$/.test(run)) ||
      !observedStatuses.includes(state) || !Number.isInteger(page) || page < 1 || page > 10000 ||
      !['active','observations','runs','checks','verification'].includes(view)) {
    return Response.json({ error: 'Invalid report filters' }, { status: 400 });
  }
  try {
    if (view === 'runs') {
      const runs = await db.execute(sql`
        WITH recent AS (
          SELECT * FROM promotion_extraction_runs
          WHERE ${run ? sql`id=${run}::bigint` : sql`true`} ORDER BY id DESC LIMIT ${params.get('latest') === '1' ? 1 : 20}
        )
        SELECT r.id::text,r.retry_of::text,r.worker_limit,r.trigger_type,r.state,r.started_at,r.finished_at,r.heartbeat_at,
          COALESCE((to_jsonb(r)->>'stop_requested')::boolean,false) AS stop_requested,
          (SELECT jsonb_agg(to_jsonb(progress) ORDER BY progress.position) FROM (
            SELECT s.shop,s.position,s.state,s.started_at,s.heartbeat_at,s.planned,s.checked,s.observed,s.failed,s.unverified,s.deals,
              last_check.item_code,last_check.barcode,last_check.product_name,last_check.error
            FROM promotion_extraction_stores s
            LEFT JOIN LATERAL (
              SELECT item_code,barcode,product_name,error FROM promotion_extraction_checks
              WHERE run_id=s.run_id AND shop=s.shop AND checked_at IS NOT NULL ORDER BY checked_at DESC,id DESC LIMIT 1
            ) last_check ON true
            WHERE s.run_id=r.id
          ) progress) AS stores
        FROM recent r ORDER BY r.id DESC
      `);
      return Response.json({ rows: runs, automationEnabled: mrmsAutomationEnabled("promotion-worker") });
    }
    if (view === 'checks') {
      if (!run) return Response.json({ error: 'Choose an extraction run' }, { status: 400 });
      const exportChecks = params.get('format') === 'xlsx';
      const rows = await db.execute(sql`
        SELECT shop,item_code,barcode,product_name,state,checked_at,error,attempts FROM promotion_extraction_checks
        WHERE run_id=${run}::bigint AND state IN ('failed','unverified') AND ${shop ? sql`shop=${shop}` : sql`true`}
        ORDER BY id LIMIT ${exportChecks ? 25001 : 51} OFFSET ${exportChecks ? 0 : (page - 1) * 50}
      `);
      if (exportChecks) {
        if (rows.length > 25000) return Response.json({ error: 'Choose a shop with at most 25,000 checks for this export' }, { status: 413 });
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Failed and unverified', { views: [{ state: 'frozen', ySplit: 1 }] });
        sheet.columns = [
          ['Shop', 'shop', 18], ['ItemCode', 'item_code', 16], ['Barcode', 'barcode', 22],
          ['Product', 'product_name', 42], ['Result', 'state', 16], ['Checked (UTC)', 'checked_at', 28],
          ['Error', 'error', 54], ['Attempts', 'attempts', 12],
        ].map(([header, key, width]) => ({ header: String(header), key: String(key), width: Number(width) }));
        for (const column of ['item_code', 'barcode']) sheet.getColumn(column).numFmt = '@';
        for (const row of rows) {
          sheet.addRow({ ...row, item_code: String(row.item_code), barcode: String(row.barcode),
            checked_at: row.checked_at ? new Date(String(row.checked_at)).toISOString() : '' });
        }
        sheet.autoFilter = 'A1:H' + sheet.rowCount;
        return new Response(new Uint8Array(await workbook.xlsx.writeBuffer()), {
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': 'attachment; filename="Promotion_Extraction_Checks_' + run + '.xlsx"',
            'Cache-Control': 'no-store',
          },
        });
      }
      return paged(rows);
    }
    if (view === 'verification') {
      if (!shop) return Response.json({ error: 'Choose a shop to verify against' }, { status: 400 });
      const exportVerification = params.get('format') === 'xlsx';
      const rows = await db.execute(sql`
        SELECT r.id::text,r.item_code,r.barcode,r.payload-'image' AS expected,c.state,c.checked_at,
          CASE WHEN c.checked_at<r.updated_at OR c.checked_at<now()-interval '2 days' THEN true ELSE false END AS stale,
          (SELECT jsonb_agg(jsonb_build_object('offer',o.offer,'activation',o.activation,'kind',o.activation_kind,
              'start',to_char(o.starts_at AT TIME ZONE 'Europe/London','YYYY-MM-DD'),
              'end',to_char(o.ends_at AT TIME ZONE 'Europe/London','YYYY-MM-DD')))
            FROM promotion_extraction_observations o WHERE o.check_id=c.id) AS deals
        FROM promotion_register r
        LEFT JOIN LATERAL (
          SELECT * FROM promotion_extraction_checks WHERE shop=${shop} AND item_code=r.item_code
            AND barcode=r.barcode AND checked_at IS NOT NULL ORDER BY checked_at DESC,id DESC LIMIT 1
        ) c ON true
        WHERE ${date ? sql`r.created_date=${date}::date` : sql`r.created_date=(now() AT TIME ZONE 'Europe/London')::date`}
        ORDER BY r.id DESC LIMIT ${exportVerification ? 25001 : 51} OFFSET ${exportVerification ? 0 : (page - 1) * 50}
      `);
      if (!exportVerification) return paged(rows.map(row => ({ ...row, result: compare(row) })));
      if (rows.length > 25000) return Response.json({ error: 'This verification report exceeds 25,000 entries' }, { status: 413 });
      const book = new ExcelJS.Workbook();
      const sheet = book.addWorksheet('Verification', { views: [{ state: 'frozen', ySplit: 1 }] });
      sheet.columns = [
        ['Shop', 18], ['ItemCode', 18], ['Barcode', 22], ['Product', 42], ['Expected offer', 24],
        ['Expected dates', 32], ['Observed offers and dates', 66], ['Checked (UTC)', 28], ['Result', 32],
      ].map(([header, width]) => ({ header: String(header), width: Number(width) }));
      for (const row of rows) {
        const expected = row.expected as { name?: string; price?: string; start?: string; end?: string; open?: boolean };
        const deals = (row.deals ?? []) as { offer: string; activation: string; start?: string; end?: string }[];
        sheet.addRow([shop, String(row.item_code), String(row.barcode), expected.name, expected.price,
          [expected.start, expected.open ? 'Open-ended' : expected.end].filter(Boolean).join(' / '),
          deals.map(deal => [deal.offer, deal.activation, deal.start, deal.end].filter(Boolean).join(' · ')).join('; '),
          row.checked_at ? new Date(String(row.checked_at)).toISOString() : '', compare(row),
        ]);
      }
      sheet.autoFilter = 'A1:I' + sheet.rowCount;
      return new Response(new Uint8Array(await book.xlsx.writeBuffer()), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="Promotion_Verification_' + shop.replaceAll(' ', '_') + '_' + (date || 'today') + '.xlsx"',
          'Cache-Control': 'no-store',
        },
      });
    }
    const at = date ? sql`least(now(), ((${date}::date+1)::timestamp AT TIME ZONE 'Europe/London') - interval '1 microsecond')` : sql`now()`;
    const firstDay = from || date;
    const dayStart = firstDay ? sql`(${firstDay}::date::timestamp AT TIME ZONE 'Europe/London')` : sql`'-infinity'::timestamptz`;
    const records = sql`
      SELECT c.shop,c.item_code,c.barcode,c.product_name,o.id,o.name,o.offer,o.activation,o.observed_at,
        CASE WHEN o.activation_kind='off' THEN 'Inactive' WHEN o.activation_kind='unknown' THEN 'Review'
          WHEN o.starts_at>${at} THEN 'Upcoming' WHEN o.ends_at + interval '1 minute'<=${at} THEN 'Expired'
          ELSE 'Active' END AS status,
        coalesce(o.observed_at < ${at}-interval '2 days' OR c.checked_at < (
          SELECT max(newer.checked_at) FROM promotion_extraction_checks newer
          WHERE newer.shop=c.shop AND newer.item_code=c.item_code AND newer.barcode=c.barcode AND newer.checked_at<=${at}
        ),false) AS stale,
        c.run_id::text
      FROM promotion_extraction_observations o JOIN promotion_extraction_checks c ON c.id=o.check_id
      WHERE o.observed_at<=${at} AND ${shop ? sql`c.shop=${shop}` : sql`true`}
      ${view === 'observations' ? sql`AND o.observed_at>=${dayStart}` : sql`
        AND NOT EXISTS (
          SELECT 1 FROM promotion_extraction_checks nc JOIN promotion_extraction_observations no ON no.check_id=nc.id
          WHERE nc.shop=c.shop AND nc.item_code=c.item_code AND nc.barcode=c.barcode AND no.deal_key=o.deal_key
            AND no.observed_at<=${at} AND (no.observed_at,no.id)>(o.observed_at,o.id)
        )`}
    `;
    const outcomes = sql`WHERE ${state === 'all' ? sql`true` : sql`status=${state}`}
      ${query ? sql`AND (strpos(lower(item_code),${query})>0 OR strpos(lower(barcode),${query})>0
        OR strpos(lower(product_name),${query})>0)` : sql``}`;
    if (params.get('format') === 'xlsx') {
      // Bound the in-memory workbook and reject oversized exports explicitly.
      const rows = await db.execute(sql`SELECT * FROM (${records}) report ${outcomes} ORDER BY shop,observed_at DESC,id DESC LIMIT 25001`);
      if (rows.length > 25000) return Response.json({ error: 'Choose a shop or a narrower observation date for this export' }, { status: 413 });
      const book = new ExcelJS.Workbook();
      const summary = book.addWorksheet('Summary');
      summary.addRow(['Report', view, 'London report date', from ? from + ' to ' + (date || 'today') : date || 'Latest', 'Product search', query]);
      summary.addRow(['Only stored observations are included. Stale records need a new check.']);
      const coverage = await db.execute(sql`
        WITH latest AS (
          SELECT id FROM promotion_extraction_runs WHERE started_at<=${at} ORDER BY started_at DESC,id DESC LIMIT 1
        )
        SELECT s.shop, s.run_id::text AS run_id, s.planned,
          count(c.id)::int AS checked,
          count(c.id) FILTER (WHERE c.state='observed')::int AS observed,
          count(c.id) FILTER (WHERE c.state='failed')::int AS failed,
          count(c.id) FILTER (WHERE c.state='unverified')::int AS unverified
        FROM latest r JOIN promotion_extraction_stores s ON s.run_id=r.id
        LEFT JOIN promotion_extraction_checks c
          ON c.run_id=s.run_id AND c.shop=s.shop AND c.checked_at<=${at}
        WHERE ${shop ? sql`s.shop=${shop}` : sql`true`}
        GROUP BY s.shop,s.run_id,s.planned
      `);
      const coverageByShop = new Map(coverage.map(row => [row.shop, row]));
      summary.addRow(['Shop','Rows','Stale rows','Coverage run','Planned checks','Checked','Observed','Failed','Unverified']);
      for (const name of shop ? [shop] : shops) {
        const matches = rows.filter(row=>row.shop===name);
        const counts = coverageByShop.get(name);
        summary.addRow([name, matches.length, matches.filter(row => row.stale).length,
          counts?.run_id ?? 'No run recorded', counts?.planned, counts?.checked, counts?.observed, counts?.failed, counts?.unverified]);
        const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
        const columns = ['item_code','barcode','product_name','name','offer','activation','status','stale','observed_at','run_id'];
        sheet.columns = columns.map(key => ({ header: key.replaceAll('_',' '), width: 24, key }));
        sheet.getColumn('barcode').numFmt = '@';
        for (const row of matches) sheet.addRow({ ...row, barcode: String(row.barcode), observed_at: new Date(String(row.observed_at)).toISOString() });
        sheet.autoFilter = 'A1:J' + sheet.rowCount;
      }
      summary.columns.forEach(column => { column.width = 22; });
      return new Response(new Uint8Array(await book.xlsx.writeBuffer()), {
        headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="Nebula_' + view + '_' + (date || 'latest') + '.xlsx"' },
      });
    }
    return paged(await db.execute(sql`
      SELECT * FROM (${records}) report ${outcomes} ORDER BY observed_at DESC,id DESC
      LIMIT 51 OFFSET ${(page - 1) * 50}
    `));
  } catch (error) {
    console.error('Promotion extraction report failed', error instanceof Error ? error.name : 'Unknown error');
    return Response.json({ error: 'Unable to load promotion results' }, { status: 500 });
  }
}

function paged(rows: Record<string, unknown>[]) {
  return Response.json({ rows: rows.slice(0, 50), hasNext: rows.length > 50 });
}

function compare(row: Record<string, unknown>) {
  if (!row.checked_at) return 'Awaiting verification';
  if (row.stale) return 'Stale verification';
  if (row.state !== 'observed') return 'Search unverified';
  const expected = row.expected as { price: string; start: string; end: string; open: boolean; unit: string };
  const offer = parseOffer(expected.price);
  const deals = (row.deals || []) as { offer: string; kind: string; start: string; end: string }[];
  if (deals.length !== 1 || deals[0].kind === 'unknown') return 'Review observed deals';
  const [deal] = deals;
  if (deal.kind === 'off') return 'Observed inactive';
  const parsed = deal.offer.match(/^Buy\s+(\d+)\s*@\s*(.+)$/i);
  const actual = parsed ? parseOffer(parsed[1] === '1' ? parsed[2] : parsed[1] + ' FOR ' + parsed[2]) : null;
  if (!offer || !actual || (expected.unit === 'KG' || offer.unit)) return 'Review offer';
  if (actual.quantity !== offer.quantity || actual.amountPence !== offer.amountPence) return 'Incorrect price';
  if (deal.kind === 'on') return expected.open ? 'Price verified · start date unconfirmed' : 'Incorrect period';
  return !expected.open && deal.start === expected.start && deal.end === expected.end ? 'Verified dates and price' : 'Incorrect period';
}

export const GET = guardApi(handleGet);

const extractionShops = z.array(z.enum(["Hounslow", "Streatham", "Gravesend", "Watford", "East Ham", "Hayes", "Perivale"]))
  .min(1).max(7).refine(stores => new Set(stores).size === stores.length);
const workerCount = z.number().int().min(1).max(7);
const extractionCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), shops: extractionShops, workers: workerCount }),
  z.object({ action: z.literal("resume"), workers: workerCount }),
  z.object({ action: z.literal("retry"), shops: extractionShops, workers: workerCount, run: z.string().regex(/^\d{1,18}$/) }),
  z.object({ action: z.literal("stop"), run: z.string().regex(/^\d{1,18}$/) }),
]);

export const POST = guardApi(async request => {
  const parsed = extractionCommand.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a supported extraction action." }, { status: 400 });
  const data = parsed.data;
  if (data.action === "stop") {
    const [row] = await db.execute(sql`
      UPDATE promotion_extraction_runs SET stop_requested=true
      WHERE id=${data.run}::bigint AND state='running' RETURNING id
    `);
    return row
      ? Response.json({ stopping: true }, { status: 202 })
      : Response.json({ error: "The selected run has already finished." }, { status: 409 });
  }

  const config = process.env.PROMOTION_EXTRACTION_CONFIG;
  if (!config || !path.isAbsolute(config) || process.env.PROMOTION_EXTRACTION_ENABLED !== "1") {
    return Response.json({ error: "The MRMS promotion worker configuration is unavailable." }, { status: 503 });
  }
  const args = ["-m", "automation.promotion_extraction.worker", "--mrms-web", "--workers", String(data.workers)];
  if (data.action === "resume") args.push("--resume");
  if (data.action === "retry") args.push("--retry-run", data.run);
  if (data.action !== "resume") args.push(...data.shops.flatMap(shop => ["--store", shop]));
  const status = await launchAutomationWorker(path.join(process.cwd(), ".worker-runtime/venv/bin/python"), args, { timeout: 45_000 });
  if (status === "ready") return Response.json({ started: true }, { status: 202 });
  if (status === "busy") return Response.json({ error: "An extraction is active or has a checkpoint to resume." }, { status: 409 });
  return Response.json({ error: "The MRMS promotion worker did not start. Check the selected run and worker configuration." }, { status: 503 });
});
