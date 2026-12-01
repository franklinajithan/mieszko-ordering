'use client';

import { useEffect, useState } from 'react';
import { assetPath, type PromotionRow } from '@/lib/promotions/validation';

type Alias = { itemCode: string; barcode: string };
type Candidate = {
  productId: number; name: string; brand: string; weight: string; unit: string; image: string; imageCode?: string;
  aliases: Alias[]; suppliers: { name: string; code: string }[];
};

const control = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50';

export function ProductPicker({
  disabled, onAdd, initialQuery = '', brandId, allowMissing = false, openLabel = 'Search catalogue', actionLabel = 'Add selected',
}: {
  disabled: boolean; onAdd: (rows: PromotionRow[]) => void; initialQuery?: string;
  brandId?: number; allowMissing?: boolean; openLabel?: string; actionLabel?: string;
}) {
  const [missingImage, setMissingImage] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Candidate[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Record<number, { candidate: Candidate; alias: Alias }>>({});
  const [choices, setChoices] = useState<Record<number, Alias>>({});

  useEffect(() => {
    if (!open || (!brandId && !missingImage && query.trim().length < 2)) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ q: query.trim(), page: String(page) });
        if (brandId) params.set('brand', String(brandId));
        if (missingImage) params.set('image', 'missing');
        const response = await fetch('/api/promotion-posters?' + params, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setResult(data.rows);
        setHasNext(data.hasNext);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Search failed');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, page, query, brandId, missingImage]);

  function toggle(candidate: Candidate, alias: Alias) {
    setSelected(previous => {
      const next = { ...previous };
      if (next[candidate.productId]) delete next[candidate.productId];
      else next[candidate.productId] = { candidate, alias };
      return next;
    });
  }

  async function addSelected() {
    setAdding(true);
    setError('');
    try {
      const rows: PromotionRow[] = [];
      for (const { candidate, alias } of Object.values(selected)) {
        let image = candidate.image;
        if (image && !assetPath.test(image)) {
          const res = await fetch(image);
          if (!res.ok || !assetPath.test(new URL(res.url).pathname + new URL(res.url).search)) {
            image = '';
          } else {
            const url = new URL(res.url);
            image = url.pathname + url.search;
          }
        }
        rows.push({
          id: crypto.randomUUID(), productId: candidate.productId, ...alias, name: candidate.name,
          brand: candidate.brand, weight: candidate.weight, image,
          imageCode: candidate.imageCode ?? undefined, price: '',
          start: '', end: '', open: false, unit: candidate.unit,
        });
      }
      if (rows.length) onAdd(rows);
      setSelected({});
      setOpen(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to add products');
    } finally {
      setAdding(false);
    }
  }

  return <section className="space-y-3 rounded-xl border bg-white p-4">
    <button className={control} disabled={disabled || adding} onClick={()=>setOpen(!open)} aria-expanded={open}>
      {open ? 'Close product search' : openLabel}
    </button>
    {open && <>
      <input className={control+' w-full max-w-md'} aria-label="Search product catalogue" placeholder="Name, ItemCode, barcode, brand or supplier code"
        maxLength={100} value={query} onChange={event=>{ setQuery(event.target.value); setPage(1); setResult([]); setHasNext(false); setLoading(false); }}/>
      {allowMissing&&<label className="ml-2 inline-flex gap-2 text-sm"><input type="checkbox" checked={missingImage}
        onChange={event=>{setMissingImage(event.target.checked);setPage(1);setResult([]);setHasNext(false);setLoading(false);}}/>Missing images only</label>}
      <p role="status" className="text-sm">{error || (loading ? 'Searching…' : !brandId && query.trim().length < 2 ? 'Enter two or more characters.' : !result.length ? 'No matching products.' : '')}</p>
      {result.length > 0 && <div className="max-h-72 overflow-auto"><table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-slate-100"><tr>{['Select', 'Product', 'ItemCode / Barcode', 'Brand / Weight', 'Supplier'].map(value=><th className="p-2" key={value}>{value}</th>)}</tr></thead>
        <tbody>{result.map(candidate=>{
          const selection = selected[candidate.productId];
          const chosenAlias = selection?.alias ?? choices[candidate.productId];
          const chosen = chosenAlias
            ? candidate.aliases.findIndex(item => item.itemCode === chosenAlias.itemCode && item.barcode === chosenAlias.barcode)
            : candidate.aliases.length === 1 ? 0 : -1;
          const alias = candidate.aliases[chosen];
          return <tr className="border-t" key={candidate.productId}>
            <td className="p-2"><input type="checkbox" aria-label={'Select '+candidate.name} checked={Boolean(selection)} disabled={disabled || adding || !alias} onChange={()=>toggle(candidate, alias)}/></td>
            <td className="p-2"><div className="flex items-center gap-2">{candidate.image&&<img src={candidate.image} className="h-9 w-9 object-contain" loading="lazy" alt=""/>}{candidate.name}</div></td>
            <td className="p-2"><select className={control} aria-label={'Choose ItemCode and barcode for '+candidate.name} value={chosen}
              disabled={adding || Boolean(selection)} onChange={event=>setChoices(previous=>({ ...previous, [candidate.productId]: candidate.aliases[Number(event.target.value)] }))}>
              <option value={-1} disabled>Choose identifier</option>
              {candidate.aliases.map((item, index)=><option value={index} key={item.itemCode+'/'+item.barcode}>{item.itemCode} / {item.barcode || 'No barcode'}</option>)}
            </select></td>
            <td className="p-2">{[candidate.brand, candidate.weight].filter(Boolean).join(' · ') || '—'}</td>
            <td className="p-2">{candidate.suppliers.map(supplier=>supplier.name+' · '+supplier.code).join(', ') || '—'}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      <div className="flex flex-wrap items-center gap-2">
        <button className={control} disabled={loading||adding||page===1} onClick={()=>setPage(page-1)}>Previous products</button>
        <button className={control} disabled={loading||adding||!hasNext} onClick={()=>setPage(page+1)}>Next products</button>
        <button className="rounded bg-emerald-700 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={disabled||adding||!Object.keys(selected).length}
          onClick={()=>void addSelected()}>{adding ? 'Adding products…' : actionLabel+' ('+Object.keys(selected).length+')'}</button>
        {Object.keys(selected).length>0&&<button className={control} disabled={adding} onClick={()=>setSelected({})}>Clear selection</button>}
      </div>
    </>}
  </section>;
}
