'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { ProductPicker } from '../promotion-posters/product-picker';
import BulkImport, { compressProductImage } from '../promotion-posters/bulk-import';
import type { PromotionRow } from '@/lib/promotions/validation';

type PendingImage = { barcode: string; filename: string; image: string; matches: number };
const control = 'inline-flex rounded border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-40';

export default function ProductImageLibrary() {
  const [rows, setRows] = useState<PromotionRow[]>([]);
  const [page, setPage] = useState(1);
  const [showUnmatched, setShowUnmatched] = useState(false);
  const [hasNext, setHasNext] = useState(false);
  const [pending, setPending] = useState<PendingImage[]>([]);
  const [status, setStatus] = useState('');
  const [pendingError, setPendingError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [pendingLoading, setPendingLoading] = useState(false);

  useEffect(() => {
    if (!showUnmatched) return;
    const controller = new AbortController();
    void (async () => {
      setPendingLoading(true);
      setPendingError('');
      try {
        const res = await fetch('/api/promotion-images?unmatched=1&page=' + page, { signal: controller.signal });
        const result = await res.json();
        if (!res.ok) throw Error(result.error);
        setPending(result.rows);
        setHasNext(result.hasNext);
      } catch (error) {
        if (!controller.signal.aborted) setPendingError(error instanceof Error ? error.message : 'Unable to load images');
      } finally {
        if (!controller.signal.aborted) setPendingLoading(false);
      }
    })();
    return () => controller.abort();
  }, [page, reload, showUnmatched]);

  async function upload(row: PromotionRow, file: File) {
    const code = row.barcode || row.itemCode;
    if (!code) { setStatus('Choose a catalogue identifier first'); return; }
    setBusy(true);
    setStatus('Uploading '+row.name+'…');
    try {
      const image = await compressProductImage(file);
      const response = await fetch('/api/promotion-images', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barcode: code, filename: code+'.webp', image, replace: true }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      setRows(previous=>previous.map(current=>current.id===row.id?{...current,image:result.image}:current));
      setStatus('Saved image for '+row.name);
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Image upload failed'); }
    finally { setBusy(false); }
  }

  return <AppShell title="Product Image Library" description="Find catalogue images and upload print-ready replacements">
    <div className="space-y-4">
      <BulkImport imagesOnly disabled={busy}/>
      <ProductPicker allowMissing disabled={busy} actionLabel="Show selected" onAdd={products=>setRows(previous=>{
        const known = new Set(previous.map(row=>row.productId));
        return [...previous,...products.filter(row=>!known.has(row.productId))];
      })}/>
      <p role="status">{status}</p>
      {rows.length > 0 && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map(row=><article key={row.id} className="space-y-2 rounded-xl border bg-white p-4">
          <div className="flex h-36 items-center justify-center rounded bg-slate-50">
            {row.image ? <img src={row.image} alt={row.name} className="h-full w-full object-contain" loading="lazy"/>
              : <span className="text-sm text-slate-600">Missing image</span>}
          </div>
          <h2 className="font-semibold">{row.name}</h2>
          <p className="text-sm text-slate-600">{[row.itemCode,row.barcode,row.brand].filter(Boolean).join(' · ')}</p>
          <label className={control}>{row.image ? 'Replace image' : 'Upload image'}<input disabled={busy} className="sr-only"
            aria-label={'Upload image for '+row.name} type="file" accept=".webp,.png,.jpg,.jpeg"
            onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void upload(row,file);}}/></label>
        </article>)}
      </div>}
      <section className="space-y-3 rounded-xl border bg-white p-4">
        <div className="flex gap-2">
          <button className={control} onClick={()=>setShowUnmatched(!showUnmatched)} aria-expanded={showUnmatched}>{showUnmatched?'Hide':'Show'} unmatched uploads</button>
          {showUnmatched&&<button className={control} onClick={()=>setReload(reload+1)} disabled={pendingLoading}>Refresh</button>}
        </div>
        {showUnmatched&&<>
          {(pendingLoading||pendingError||!pending.length)&&<p role="status" className="text-sm">{pendingLoading?'Loading uploads…':pendingError||'No unmatched uploads.'}</p>}
          {pending.length>0&&<ul className="max-h-96 divide-y overflow-auto">
            {pending.map(entry=><li className="flex items-center gap-3 py-2 text-sm" key={entry.barcode}>
              <img src={entry.image} alt="" className="h-10 w-10 object-contain" loading="lazy"/>
              <span>{entry.filename} · {entry.matches===0?'No catalogue match':'Matches multiple products'}</span>
            </li>)}
          </ul>}
          <div className="flex gap-2">
            <button className={control} disabled={page===1||pendingLoading} onClick={()=>setPage(page-1)}>Previous uploads</button>
            <button className={control} disabled={!hasNext||pendingLoading} onClick={()=>setPage(page+1)}>Next uploads</button>
          </div>
        </>}
      </section>
    </div>
  </AppShell>;
}
