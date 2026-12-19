import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { deliveryImportsEnabled } from "@/lib/deliveries/imports";
import {exactSupplierCodeEvidence} from "@/lib/deliveries/catalogue-evidence";
import {catalogueSuggestion} from "@/lib/deliveries/catalogue-suggestion";
import { qualityIssue } from "@/lib/deliveries/quality";
import { approvalRequired, qualityRules, qualityStatuses, reviewTransitions } from "@/lib/deliveries/quality-status";

function evidenceValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(evidenceValue).join(", ");
  if (value && typeof value === "object") return Object.entries(value).map(([key, field]) => `${key.replace(/([A-Z])/g, " $1")} ${evidenceValue(field)}`).join(", ");
  return typeof value === "string" || typeof value === "number" ? String(value) : "Unavailable";
}

export default async function DeliveryQualityIssuePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ result?: string; before?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !deliveryImportsEnabled()) notFound();
  const id = userId((await params).id);
  if (!id) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const search = await searchParams;
  const before = search.before && /^\d{1,9}$/.test(search.before) ? Number(search.before) : null;
  const issue = await qualityIssue(digest, id, before);
  if (!issue) notFound();

  const choices = issue.can_edit ? reviewTransitions[issue.status].filter(
    target => !approvalRequired(issue.status, target) || issue.can_approve,
  ) : [];
  const suggestion=issue.rule==="missing_supplier_code"&&issue.can_view_source?catalogueSuggestion(await exactSupplierCodeEvidence(digest,id)):null;
  const reviews = issue.reviews.slice(0, 30);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <Link href="/delivery-quality" className="text-sm font-medium text-emerald-800 underline">Delivery data quality</Link>
      <h1 className="mt-2 text-2xl font-semibold">{qualityRules[issue.rule]}</h1>
      <p className="mt-2">Status <strong>{qualityStatuses[issue.status]}</strong> · Assigned to {issue.assignee ?? "Unassigned"}</p>
      {search.result === "saved" && <p role="status" className="my-3 rounded bg-emerald-50 p-3">Review saved.</p>}
      <section className="mt-5 rounded border border-slate-300 p-4">
        <h2 className="font-semibold">Evidence</h2>
        <dl className="mt-2 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
          <dt>Store</dt><dd>{issue.store}</dd>
          <dt>Supplier</dt><dd>{issue.supplier}</dd>
          <dt>Product</dt><dd>{issue.product ?? issue.item_code ?? "Unavailable"}</dd>
          <dt>Delivery reference</dt><dd>{issue.delivery}</dd>
          <dt>Source</dt><dd>{issue.can_view_source
            ? <Link className="underline" href={`/deliveries/${issue.import_id}`}>Import {issue.import_id}</Link>
            : <>Import {issue.import_id}</>} · row {issue.source_row}</dd>
          <dt>Detected (London)</dt><dd>{issue.detected}</dd>
          {Object.entries(issue.evidence).map(([key, value]) => <div key={key} className="contents">
            <dt className="capitalize">{key.replace(/([A-Z])/g, " $1")}</dt>
            <dd className="break-words">{evidenceValue(value)}</dd>
          </div>)}
        </dl>
      </section>
      {suggestion&&<section aria-labelledby="historical-supplier-code" className="mt-4 rounded border border-slate-300 p-4">
        <h2 id="historical-supplier-code" className="font-semibold">Historical supplier-code evidence</h2>
        <p className="mt-1 text-sm">Only earlier positive receipts in this store with identical supplier account, ItemCode, barcode and case size are considered. This is not an active mapping or an automatic correction.</p>
        {suggestion.status==="candidate"?<p className="mt-2 text-sm">Review supplier code <strong>{suggestion.evidence.code}</strong>. <Link className="underline" href={"/deliveries/"+suggestion.evidence.import_id}>Earlier import {suggestion.evidence.import_id}</Link>, row {suggestion.evidence.row}, {suggestion.evidence.day}.</p>:
          <p role="status" className="mt-2 text-sm">{suggestion.status==="conflict"?"Conflicting or reused supplier codes observed. No single correction suggested.":"No earlier exact evidence was found. Check the original supplier document; do not guess a code."}</p>}
      </section>}
      {choices.length > 0 && <form action={`/api/delivery-quality/${id}`} method="post" className="my-5 grid gap-3">
        <input type="hidden" name="revision" value={issue.revision} />
        <label htmlFor="quality-decision" className="font-medium">Review decision</label>
        <select id="quality-decision" name="status" className="rounded border border-slate-300 p-2" required defaultValue="">
          <option value="">Select a decision</option>
          {choices.map(status => <option key={status} value={status}>
            {issue.status === status ? "Add investigation note" : qualityStatuses[status]}
          </option>)}
        </select>
        <label htmlFor="quality-notes" className="font-medium">Review notes</label>
        <textarea id="quality-notes" name="notes" rows={4} maxLength={2000} required className="rounded border border-slate-300 p-2" />
        <button className="justify-self-start rounded bg-emerald-800 px-4 py-2 font-medium text-white">Save review</button>
      </form>}
      <h2 className="mt-6 text-lg font-semibold">Review history</h2>
      {reviews.length ? <ol className="mt-2 space-y-3">
        {reviews.map(review => <li key={review.revision} className="rounded border border-slate-200 p-3 text-sm">
          <p className="font-medium">{review.reviewer} · {review.local_time} · {qualityStatuses[review.previous]} → {qualityStatuses[review.next]}</p>
          <p className="mt-1 whitespace-pre-wrap break-words">{review.notes}</p>
        </li>)}
      </ol> : <p className="mt-2 text-sm">No reviews have been recorded.</p>}
      {issue.reviews.length > reviews.length && <Link className="mt-4 inline-block underline"
        href={`/delivery-quality/${id}?before=${reviews.at(-1)!.revision}`}>Older reviews</Link>}
    </main>
  );
}
