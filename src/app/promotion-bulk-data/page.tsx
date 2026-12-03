'use client';

import {useState, useRef} from 'react';
import * as XLSX from 'xlsx';

type Row = {
  rowNumber:number;
  barcode:string;
  brand:string;
  unit:string;
  weight:string;
  name:string;
  price:string;
  imageFilename:string;
  period:string;
  raw:string[];
};

type Job = {
  id:string;
  filename:string;
  rows:Row[];
  offset:number;
};

type History = {
  import_id:string;
  source_file:string;
  total:number;
  created_at:string;
};

export default function BulkDataPage() {
  const [total,T] = useState(0);
  const [saved,S] = useState(0);
  const [busy,B] = useState(false);
  const [message,M] = useState('');
  const [history,H] = useState<History[]>([]);
  const [canResume,R] = useState(false);

  const job = useRef<Job|null>(null);
  const paused = useRef(false);
  const running = useRef(false);

  async function loadHistory() {
    try {
      const res = await fetch('/api/promotion-bulk-data');
      if (!res.ok) throw Error('History unavailable');
      H(await res.json());
    } catch(e) {
      M(String(e));
    }
  }

  async function processJob() {
    if (running.current || !job.current) return;

    running.current = true;
    paused.current = false;
    B(true);
    R(false);

    const j = job.current;

    try {
      while (j.offset < j.rows.length) {
        if (paused.current) break;

        const batch = j.rows.slice(j.offset,j.offset+50);
        let success = false;

        for(let attempt=0;attempt<3;attempt++) {
          try {
            const res = await fetch('/api/promotion-bulk-data',{
              method:'POST',
              headers:{'Content-Type':'application/json'},
              body:JSON.stringify({
                importId:j.id,
                filename:j.filename,
                rows:batch
              }),
              signal:AbortSignal.timeout(60000)
            });

            if(!res.ok) {
              throw Error('HTTP '+res.status);
            }

            const result = await res.json();

            if(!result.ok || result.saved !== batch.length) {
              throw Error('Incomplete batch response');
            }

            success = true;
            break;
          } catch {
            await new Promise(r=>setTimeout(r,1500));
          }
        }

        if(!success) {
          throw Error('Import paused. Click Resume to retry.');
        }

        j.offset += batch.length;
        S(j.offset);

        M('Saved '+j.offset+' of '+j.rows.length+' products');

        await new Promise(r=>setTimeout(r,100));
      }

      if(j.offset === j.rows.length) {
        M('Import completed successfully. '+j.offset+' records saved.');
        job.current = null;
        await loadHistory();
      } else {
        M('Import paused. Saved records are safe.');
        R(true);
      }
    } catch(e) {
      M(String(e));
      R(true);
    } finally {
      running.current = false;
      B(false);
    }
  }

  async function upload(file:File) {
    if(running.current || job.current) return;

    B(true);
    S(0);
    T(0);
    M('Reading Excel file...');

    try {
      const workbook = XLSX.read(await file.arrayBuffer(),{
        type:'array'
      });

      const sheet = workbook.Sheets[workbook.SheetNames[0]];

      const data = XLSX.utils.sheet_to_json<unknown[]>(sheet,{
        header:1,
        raw:false,
        defval:'',
        blankrows:true
      });

      const rows:Row[] = [];

      data.forEach((line,index)=>{
        const r = line.map(v=>String(v??'').trim());

        if(!r.some(Boolean)) return;

        if(index===0 &&
           /^(barcode|ean|plu|itemcode|item code)$/i.test(r[0])) {
          return;
        }

        rows.push({
          rowNumber:index+1,
          barcode:r[0]||'',
          brand:r[1]||'',
          unit:r[2]||'',
          weight:r[3]||'',
          name:r[4]||'',
          price:r[5]||'',
          imageFilename:r[6]||'',
          period:r[7]||'',
          raw:r
        });
      });

      if(!rows.length) throw Error('No data found');

      job.current = {
        id:crypto.randomUUID(),
        filename:file.name,
        rows,
        offset:0
      };

      T(rows.length);
      await processJob();

    } catch(e) {
      M(String(e));
      B(false);
    }
  }

  const percent = total ? Math.round(saved/total*100):0;

  return (
    <main className="min-h-screen bg-slate-100 p-6">
      <div className="mx-auto max-w-5xl space-y-6">

        <a href="/promotion-posters"
           className="text-sm font-medium text-emerald-700">
          Back to Promotion Posters
        </a>

        <div className="rounded-xl bg-emerald-800 p-7 text-white">
          <h1 className="text-2xl font-bold">
            Bulk Product Data Import
          </h1>
          <p className="mt-2 text-emerald-100">
            Import thousands of products without strict promotion validation.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {[
            ['Total products',total],
            ['Saved to database',saved],
            ['Remaining',total-saved]
          ].map(([label,value])=>(
            <div key={label}
                 className="rounded-xl border bg-white p-5">
              <p className="text-sm text-slate-500">{label}</p>
              <p className="mt-2 text-3xl font-bold">{value}</p>
            </div>
          ))}
        </div>

        <section className="space-y-5 rounded-xl border bg-white p-6">
          <h2 className="text-lg font-semibold">Upload Excel</h2>

          <input type="file"
                 accept=".xlsx,.xls"
                 disabled={busy||canResume}
                 onChange={e=>{
                   const f=e.target.files?.[0];
                   e.target.value='';
                   if(f) void upload(f);
                 }}
                 className="block w-full rounded-lg border p-4"/>

          <div className="flex justify-between text-sm font-medium">
            <span>Import progress</span>
            <span>{percent}%</span>
          </div>

          <div className="h-3 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-emerald-600 transition-all"
                 style={{width:percent+'%'}}/>
          </div>

          <p role="status" className="text-sm">{message}</p>

          <div className="flex gap-3">
            <button disabled={!busy}
                    onClick={()=>{paused.current=true}}
                    className="rounded-lg border px-4 py-2 disabled:opacity-40">
              Pause
            </button>

            <button disabled={busy||!canResume}
                    onClick={()=>void processJob()}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-white disabled:opacity-40">
              Resume
            </button>
          </div>

          <p className="text-sm text-slate-500">
            Keep this page open until the import completes.
            Duplicate and incomplete rows are accepted.
          </p>
        </section>

        <section className="rounded-xl border bg-white p-6">
          <div className="mb-4 flex justify-between">
            <h2 className="font-semibold">Import History</h2>
            <button onClick={()=>void loadHistory()}
                    className="rounded-lg border px-3 py-2">
              Refresh history
            </button>
          </div>

          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100">
                <tr>
                  <th className="p-3">Filename</th>
                  <th className="p-3">Saved rows</th>
                  <th className="p-3">Imported</th>
                </tr>
              </thead>
              <tbody>
                {history.map(h=>(
                  <tr key={h.import_id} className="border-b">
                    <td className="p-3">{h.source_file}</td>
                    <td className="p-3">{h.total}</td>
                    <td className="p-3">
                      {new Date(h.created_at).toLocaleString('en-GB')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
