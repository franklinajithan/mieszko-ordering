import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { readSession } from "@/lib/auth/session";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { deliveryScanDetails, providerReady, scanEnabled, scanReceiptEvidence } from "@/lib/invoices/delivery-scans";

import { matchDraftToReceipt } from "@/lib/invoices/draft-receipt-match";

const errors: Record<string, string> = {
  duplicate: "This exact file is already attached to a delivery at this store. No second draft was created.",
  file: "Choose one PDF, JPG or PNG file under 4 MB.",
  busy: "Other uploads are in progress. Please try again.",
  unavailable: "The upload could not be completed. Check the list before retrying.",
};
const statuses: Record<string, string> = {
  unscanned: "Saved · not scanned", scanning: "Scanning", review: "Needs review", failed: "Scan failed · original saved",
};
const headers = ["Product", "Supplier product code", "Barcode", "Quantity", "Unit", "Net unit cost", "VAT rate", "Net line total"];
export default async function DeliveryInvoiceScanPage({ params, searchParams }: {
  params: Promise<{ id: string; row: string }>;
  searchParams: Promise<{ scan?: string; error?: string; basis?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !scanEnabled()) notFound();
  const { id, row } = await params;
  if (!userId(id) || !/^[1-9]\d{0,4}$/.test(row)) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const account = await readSession(token);
  if (!account || account.must_change_password) redirect("/account");
  const query = await searchParams;
  const selected = typeof query.scan === "string" ? userId(query.scan) : null;
  const details = await deliveryScanDetails(digest, id, Number(row), selected);
  if (!details) notFound();
  const { target, scans } = details;
  const reviewed = scans.find(s => String(s.id) === selected);
  const extracted = reviewed?.extracted;
  const compared = extracted ? matchDraftToReceipt(extracted.lines, await scanReceiptEvidence(digest,id,Number(row)), query.basis === "confirmed") : null;
  const guided = typeof query.error === "string" && Object.hasOwn(errors, query.error) ? errors[query.error] : null;

  return <main className="mx-auto max-w-6xl px-4 py-8">
    <Link className="underline" href={"/deliveries/" + id}>Back to delivery</Link>
    <h1 className="mt-2 text-2xl font-semibold">Delivery invoice scans</h1>
    <p className="mt-2">{target.store} · Delivery {target.delivery_ref} · Supplier {target.supplier_ref} · {target.day}</p>
    {guided && <p role="alert" className="mt-4 text-red-800">{guided}</p>}
    {target.can_upload && <form className="my-5 grid max-w-xl gap-3 rounded border p-4" method="post" encType="multipart/form-data"
      action={"/api/delivery-imports/" + id + "/invoice-scan/" + row}>
      <label htmlFor="invoice-file" className="font-medium">Add invoice PDF or photo</label>
      <input name="invoice" id="invoice-file" type="file" required accept=".pdf,.jpg,.jpeg,.png" />
      <p className="text-sm text-slate-600">{providerReady()
        ? "The file will be sent to the configured OpenAI service for extraction. Nothing is booked automatically."
        : "Automatic scanning is disabled. The original file is saved to this delivery without sending it anywhere."}</p>
      <button className="w-fit rounded bg-emerald-800 px-4 py-2 text-white">{providerReady() ? "Upload and scan" : "Save invoice draft"}</button>
    </form>}
    <h2 className="mt-5 text-lg font-semibold">Invoice drafts</h2>
    {scans.length ? <ul className="my-2 space-y-2">{scans.map(s => <li key={s.id}>
      <Link className="break-all underline" href={"?scan=" + s.id}>{s.file_name}</Link> · {statuses[s.status] ?? s.status}
    </li>)}</ul> : <p>No invoice drafts attached to this delivery.</p>}
    {scans.length >= 51 && <p className="text-sm">Showing the most recent drafts plus the selected draft.</p>}
    {reviewed && <section className="mt-6" aria-labelledby="unverified-invoice">
      <h2 id="unverified-invoice" className="text-lg font-semibold">Scan review: {reviewed.file_name}</h2>
      <p>{statuses[reviewed.status] ?? reviewed.status}. No invoice has been booked or sent.</p>
      {target.can_export && <a className="underline" href={`/api/delivery-imports/${id}/invoice-scan/${row}?original=${reviewed.id}`}>Download original invoice</a>}
      {reviewed.existing_invoice && <p role="alert">This invoice number is already in the <Link className="underline" href={"/invoices/" + reviewed.existing_invoice}>invoice register</Link> for the delivery supplier. Verify before entering it again.</p>}
      {compared && reviewed && <section className="my-5 rounded border p-4">
        <h3 className="font-semibold">Compare draft against selected receipt</h3>
        <p className="my-2 text-sm">Barcode and supplier code checks use this receipt only. No match does not prove a shortage; a match does not confirm the invoice, store count or cost. Nothing is booked.</p>
        {extracted?.supplierId && extracted.supplierId !== target.supplier_ref && <p role="alert">Printed supplier ID differs from the selected delivery supplier reference. Verify the document belongs to this delivery.</p>}
        {query.basis === "confirmed" ? <p className="my-2 text-sm">
          Comparing reported values on the basis you selected. <Link className="underline" href={"?scan="+reviewed.id}>Hide numeric checks</Link>
        </p> : <form method="get" className="my-3 flex flex-wrap gap-2">
          <input type="hidden" name="scan" value={reviewed.id} />
          <label><input type="checkbox" name="basis" value="confirmed" required /> I verified receipt units, per-unit price basis, tax and currency against the originals.</label>
          <button className="rounded border px-2 py-1">Compare reported quantities and costs</button>
        </form>}
        <div className="overflow-x-auto"><table aria-label="Invoice draft to receipt checks" className="w-full text-left text-sm">
          <thead><tr>{["Draft line","Invoice identifiers","Receipt source row / ItemCode","Check"].map(x=><th scope="col" className="p-2" key={x}>{x}</th>)}</tr></thead>
          <tbody>{compared.rows.map(x=><tr key={x.invoiceRow} className="border-t">
            <th className="p-2" scope="row">{x.invoiceRow} · {x.line.description??"Unreadable description"}</th>
            <td className="p-2">{x.line.barcode??"—"} / {x.line.supplierProductCode??"—"}</td>
            <td className="p-2">{x.receipt ? x.receipt.row + " / " + (x.receipt.item_code??"—") : "—"}</td>
            <td className="p-2">{x.label}{x.quantityCheck&&<div>{x.quantityCheck}</div>}{x.costCheck&&<div>{x.costCheck}</div>}</td>
          </tr>)}</tbody>
        </table></div>
        <p className="mt-2 text-sm">{compared.unpaired.length} receipt rows not matched to a unique draft line.</p>
      </section>}
      {extracted && <>
        <p className="my-2 text-sm">Verify every field against the original. A dash means the scan did not find a readable value.</p>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([
            ["Supplier name", extracted.supplierName], ["Supplier ID in document", extracted.supplierId],
            ["Invoice number", extracted.invoiceNumber], ["Invoice date", extracted.invoiceDate],
            ["Currency", extracted.currency], ["Net total", extracted.netTotal],
            ["VAT total", extracted.vatTotal], ["Gross total", extracted.grossTotal],
          ] as const).map(([label, value]) => <div key={label}><dt className="font-medium">{label}</dt><dd>{value ?? "—"}</dd></div>)}
        </dl>
        {!extracted.lines.length ? <p className="mt-3">No readable product lines were returned.</p> :
          <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr>{headers.map(label => <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
            <tbody>{extracted.lines.map((entry, idx) => <tr key={idx} className="border-t">
              {[entry.description, entry.supplierProductCode, entry.barcode, entry.quantity, entry.unit, entry.netUnitCost,
                entry.vatRate, entry.netLineTotal].map((value, column) => <td key={headers[column]} className="p-2">{value ?? "—"}</td>)}
            </tr>)}</tbody>
          </table></div>}
      </>}
    </section>}
  </main>;
}
