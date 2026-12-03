import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { approvalRequired, qualityStatuses, reviewTransitions, type QualityStatus, type qualityRules } from "./quality-status";

type QualityIssue = {
  id: string; import_id: string; source_row: number; rule: keyof typeof qualityRules; severity: "medium" | "high";
  status: QualityStatus; revision: number; store: string; supplier: string; delivery: string;
  product: string | null; item_code: string | null; detected: string; assignee: string | null;
};

const issueColumns = sql`q.id, q.import_id, q.source_row, q.rule, q.severity, q.status, q.revision,
  s.name AS store, COALESCE(o.normalised_values->>'supplierName', o.supplier_ref) AS supplier,
  o.delivery_ref AS delivery, o.normalised_values->>'productName' AS product,
  o.normalised_values->>'itemCode' AS item_code,
  to_char(q.detected_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD HH24:MI') AS detected,
  assignee.display_name AS assignee`;

const issueJoins = sql`JOIN mrms_delivery.imports i ON i.id = q.import_id
  JOIN public.stores s ON s.id = i.store_id
  JOIN mrms_delivery.observations o ON o.import_id = q.import_id AND o.source_row = q.source_row
  LEFT JOIN mrms_identity.users assignee ON assignee.id = q.assignee_id`;

export function qualityIssues(digest: string, status: QualityStatus | null, before: string | null) {
  return getDb().execute<QualityIssue>(sql`
    WITH allowed AS MATERIALIZED (
      SELECT id FROM public.stores WHERE mrms_identity.store_session_allows(${digest}, 'delivery_quality', 'view', id)
    )
    SELECT ${issueColumns}
    FROM mrms_delivery.quality_issues q ${issueJoins}
    JOIN allowed ON allowed.id = i.store_id
    WHERE true ${status ? sql`AND q.status = ${status}` : sql``}
      ${before ? sql`AND q.id < ${before}` : sql``}
    ORDER BY q.id DESC LIMIT 31
  `);
}

type Review = { revision: number; previous: QualityStatus; next: QualityStatus; notes: string; reviewer: string; local_time: string };

export async function qualityIssue(digest: string, id: string, before: number | null) {
  const [issue] = await getDb().execute<QualityIssue & {
    evidence: Record<string, unknown>; can_edit: boolean; can_approve: boolean; can_view_source: boolean; reviews: Review[];
  }>(sql`
    SELECT ${issueColumns}, q.evidence,
      mrms_identity.store_session_allows(${digest}, 'delivery_quality', 'edit', i.store_id) AS can_edit,
      mrms_identity.store_session_allows(${digest}, 'delivery_quality', 'approve', i.store_id) AS can_approve,
      mrms_identity.store_session_allows(${digest}, 'delivery', 'view', i.store_id) AS can_view_source,
      h.reviews
    FROM mrms_delivery.quality_issues q ${issueJoins}
    CROSS JOIN LATERAL (
      SELECT COALESCE(jsonb_agg(to_jsonb(events) ORDER BY events.revision DESC), '[]'::jsonb) AS reviews
      FROM (
        SELECT r.revision, r.previous_status AS previous, r.new_status AS next, r.notes, u.display_name AS reviewer,
          to_char(r.reviewed_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD HH24:MI') AS local_time
        FROM mrms_delivery.quality_reviews r JOIN mrms_identity.users u ON u.id = r.reviewer_id
        WHERE r.issue_id = q.id ${before === null ? sql`` : sql`AND r.revision < ${before}`}
        ORDER BY r.revision DESC LIMIT 31
      ) events
    ) h
    WHERE q.id = ${id} AND mrms_identity.store_session_allows(${digest}, 'delivery_quality', 'view', i.store_id)
  `);
  return issue;
}

export async function recordQualityReview(digest: string, id: string, revision: number, next: QualityStatus, notes: string) {
  const previous = (Object.keys(qualityStatuses) as QualityStatus[]).filter(status =>
    (reviewTransitions[status] as readonly QualityStatus[]).includes(next));
  if (!previous.length) return false;
  const ordinary = previous.filter(status => !approvalRequired(status, next));
  const isOrdinary = ordinary.length
    ? sql`q.status IN (${sql.join(ordinary.map(status => sql`${status}`), sql`, `)})`
    : sql`false`;
  const [result] = await getDb().execute<{ issue_id: string }>(sql`
    WITH candidate AS (
      SELECT q.id, q.status, session.user_id
      FROM mrms_delivery.quality_issues q
      JOIN mrms_delivery.imports i ON i.id = q.import_id
      JOIN mrms_identity.sessions session ON session.token_digest = ${digest}
      WHERE q.id = ${id} AND q.revision = ${revision}
        AND q.status IN (${sql.join(previous.map(status => sql`${status}`), sql`, `)})
        AND mrms_identity.store_session_allows(${digest}, 'delivery_quality', 'view', i.store_id)
        AND mrms_identity.store_session_allows(${digest}, 'delivery_quality', 'edit', i.store_id)
        AND (${isOrdinary} OR mrms_identity.store_session_allows(${digest}, 'delivery_quality', 'approve', i.store_id))
      FOR UPDATE OF q
    ), applied AS (
      UPDATE mrms_delivery.quality_issues q SET status = ${next}, revision = q.revision + 1,
        assignee_id = CASE WHEN ${next} = 'investigating' AND c.status <> 'investigating' THEN c.user_id ELSE q.assignee_id END
      FROM candidate c WHERE q.id = c.id
      RETURNING q.id, q.revision, c.user_id, c.status AS previous
    )
    INSERT INTO mrms_delivery.quality_reviews (issue_id, revision, reviewer_id, previous_status, new_status, notes)
    SELECT id, revision, user_id, previous, ${next}, ${notes} FROM applied RETURNING issue_id
  `);
  return Boolean(result);
}
