"use client";
import { useEffect, useState } from "react";

type Entry = { at: string; store: string; mode: string; status: string };
type Progress = {mode?:string;active:boolean;current:string|null;stores:string[];results:Entry[];completed:number;total:number;startedAt?:string};
type Schedule = { frequency: string; time: string; stores: string[]; paused: boolean };
const labels: Record<string,string> = { HNS:"Hounslow", PRV:"Perivale", EHM:"East Ham", HAY:"Hayes", GRV:"Gravesend", WAT:"Watford", STR:"Streatham" };
const defaults: Schedule = { frequency:"nightly", time:"00:00", stores:Object.keys(labels), paused:true };

export function TillReceivePanel() {
  const [schedule,setSchedule]=useState<Schedule>(defaults);
  const [history,setHistory]=useState<Entry[]>([]);
  const [enabled,setEnabled]=useState(false);
  const [loading,setLoading]=useState(true);
  const [canConfigure,setCanConfigure]=useState(false);
  const [canReceive,setCanReceive]=useState(false);
  const [submitting,setSubmitting]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [progress,setProgress]=useState<Progress|null>(null);

  async function refresh() {
    const [configResponse,historyResponse]=await Promise.all([
      fetch("/api/scheduled-activity/till-receive/schedule",{cache:"no-store"}),
      fetch("/api/scheduled-activity/till-receive",{cache:"no-store"})
    ]);
    if(!configResponse.ok||!historyResponse.ok)throw new Error("Unable to load schedule status");
    const config=await configResponse.json();
    const activity=await historyResponse.json();
    const next={frequency:config.frequency,time:config.time,stores:config.stores,paused:config.paused};
    setSchedule(next);setHistory(activity.history||[]);setEnabled(Boolean(activity.executionEnabled));
    setCanConfigure(Boolean(activity.manualEnabled));
    setCanReceive(Boolean(activity.receiveEnabled));
  }
  useEffect(() => {
    function loadSchedule() {
      void refresh().catch(error => setError(String(error))).finally(() => setLoading(false));
    }
    loadSchedule();
  }, []);

  useEffect(()=>{
    const poll=async()=>{
      try {
        const response=await fetch("/api/scheduled-activity/till-receive/manual",{cache:"no-store"});
        if(!response.ok||!response.headers.get("content-type")?.includes("application/json"))return;
        const p:Progress=await response.json();
        if(p.startedAt){
          setProgress(p);
          if(!p.active){
            const succeeded=p.results.filter(r=>r.status==="success").length;
            const failed=p.results.filter(r=>r.status==="failed").length;
            setMessage(`${p.mode === "preview" ? "Till Receive preview" : "Till Receive"} completed: ${succeeded} successful, ${failed} failed.`);
            void fetch("/api/scheduled-activity/till-receive",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>{if(d?.history)setHistory(d.history)}).catch(()=>{});
          }
        }
      }catch{}
    };
    void poll();
    const timer=setInterval(()=>void poll(),1200);
    return ()=>clearInterval(timer);
  },[]);
  async function saveSchedule(next: Schedule) {
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/scheduled-activity/till-receive/schedule", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save schedule.");
      setSchedule(result);
      setMessage("Schedule saved.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save schedule.");
    } finally {
      setSubmitting(false);
    }
  }

  async function runNow(mode: "preview" | "execute") {
    if (mode === "execute" && !window.confirm(`Run Till Receive for ${schedule.stores.map(code => labels[code]).join(", ")}?`)) return;
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/scheduled-activity/till-receive/manual", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stores: schedule.stores, mode, confirmation: mode === "execute" ? "RECEIVE" : undefined }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not start Till Receive.");
      setMessage(mode === "preview" ? "Preview started." : "Till Receive started.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not start Till Receive.");
    } finally {
      setSubmitting(false);
    }
  }

  return <div className="space-y-5">
    <section className="rounded-xl border bg-white p-5 text-slate-900 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-xl font-semibold">Till Receive schedule</h2>
          <p className="mt-1 text-sm text-slate-600">View the office schedule and recent activity.</p></div>
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${schedule.paused?"bg-slate-100 text-slate-700":enabled?"bg-green-100 text-green-800":"bg-amber-100 text-amber-800"}`}>
          {loading ? "Loading…" : schedule.paused ? "Paused" : enabled ? "Enabled" : "Execution not activated"}
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">Repeat
          <select disabled={!canConfigure || submitting} className="mt-2 w-full rounded-lg border p-3" value={schedule.frequency} onChange={event => setSchedule({ ...schedule, frequency: event.target.value })}>
            <option value="1h">Every 1 hour</option><option value="2h">Every 2 hours</option>
            <option value="12h">Every 12 hours</option><option value="nightly">Every night</option>
          </select>
        </label>
        {schedule.frequency==="nightly"&&<label className="block text-sm font-medium">Run at (UK time)
          <input disabled={!canConfigure || submitting} type="time" className="mt-2 w-full rounded-lg border p-3" value={schedule.time} onChange={event => setSchedule({ ...schedule, time: event.target.value })}/>
        </label>}
      </div>
      <fieldset><legend className="text-sm font-medium">Stores ({schedule.stores.length} selected)</legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Object.entries(labels).map(([code,name])=>
          <label key={code} className="flex items-center gap-2 rounded-lg border px-3 py-3 text-sm">
            <input type="checkbox" disabled={!canConfigure || submitting} checked={schedule.stores.includes(code)} onChange={event => setSchedule({ ...schedule, stores: event.target.checked ? [...schedule.stores, code] : schedule.stores.filter(store => store !== code) })}/>
            {name}
          </label>)}</div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <button type="button" disabled={!canConfigure || submitting || !schedule.stores.length} onClick={() => void saveSchedule(schedule)} className="rounded-lg border px-5 py-2.5 text-sm disabled:opacity-50">Save changes</button>
        <button type="button" disabled={!canConfigure || submitting || !schedule.stores.length} onClick={() => void saveSchedule({ ...schedule, paused: !schedule.paused })} className="rounded-lg border px-5 py-2.5 text-sm disabled:opacity-50">{schedule.paused ? "Resume schedule" : "Pause schedule"}</button>
        <button type="button" disabled={!canConfigure || submitting || progress?.active || !schedule.stores.length} onClick={() => void runNow("preview")} className="rounded-lg border px-5 py-2.5 text-sm disabled:opacity-50">Preview</button>
        <button type="button" disabled={!canConfigure || !canReceive || submitting || progress?.active || !schedule.stores.length} onClick={() => void runNow("execute")} className="rounded-lg border px-5 py-2.5 text-sm disabled:opacity-50">Run Now</button>
      </div>
      {!canConfigure && !loading && <p className="text-sm text-amber-800">The Till Receive worker or schedule storage is unavailable.</p>}
      {progress?.active && <div role="status" className="rounded-lg border p-4 space-y-3 text-sm">
        <div className="font-semibold">{progress.mode === "scheduled" ? "Scheduled Till Receive in progress" : progress.mode === "preview" ? "Till Receive preview in progress" : "Manual Till Receive in progress"} · {progress.completed}/{progress.total} completed</div>
        {progress&&<><div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-emerald-600 transition-all" style={{width:`${progress.total?Math.round(progress.completed/progress.total*100):0}%`}}/></div>
        <div className="grid gap-2 sm:grid-cols-2">{progress.stores.map(store=>{const result=progress.results.find(r=>r.store===store);const state=result?result.status:progress.current===store?"running":"waiting";return <div key={store} className="rounded border p-2"><span className="font-medium">{labels[store]||store}</span> · <span className={state==="success"?"text-green-700":state==="failed"?"text-red-700":"text-slate-600"}>{state==="running"?"Running…":state==="waiting"?"Waiting":state==="success"?"Success":"Failed"}</span></div>})}</div></>}
      </div>}
      {message&&<p role="status" className="rounded-lg bg-slate-100 p-3 text-sm">{message}</p>}
      {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    </section>
    <section className="rounded-xl border bg-white p-5 text-slate-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Execution history</h3>
        <button className="rounded border px-3 py-1.5 text-sm" onClick={()=>void refresh().catch(e=>setError(String(e)))}>Refresh</button>
      </div>
      {history.length===0?<p className="text-sm text-slate-500">No activity recorded yet.</p>:
        <div className="space-y-3">{history.slice(0,20).map((entry,index)=><div className="rounded-lg border p-3" key={entry.at+index}>
          <p className="text-sm"><strong>{labels[entry.store]||entry.store}</strong> · {entry.mode} ·
            <span className={entry.status==="success"?"text-green-700":"text-red-700"}> {entry.status}</span> · {new Date(entry.at).toLocaleString()}</p>
        </div>)}</div>}
    </section>
  </div>;
}
