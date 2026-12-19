"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Preview = { sha: string; name: string; orderRef: string; expectedDate: string; lines: { itemCode: string; quantity: string; netUnitCost: string }[] };

export function OrderWorkbookUpload({ endpoint, version }: { endpoint: string; version: string }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function submit(action: "preview" | "save") {
    if (!file || busy || (action === "save" && (!preview || !checked))) return;
    setBusy(true);
    setStatus("");
    if (action === "preview") { setPreview(null); setChecked(false); }
    try {
      const form = new FormData();
      form.set("workbook", file);
      form.set("action", action);
      if (action === "save" && preview) {
        form.set("sha", preview.sha);
        form.set("version", version);
        form.set("basis", "confirmed");
      }
      const response = await fetch(endpoint, { method:"POST", body:form });
      const body = await response.json() as Preview & { error?: string; saved?: boolean };
      if (!response.ok) { setStatus(body.error ?? "The workbook could not be processed."); return; }
      if (action === "preview") setPreview(body);
      else if (body.saved) { setStatus("Confirmed workbook saved."); setPreview(null); setChecked(false); router.refresh(); }
    } catch { setStatus("Connection interrupted. Refresh the invoice and check saved evidence before retrying."); }
    finally { setBusy(false); }
  }
  return <section className="my-5 rounded border p-4">
    <h2 className="font-semibold">Import a confirmed order workbook</h2>
    <p className="mt-2 text-sm">Use one .xlsx worksheet named <strong>Confirmed Order</strong>. Columns in order: Store code, Supplier ID, Order reference, Expected delivery, ItemCode, Ordered units, Agreed net unit cost. Enter identifiers as text. Use the reviewed order confirmation, not an unaccepted quote.</p>
    <div className="my-3 flex flex-wrap items-center gap-2">
      <label htmlFor="confirmed-workbook">Confirmed Order file</label>
      <input id="confirmed-workbook" type="file" accept=".xlsx" disabled={busy} onChange={event => {
        setFile(event.target.files?.[0] ?? null); setPreview(null); setChecked(false); setStatus("");
      }} />
      <button type="button" disabled={!file || busy} className="rounded border px-3 py-2 disabled:opacity-50" onClick={() => void submit("preview")}>Preview workbook</button>
    </div>
    {busy && <p role="status">Checking workbook…</p>}
    {status && <p role="status" className="my-2">{status}</p>}
    {preview && <>
      <p className="my-2">Review {preview.name} · {preview.orderRef} · {preview.expectedDate} · {preview.lines.length} lines. Nothing has been saved yet.</p>
      <div className="max-h-72 overflow-auto"><table className="w-full text-left text-sm">
        <thead><tr>{["ItemCode", "Ordered units", "Agreed net GBP/unit"].map(label => <th scope="col" className="p-2" key={label}>{label}</th>)}</tr></thead>
        <tbody>{preview.lines.map(row => <tr className="border-t" key={row.itemCode}>
          <th className="p-2" scope="row">{row.itemCode}</th><td className="p-2">{row.quantity}</td><td className="p-2">{row.netUnitCost}</td></tr>)}</tbody>
      </table></div>
      <label className="my-3 block"><input type="checkbox" checked={checked} disabled={busy} onChange={event => setChecked(event.target.checked)} /> I verified these are the supplier-confirmed prices for this order, using net GBP and the same units as the invoice.</label>
      <button type="button" disabled={!checked || busy} className="rounded bg-emerald-800 px-3 py-2 text-white disabled:opacity-50" onClick={() => void submit("save")}>Save confirmed workbook</button>
    </>}
  </section>;
}
