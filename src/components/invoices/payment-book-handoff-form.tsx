"use client";

import {useState,type FormEvent} from "react";
import {useRouter} from "next/navigation";

export function PaymentBookHandoffForm({endpoint,row,version,deliveryRef,deliveryImportId}:{
  endpoint:string;row:number;version:number;deliveryRef:string;deliveryImportId:string;
}) {
  const router=useRouter();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function prepare(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body=new FormData(e.currentTarget);
    for(const [key,value] of Object.entries({row,version,deliveryRef,deliveryImportId})) body.set(key,String(value));
    setBusy(true);
    setError("");
    try {
      const response=await fetch(endpoint,{method:"POST",body});
      if(!response.ok) {setError((await response.json()).error??"The handoff was not prepared.");return;}
      router.refresh();
    } catch {
      setError("Could not confirm the handoff. Reload to check its status before trying again.");
    } finally {setBusy(false);}
  }
  return <form onSubmit={prepare} className="mt-3 space-y-3">
    <label className="block text-sm"><input type="checkbox" name="confirm" value="yes" required/> I checked the reviewed values and exact MRMS delivery. This records an internal handoff only.</label>
    <button disabled={busy} className="rounded bg-emerald-800 px-4 py-2 font-medium text-white" type="submit">Prepare internal handoff</button>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
  </form>;
}
