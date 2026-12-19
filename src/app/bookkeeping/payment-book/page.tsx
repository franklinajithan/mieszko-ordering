import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { userId } from "@/lib/auth/admin-form";
import { paymentBookHistory, paymentBookImportsEnabled, paymentBookPreview, paymentBookStores } from "@/lib/invoices/payment-book-import";
import { PaymentBookReviewForm } from "@/components/invoices/payment-book-review-form";
import { paymentBookDefaultMapping } from "@/lib/invoices/payment-book-workbook";

export default async function PaymentBookPage({searchParams}: {searchParams:Promise<{import?:string;error?:string}>}) {
  const config = browserAuthConfig();
  if (!config || !paymentBookImportsEnabled()) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const account = await readSession(token);
  if (!account || account.must_change_password) redirect("/account");
  const [stores,history] = await Promise.all([paymentBookStores(digest),paymentBookHistory(digest)]);
  if (!stores.length) notFound();
  const query = await searchParams;
  const selected = typeof query.import === "string" ? userId(query.import) : null;
  const detail = selected ? await paymentBookPreview(digest,selected) : null;
  if (query.import && !detail) notFound();
  const writable = stores.filter(x=>x.can_import);
  return <main className="mx-auto max-w-7xl px-4 py-8">
    <Link href="/bookkeeping" className="underline">Bookkeeping inbox</Link>
    <h1 className="mt-2 text-2xl font-semibold">Payment Book import</h1>
    <p className="mt-2 text-sm">Review a copy of an XLSX export. No Google Sheet, booking or payment record is changed. A reported Paid value is source text, not proof of settlement.</p>
    {typeof query.error === "string" && <p role="alert" className="mt-3">{query.error.slice(0,220)}</p>}
    {!!writable.length && <form action="/api/bookkeeping/payment-book" method="post" encType="multipart/form-data" className="my-5 grid max-w-2xl gap-2 rounded border p-4">
      <label htmlFor="pb-store">Store</label><select id="pb-store" name="store" required className="rounded border p-2">
        <option value="">Choose a store</option>{writable.map(x=><option value={x.id} key={x.id}>{x.name} ({x.code})</option>)}
      </select>
      <label htmlFor="pb-file">Payment Book workbook</label><input id="pb-file" type="file" name="workbook" accept=".xlsx" required />
      <label htmlFor="pb-mapping">Worksheet and column mapping</label>
      <textarea id="pb-mapping" name="mapping" defaultValue={JSON.stringify(paymentBookDefaultMapping,null,2)} rows={9} maxLength={8192}
        required className="rounded border p-2 font-mono text-sm" />
      <p className="text-sm">Adjust the headings to your export. Keep each file to one store, and keep codes as text. Gross and Payment status are optional mappings. Use additionalInvoiceNumbers for up to three separately verified invoice headings. Do not map a booking or claim amount as gross.</p>
      <button className="w-fit rounded bg-emerald-800 px-4 py-2 text-white">Import a copy</button>
    </form>}
    <h2 className="mt-4 text-lg font-semibold">Recent imports</h2>
    {history.length ? <ul>{history.map(x=><li key={x.id} className="py-1"><Link className="underline" href={"?import="+x.id}>{x.name}</Link> · {x.store} · {x.count} rows · {x.at}</li>)}</ul> : <p>No Payment Book copies imported.</p>}
    {detail && <section className="mt-6"><h2 className="text-lg font-semibold">{detail.name} · {detail.store}</h2>
      <p className="mt-2 text-sm">An exact reference is an evidence link, not a confirmed allocation. Same-day candidates need manual confirmation; later or earlier receipts are not inferred. A value on a row covering multiple invoices is shown once, not allocated to each invoice.</p>
      <div className="mt-4 overflow-x-auto"><table aria-label="Payment Book evidence preview" className="w-full text-left text-sm">
        <thead><tr>{["Original row","Supplier","Book date","Invoice reference","Reported gross","Reported payment status","Invoice register","Delivery evidence","Office working copy"].map(x=><th key={x} scope="col" className="p-2">{x}</th>)}</tr></thead>
        <tbody>{detail.rows.map(row=><tr key={row.row} className="border-t align-top">
          <th scope="row" className="p-2">{row.row}</th>
          {[row.supplier,row.day,row.references.join(", ") || null,row.gross,row.reported_status].map((x,i)=><td key={i} className="p-2">{x ?? "—"}</td>)}
          <td className="p-2">{row.invoices.length ? row.invoices.map(link=><div key={link.reference}>
            {link.invoice_id ? <Link className="underline" href={"/invoices/"+link.invoice_id}>Exact invoice reference: {link.reference}</Link> : <>No exact register match: {link.reference}</>}
          </div>) : "No invoice reference supplied"}
            {!!row.repeated_references.length && <div>Repeated reference in workbook · review: {row.repeated_references.join(", ")}</div>}</td>
          <td className="p-2">
            {row.exact.length === 1 ? "Exact receipt reference" : row.exact.length > 1 ? "Multiple exact receipts · review" :
              row.candidates.length ? "Candidate only · review" : "No same-day receipt found"}
            {row.exact.length > 0 && row.references.some(ref=>!row.exact.some(receipt=>receipt.matches.includes(ref))) &&
              <div>Some invoice references have no exact receipt · review</div>}
            {row.candidates.map(x=><div key={x.reference}>
              <Link href={"/deliveries/"+x.import_id} className="underline">{x.reference}</Link>{x.matches.length ? " · "+x.matches.join(", ") : " · Candidate only"}</div>)}
          </td>
          <td className="p-2 min-w-52">
            {row.review?<section className="mb-2 rounded bg-slate-50 p-2">
              <p className="font-medium">Draft v{row.review.version} · not submitted</p>
              <p>{row.review.refs.join(", ")||"No verified invoice references"}</p>
              {row.review.booking!==null&&<p>Proposed booking £{row.review.booking}</p>}
              {row.review.claim!==null&&<p>Proposed claim £{row.review.claim}</p>}
              <p className="break-words">{row.review.note}</p>
              <p>{row.review.reviewer} · {row.review.at}</p>
            </section>:<p>No internal draft</p>}
            {detail.can_review&&selected&&<PaymentBookReviewForm endpoint={`/api/bookkeeping/payment-book/${selected}/review`}
              row={row.row} references={row.references} review={row.review}/>}
          </td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </main>;
}
