'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { ProductPicker } from '../promotion-posters/product-picker';
import { productTransferKey, type PromotionRow } from '@/lib/promotions/validation';

type Brand = { id: number; name: string; product_count: number };
type Product = { id: number; name: string; item_codes: string; barcodes: string };
const control = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-40';
const primary = 'rounded bg-emerald-700 px-3 py-2 text-sm text-white disabled:opacity-40';

export default function BrandsPage() {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [brandId, select] = useState(0);
  const [brand, setBrand] = useState<{ name: string; aliases: string[] | null }>();
  const [productPage, setProductPage] = useState(1);
  const [productNext, setProductNext] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [name, setName] = useState('');
  const [newName, setNewName] = useState('');
  const [action, setAction] = useState('rename');
  const [target, setTarget] = useState('');
  const [version, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/promotion-brands?' + new URLSearchParams({ q: query, page: String(page) }), { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        setBrands(data.rows);
        setHasNext(data.hasNext);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Unable to load brands');
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [page, query, version]);

  useEffect(() => {
    if (!brandId) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch('/api/promotion-brands?brand=' + brandId + '&page=' + productPage, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        setBrand(data.brand);
        setProducts(data.rows);
        setProductNext(data.hasNext);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Unable to load products');
      }
    })();
    return () => controller.abort();
  }, [brandId, productPage, version]);

  function open(id: number) {
    select(id);
    setBrand(undefined);
    setProducts([]);
    setProductPage(1);
    setSelected(new Set());
    setTarget('');
  }

  async function write(payload: object, message: string, showResult = false) {
    setError('');
    setStatus('');
    setBusy(true);
    try {
      const response = await fetch('/api/promotion-brands', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      if (showResult) open(data.id);
      setSelected(new Set());
      setNewName('');
      setName('');
      refresh(previous=>previous+1);
      setStatus(message);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to save brand');
    } finally { setBusy(false); }
  }

  function sendToPosters(rows: PromotionRow[]) {
    try {
      sessionStorage.setItem(productTransferKey, JSON.stringify(rows));
      window.location.assign('/promotion-posters');
    } catch { setError('The browser could not transfer products. Add a smaller selection.'); }
  }

  return <AppShell title="Brands" description="Manage canonical product brands and their aliases">
    <div className="space-y-4">
      <p role="status" className={error?'text-red-700':'text-emerald-800'}>{error||status}</p>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(260px,350px)_1fr]">
        <section className="space-y-3 rounded-xl border bg-white p-4">
          <h2 className="font-semibold">Brand catalogue</h2>
          <label className="block text-sm">Search brands and aliases
            <input className={control+' block w-full'} value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}}/>
          </label>
          <ul className="max-h-96 divide-y overflow-auto">
            {brands.map(item=><li key={item.id}><button type="button" disabled={busy} aria-pressed={brandId===item.id}
              className={'flex w-full justify-between px-2 py-2 text-left text-sm '+(brandId===item.id?'bg-emerald-50':'')}
              onClick={()=>open(item.id)}><span>{item.name}</span><span>{item.product_count}</span></button></li>)}
          </ul>
          {!brands.length&&<p className="text-sm text-slate-600">No brands match your search.</p>}
          <div className="flex gap-2">
            <button className={control} disabled={page<=1} onClick={()=>setPage(page-1)}>Previous brands</button>
            <button className={control} disabled={!hasNext} onClick={()=>setPage(page+1)}>Next brands</button>
          </div>
          <form className="flex flex-wrap items-end gap-2" onSubmit={event=>{event.preventDefault();void write({ action:'create', name },'Brand created',true);}}>
            <label className="text-sm">New brand<input className={control+' block'} maxLength={200} value={name} onChange={event=>setName(event.target.value)}/></label>
            <button className={primary} disabled={busy||!name.trim()}>Create brand</button>
          </form>
        </section>
        {brand&&<section className="space-y-4 rounded-xl border bg-white p-4">
          <h2 className="text-lg font-semibold">{brand.name}</h2>
          {brand.aliases?.length ? <p className="text-sm text-slate-600">Aliases · {brand.aliases.join(', ')}</p> : null}
          <form className="flex flex-wrap items-end gap-2" onSubmit={event=>{
            event.preventDefault();
            if (action==='merge') {
              const destination=brands.find(item=>item.id===Number(target));
              if (destination&&window.confirm('Move products and aliases from '+brand.name+' to '+destination.name+'?')) {
                void write({action,sourceId:brandId,targetId:destination.id},'Brands merged',true);
              }
            } else void write({action,brandId,name:newName},action==='rename'?'Brand renamed':'Alias added');
          }}>
            <label className="text-sm">Manage brand<select className={control+' block'} value={action} onChange={event=>setAction(event.target.value)}>
              <option value="rename">Rename</option><option value="alias">Add alias</option><option value="merge">Merge into another brand</option>
            </select></label>
            {action==='merge' ? <label className="text-sm">Merge target<select className={control+' block'} value={target} onChange={event=>setTarget(event.target.value)}>
              <option value="">Choose a listed brand</option>{brands.filter(item=>item.id!==brandId).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label> : <label className="text-sm">Name<input className={control+' block'} maxLength={200} value={newName} onChange={event=>setNewName(event.target.value)}/></label>}
            <button className={primary} disabled={busy||(action==='merge'?!target:!newName.trim())}>Apply change</button>
            <a className={control} href={'/api/promotion-brands?brand='+brandId+'&format=xlsx'}>Download products</a>
          </form>
          <ProductPicker key={brandId+'-assign'} disabled={busy} actionLabel="Assign selected" onAdd={rows=>{
            const productIds=rows.flatMap(row=>row.productId?[row.productId]:[]);
            if (productIds.length) void write({action:'assign',brandId,productIds},'Brand assigned to '+productIds.length+' products');
          }}/>
          <ProductPicker key={brandId+'-promote'} disabled={busy} brandId={brandId}
            openLabel="Select brand products for a promotion" actionLabel="Add products to promotion" onAdd={sendToPosters}/>
          <div className="max-h-96 overflow-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 bg-slate-100"><tr>{['Select','Product','ItemCodes','Barcodes'].map(value=><th className="p-2" key={value}>{value}</th>)}</tr></thead>
              <tbody>{products.map(product=><tr key={product.id} className="border-t">
                <td className="p-2"><input aria-label={'Select '+product.name+' for removal'} type="checkbox" checked={selected.has(product.id)}
                  onChange={event=>setSelected(previous=>{const next=new Set(previous);if(event.target.checked)next.add(product.id);else next.delete(product.id);return next;})}/></td>
                <td className="p-2">{product.name}</td><td className="p-2">{product.item_codes}</td><td className="p-2">{product.barcodes}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {!products.length&&<p className="text-sm text-slate-600">No assigned products.</p>}
          <div className="flex flex-wrap gap-2">
            <button className={control} disabled={productPage<=1} onClick={()=>setProductPage(productPage-1)}>Previous products</button>
            <button className={control} disabled={!productNext} onClick={()=>setProductPage(productPage+1)}>Next products</button>
            <button className={control+' text-red-700'} disabled={busy||!selected.size}
              onClick={()=>void write({action:'unassign',brandId,productIds:[...selected]},'Brand assignment removed')}>Remove selected assignments</button>
          </div>
        </section>}
      </div>
    </div>
  </AppShell>;
}
