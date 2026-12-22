import Link from "next/link";
import {OfficePageHeader} from "@/components/layout/office-page-header";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import type {GridCell} from "@/components/grid/workbook-grid-model";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { userId } from "@/lib/auth/admin-form";
import { paymentBookHistory, paymentBookImportsEnabled, paymentBookPreview, paymentBookStores } from "@/lib/invoices/payment-book-import";
import {paymentBookHandoffTarget} from "@/lib/invoices/payment-book-handoff-model";
import {PaymentBookHandoffForm} from "@/components/invoices/payment-book-handoff-form";
import { PaymentBookReviewForm } from "@/components/invoices/payment-book-review-form";
import { configuredSheetProfiles } from "@/lib/invoices/payment-book-sheets-config";
import { paymentBookDefaultMapping } from "@/lib/invoices/payment-book-workbook";

export default async function PaymentBookPage({searchParams}: {searchParams:Promise<{import?:string;error?:string;row?:string}>}) {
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
  const selectedRow=typeof query.row==="string"&&/^\d{1,3}$/.test(query.row)?detail?.rows.find(r=>r.row===Number(query.row)):undefined;
  const handoff = selectedRow ? paymentBookHandoffTarget(selectedRow) : null;
  const ready = selectedRow?.handoff && selectedRow.review &&
    selectedRow.handoff.version===selectedRow.review.version && handoff?.target?.import_id===selectedRow.handoff.deliveryImportId &&
    handoff.target.reference===selectedRow.handoff.deliveryRef;
  const makeParts=(parts:{text:string;href?:string}[]):GridCell=>({text:parts.map(p=>p.text).join("\n"),parts});
  const writable = stores.filter(x=>x.can_import);
  const sheetsStores=writable.filter(s=>configuredSheetProfiles().some(p=>p.storeCode===s.code));
  return <main className="mx-auto max-w-7xl px-4 py-8">
    <OfficePageHeader title="Payment Book import" backLabel="Bookkeeping inbox" description="Review a copy of an XLSX export. No Google Sheet, booking or payment record is changed. A reported Paid value is source text, not proof of settlement."/>
    {typeof query.error === "string" && <p role="alert" className="mt-3">{query.error.slice(0,220)}</p>}
    {!!writable.length && <form action="/api/bookkeeping/payment-book" method="post" encType="multipart/form-data" className="my-5 grid max-w-2xl gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <label htmlFor="pb-store">Store</label><select id="pb-store" name="store" required className="rounded border p-2">
        <option value="">Choose a store</option>{writable.map(x=><option value={x.id} key={x.id}>{x.name} ({x.code})</option>)}
      </select>
      <label htmlFor="pb-file">Payment Book workbook</label><input id="pb-file" type="file" name="workbook" accept=".xlsx" required />
      <label htmlFor="pb-mapping">Worksheet and column mapping</label>
      <textarea id="pb-mapping" name="mapping" defaultValue={JSON.stringify(paymentBookDefaultMapping,null,2)} rows={9} maxLength={8192}
        required className="rounded border p-2 font-mono text-sm" />
      <p className="text-sm">Adjust the headings to your export. Keep each file to one store, and keep codes as text. Gross and Payment status are optional mappings. Use additionalInvoiceNumbers for up to three separately verified invoice headings. Do not map a booking or claim amount as gross. For a verified numeric supplier ID that uses number/LON/MM/YYYY, optionally add verifiedLonReferenceSupplierIds to the mapping; leave this unset for unverified accounts.</p>
      <button className="w-fit rounded bg-emerald-800 px-4 py-2 text-white">Import a copy</button>
    </form>}
    {sheetsStores.length>0&&<form action="/api/bookkeeping/payment-book" method="post" encType="multipart/form-data" className="my-5 grid max-w-xl gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <input type="hidden" name="source" value="google"/>
      <h2 className="font-semibold">Read-only Google Sheets snapshot</h2>
      <label htmlFor="pb-google-store">Configured store</label><select id="pb-google-store" name="store" required className="rounded border p-2">
        <option value="">Choose a store</option>{sheetsStores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <p className="text-sm">Reads only the configured visible worksheet and bounded range. Import history records new snapshots; the Sheet is never edited.</p>
      <button className="w-fit rounded border px-3 py-2">Import configured snapshot</button>
    </form>}
    <WorkbookGrid title="Recent Payment Book imports" scopeLabel="Latest scoped snapshots"
      columns={[{key:"name",label:"Workbook"},{key:"store",label:"Store"},{key:"count",label:"Rows",kind:"number"},{key:"date",label:"Imported (London)"}]}
      rows={history.map(x=>({id:x.id,cells:{name:{text:x.name,href:"/bookkeeping/payment-book?import="+x.id},store:{text:x.store},count:{text:String(x.count)},date:{text:x.at}}}))}/>
    {detail&&selected&&<section className="mt-6 space-y-3"><h2 className="text-lg font-semibold">{detail.name} · {detail.store}</h2>
      <p className="text-sm">Exact references are evidence links, not a confirmed allocation. Same-day candidates need review. Combined source amounts remain on one row.</p>
      <WorkbookGrid key={selected} title="Payment Book evidence preview" scopeLabel="One immutable source snapshot"
        columns={[{key:"row",label:"Original row",kind:"number"},{key:"supplier",label:"Supplier"},{key:"date",label:"Book date",kind:"date"},
          {key:"reference",label:"Invoice reference"},{key:"gross",label:"Reported gross",kind:"number"},{key:"status",label:"Reported payment status"},
          {key:"invoice",label:"Invoice register"},{key:"receipt",label:"Delivery evidence"},{key:"review",label:"Office working copy"}]}
        rows={detail.rows.map(row=>{
          const invoices=row.invoices.length?row.invoices.map(link=>({text:(link.invoice_id?"Exact invoice reference: ":"No exact register match: ")+link.reference,
            ...(link.invoice_id?{href:"/invoices/"+link.invoice_id}:{})})):[{text:"No invoice reference supplied"}];
          if(row.formatted_candidate)invoices.push({text:"Possible formatted invoice reference · review only: "+row.formatted_candidate.full_ref,href:"/invoices/"+row.formatted_candidate.invoice_id});
          if(row.repeated_references.length)invoices.push({text:"Repeated reference in workbook · review: "+row.repeated_references.join(", ")});
          const receipts:{text:string;href?:string}[]=[{text:row.exact.length===1?"Exact receipt reference":row.exact.length>1?"Multiple exact receipts · review":
            row.candidates.length?"Candidate only · review":"No same-day receipt found"}];
          if(row.formatted_candidate)receipts.push({text:"Possible formatted reference · original retained: "+row.formatted_candidate.full_ref,href:"/deliveries/"+row.formatted_candidate.import_id});
          if(row.exact.length&&row.references.some(ref=>!row.exact.some(r=>r.matches.includes(ref))))receipts.push({text:"Some invoice references have no exact receipt · review"});
          const working=row.review?[{text:"Draft v"+row.review.version+" · not submitted"},{text:row.review.note}]:[{text:"No internal draft"}];
          if(row.handoff) working.push({text:"Internal handoff v"+row.handoff.version+" · no external writes"});
          return {id:String(row.row),cells:{row:{text:String(row.row)},supplier:{text:row.supplier},date:{text:row.day},reference:{text:row.references.join(", ")},
            gross:{text:row.gross??""},status:{text:row.reported_status??""},invoice:makeParts(invoices),
            receipt:makeParts([...receipts,...row.candidates.map(r=>({text:r.reference+" · "+(r.matches.length?r.matches.join(", "):"Candidate only"),href:"/deliveries/"+r.import_id}))]),
            review:makeParts([...working,...(detail.can_review?[{text:"Review row "+row.row,href:"/bookkeeping/payment-book?import="+selected+"&row="+row.row+"#office-row-review"}]:[])])
          }};
        })}/>
      {selectedRow&&detail.can_review&&<section id="office-row-review" className="scroll-mt-28 rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="font-semibold">Working copy · source row {selectedRow.row}</h3>
        {selectedRow.review&&<p className="mt-1 text-sm">{selectedRow.review.reviewer} · {selectedRow.review.at}</p>}
        <PaymentBookReviewForm key={selectedRow.row} endpoint={`/api/bookkeeping/payment-book/${selected}/review`}
          row={selectedRow.row} references={selectedRow.references} review={selectedRow.review}/>
        <section className="mt-5 rounded-lg border border-slate-200 p-4">
          <h4 className="font-semibold">Office handoff preview</h4>
          <p className="mt-1 text-sm">Live Sheet and Mieszko writes are disabled. Preparing this handoff does not book stock, move money or mark either destination saved.</p>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="font-semibold">Immutable source</dt><dd>{detail.name} · {detail.store} · row {selectedRow.row}</dd></div>
            <div><dt className="font-semibold">Payment Book destination</dt><dd>Live workbook, row and write columns not verified</dd></div>
            <div><dt className="font-semibold">Mieszko delivery evidence</dt><dd>{handoff?.target?
              <Link className="underline" href={"/deliveries/"+handoff.target.import_id}>{handoff.target.reference}</Link>:"Not uniquely matched"}</dd></div>
            <div><dt className="font-semibold">Reviewed invoice references</dt><dd>{selectedRow.review?.refs.join(", ")||"—"}</dd></div>
            <div><dt className="font-semibold">Reviewed booking (GBP)</dt><dd>{selectedRow.review?.booking??"—"}</dd></div>
            <div><dt className="font-semibold">Reviewed claim (GBP)</dt><dd>{selectedRow.review?.claim??"—"}</dd></div>
            <div><dt className="font-semibold">Extra quantity</dt><dd>Not part of this signed-off working copy</dd></div>
          </dl>
          {handoff?.reason&&<p className="mt-2 text-sm text-amber-900">{handoff.reason}</p>}
          {selectedRow.handoff&&<p className="mt-2 text-sm">Internal handoff v{selectedRow.handoff.version} prepared by {selectedRow.handoff.reviewer} · {selectedRow.handoff.at}.
            {!ready&&" The review or delivery changed; do not use the earlier handoff."}</p>}
          {ready&&<p className="mt-2 text-sm">Prepared internally. Payment Book and Mieszko remain not submitted.</p>}
          {!ready&&handoff?.target&&selectedRow.review&&
            <PaymentBookHandoffForm key={selectedRow.review.version+":"+handoff.target.import_id+":"+handoff.target.reference}
              endpoint={`/api/bookkeeping/payment-book/${selected}/handoff`} row={selectedRow.row} version={selectedRow.review.version}
              deliveryImportId={handoff.target.import_id} deliveryRef={handoff.target.reference}/>}
        </section>
      </section>}
    </section>}
  </main>;
}
