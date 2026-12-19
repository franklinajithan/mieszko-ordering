"use client";

import {useState, type FormEvent} from "react";
import {useRouter} from "next/navigation";

export function ClaimDraftForm({endpoint,issue,revision}:{endpoint:string;issue:string;revision:boolean}) {
  const router=useRouter();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [saved,setSaved]=useState(false);
  async function prepare(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body=new FormData(event.currentTarget);
    body.set("action","draft");
    body.set("issue",issue);
    setBusy(true);
    setError("");
    try {
      const response=await fetch(endpoint,{method:"POST",body});
      if(!response.ok) {
        setError((await response.json()).error??"Unable to save draft.");
        return;
      }
      setSaved(true);
      router.refresh();
    } catch {
      setError("Could not confirm the draft save. Refresh the issue before retrying.");
    } finally {
      setBusy(false);
    }
  }
  return <details className="mt-2 rounded border p-3">
    <summary className="cursor-pointer underline">{revision?"Revise supplier claim draft":"Prepare a count-based supplier claim draft"}</summary>
    <form className="mt-2 grid gap-2" onSubmit={prepare}>
      <p className="text-sm">For confirmed whole pieces or cases only. Check the invoice and supplier terms first; this never sends email or changes a booking.</p>
      <label>Supplier product code <input name="supplierCode" required maxLength={100} className="rounded border p-1"/></label>
      <label>Verified barcode (optional) <input name="barcode" inputMode="numeric" pattern="[0-9]{8,14}" className="rounded border p-1"/></label>
      <label>Same basis on the invoice and receipt <select name="basis" required defaultValue="" className="rounded border p-1">
        <option value="">Select</option><option value="each">Each</option><option value="case">Case</option>
      </select></label>
      <label>Verified invoice VAT (%) <input name="vatRate" required inputMode="decimal" pattern="[0-9]{1,3}(\.[0-9]{1,2})?" className="rounded border p-1"/></label>
      <label><input type="checkbox" name="verified" value="yes" required/> I checked the physical issue, supplier terms and evidence. The registered price is the GBP net price per selected unit.</label>
      <button type="submit" disabled={busy||saved} className="w-fit rounded border px-3 py-1">Save claim draft</button>
      {saved && <p role="status">Draft saved. Not sent.</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
