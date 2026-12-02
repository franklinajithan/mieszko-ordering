'use client';
import {useState, useMemo} from 'react';
import { parseOffer, posterErrors, rowMessage, type PromotionRow as Row } from '@/lib/promotions/validation';
import type { PosterFormat } from './poster-download';
import { BrandSuggestions } from './brand-suggestions';
import { BulkEdit } from './bulk-edit';
import { ProductPicker } from './product-picker';
import { usePromotionDraft } from './use-promotion-draft';
import BulkImport, {compressProductImage, normalizeDetails} from './bulk-import';
import { AppShell } from '@/components/layout/app-shell';
import { Barcode, Plus, History, Printer, Save, Package, Upload, ImageOff, Trash2, CalendarDays } from 'lucide-react';
export default function Page(){
 const draft = usePromotionDraft();
 const { rows, batchId, editRows:S } = draft;
 const [barcode,B]=useState(''),[msg,M]=useState(''),[loading,Q]=useState(false),[history,H]=useState(false);
 const busy = loading || draft.recovering || draft.status === 'Saving';
 const [batches,setBatches]=useState<{id:string;created_at:string;updated_at:string;count:number}[]>([]);
 const [downloadSaved, setDownloadSaved] = useState(false);
 const [selected, setSelected] = useState<Set<string>>(new Set());
 const [brand, setBrand] = useState('');
 const [brandQuery, setBrandQuery] = useState('');
 const [filter, setFilter] = useState('');
 const brands = useMemo(() => [...new Set(rows.map(row => row.brand).filter(Boolean))].sort(), [rows]);
 const visible = useMemo(() => {
   const term = filter.trim().toLowerCase();
   return rows.filter(row => (!brand || brand === row.brand) &&
     (!term || [row.name, row.itemCode, row.barcode].some(value => value?.toLowerCase().includes(term))));
 }, [brand, filter, rows]);
 const selectedCount = rows.filter(row => selected.has(row.id)).length;
 const allVisibleSelected = visible.length > 0 && visible.every(row => selected.has(row.id));
 function select(ids: string[], checked: boolean) {
   setSelected(previous => {
     const next = new Set(previous);
     for (const id of ids) {
       if (checked) next.add(id);
       else next.delete(id);
     }
     return next;
   });
 }
 const patch=(id:string,p:Partial<Row>)=>S(a=>a.map(r=>r.id===id?{...r,...p}:r));
 async function add(){if(busy||history||!/^[a-zA-Z0-9_-]{1,100}$/.test(barcode.trim()))return;Q(true);try{const res=await fetch('/api/promotion-posters?barcode='+encodeURIComponent(barcode.trim()));const d=await res.json();if(!res.ok)throw Error(d.error||'Lookup failed');S(a=>[...a,normalizeDetails({id:crypto.randomUUID(),barcode:d.barcode,itemCode:d.itemCode,productId:d.productId,imageCode:d.imageCode,name:d.name||'',brand:d.brand||'',weight:d.weight||'',image:d.image||'',price:'',start:new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(new Date()),end:'',open:false,unit:d.unit||'EACH'})]);B('');M(d.matches?.length>1?'Choose product name manually: '+d.matches.join(' / '):'');}catch(e){M(String(e));}finally{Q(false);}}
 async function save(){ await draft.save(); }
 async function load(){if(busy)return;Q(true);try{const res=await fetch('/api/promotion-posters');if(!res.ok)throw Error('History failed');setBatches(await res.json());H(true);}catch(e){M(String(e));}finally{Q(false);}}
 async function openBatch(id:string){
   if(draft.dirty && !window.confirm('Discard unsaved changes and open this batch?')) return;
   Q(true);
   try {
     const res=await fetch('/api/promotion-posters?batch='+encodeURIComponent(id));
     const d=await res.json();
     if(!res.ok)throw Error(d.error||'Unable to open batch');
     draft.openDraft({id, revision:d.revision ?? null, rows:d.payload.map(normalizeDetails), canReprint:d.canReprint});
     H(false);
     setSelected(new Set());setBrand('');setFilter('');setDownloadSaved(Boolean(d.canReprint));
     M('Saved batch opened for editing');
   }catch(e){M(String(e));}finally{Q(false);}
 }
 const duplicateCounts = useMemo(() => {
   const counts = new Map<string, number>();
   for (const row of rows) for (const key of duplicateKeys(row)) counts.set(key, (counts.get(key) ?? 0) + 1);
   return counts;
 }, [rows]);
 const duplicate = (row: Row) => duplicateKeys(row).some(key => (duplicateCounts.get(key) ?? 0) > 1);
 async function output(reprint = false, format?: PosterFormat) {
   const chosen = format && selectedCount ? rows.filter(row=>selected.has(row.id)) : rows;
   const validationRows = reprint ? chosen : rows;
   const chosenIds = new Set(validationRows.map(row=>row.id));
   const errors = rows.flatMap((row, index)=>chosenIds.has(row.id)
     ? posterErrors(row).map(message=>rowMessage(row, index, message)) : []);
   M(errors.join('\n'));
   if (errors.length) return;
   Q(true);
   try {
     if (!reprint) {
       const revision = await draft.save();
       if (!revision) return;
       const response = await fetch('/api/promotion-register/finalise', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ id: batchId, revision }),
       });
       const result = await response.json();
       if (!response.ok) throw new Error((result.errors ?? [result.error]).join('\n'));
       draft.markFinalised(revision);
     }
     if (format) {
       const { downloadPosters } = await import('./poster-download');
       await downloadPosters(chosen, format, M);
       M('Downloaded '+chosen.length+' poster'+(chosen.length===1?'':'s'));
       return;
     }
     const images = [...document.querySelectorAll<HTMLImageElement>('.poster-print img')];
     for (let start = 0; start < images.length; start += 12) {
       await Promise.all(images.slice(start, start + 12).map(image => image.decode()));
     }
     window.print();
   } catch (error) { M(error instanceof Error ? error.message : 'Unable to prepare posters'); }
   finally { Q(false); }
 }
 const fields=['name','brand','weight','price'] as const;
 const fieldClass="w-full min-w-0 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50";
 const uk=(v:string)=>v?v.split('-').reverse().join('/'):'';
 function dateField(r:Row,k:'start'|'end'){return <div className="relative flex h-10 items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 text-sm tabular-nums"><CalendarDays className="h-4 w-4 shrink-0 text-slate-400"/><span className="whitespace-nowrap">{k==='end'&&r.open?'No end date':uk(r[k])||'Select date'}</span><input aria-label={k+' date for '+r.name} type="date" className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default" style={{colorScheme:'light'}} disabled={history||loading||draft.recovering||(k==='end'&&r.open)} value={r[k]} onClick={e=>{try{e.currentTarget.showPicker()}catch{}}} onChange={e=>patch(r.id,{[k]:e.target.value})}/></div>}
 async function rowImage(row: Row, file: File) {
   const code = row.barcode || row.itemCode;
   if (!code) { M('Add a verified product identifier before uploading an image'); return; }
   try {
     const image = await compressProductImage(file);
     const response = await fetch('/api/promotion-images', {
       method:'POST', headers:{'Content-Type':'application/json'},
       body:JSON.stringify({barcode:code,filename:code+'.webp',image,replace:true}),
     });
     const result = await response.json();
     if (!response.ok) throw Error(result.error || 'Image upload failed');
     patch(row.id,{image:result.image});
     M('Image saved for '+code);
   } catch (error) { M(error instanceof Error ? error.message : String(error)); }
 }


 return <AppShell title="Promotion Posters" description="Create, manage and print in-store promotional offers."><div className="space-y-5"><style>{`@media screen{.poster-print{display:none}}@media print{@page{size:A4 landscape;margin:8mm}body *{visibility:hidden}.poster-print,.poster-print *{visibility:visible}.poster-print{position:absolute;left:0;top:0;width:100%;background:white;color:black;print-color-adjust:exact}.poster{break-after:page;break-inside:avoid;height:190mm;box-sizing:border-box}.poster:last-child{break-after:auto}}`}</style>
 <section className="rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-800 p-7 text-white shadow-sm"><div className="flex items-center gap-3"><Barcode className="h-8 w-8"/><h2 className="text-2xl font-semibold">Promotion workspace</h2></div><p className="mt-2 text-sm text-emerald-100">Scan products, set individual offer periods and print shelf-ready posters.</p></section><BulkImport disabled={loading||draft.recovering} onImport={items=>{S(prev=>[...prev,...items]);H(false)}}/><div className="grid gap-3 sm:grid-cols-3">{[["Products in view",rows.length],["Images ready",rows.filter(r=>r.image).length],["Open-ended offers",rows.filter(r=>r.open).length]].map(([label,value])=><div key={label} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm"><p className="text-sm text-zinc-500">{label}</p><p className="mt-1 text-2xl font-semibold">{value}</p></div>)}</div><section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm"><div className="mb-3 flex items-center gap-2 font-semibold"><Barcode className="h-5 w-5 text-emerald-700"/> Add products</div><div className="flex gap-3 flex-wrap"><input className="w-64 rounded-lg border border-zinc-300 bg-white px-3 py-2 focus:ring-2 focus:ring-emerald-500" placeholder="Barcode or ItemCode" value={barcode} onChange={e=>B(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void add()}}/><button className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium hover:bg-zinc-50 disabled:opacity-40" disabled={busy||history} onClick={add}><Plus className="h-4 w-4"/>Add product</button><button className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-40" disabled={busy||history||(!rows.length&&!batchId)} onClick={save}><Save className="h-4 w-4"/>{busy?'Please wait…':'Save Data'}</button><button className="border rounded p-2" disabled={busy||history||!rows.length} onClick={()=>void output()}><Printer className="h-4 w-4"/>Finalise and Print / PDF</button>{batchId&&draft.canReprint&&!history&&<button className="border rounded p-2" disabled={busy||!rows.length} onClick={()=>void output(true)}>Reprint saved posters</button>}<button className="border rounded p-2" disabled={busy} onClick={load}><History className="h-4 w-4"/>History</button><button className="border rounded p-2" disabled={busy} onClick={()=>{if(draft.dirty&&!window.confirm('Discard unsaved changes and start a new batch?'))return;draft.openDraft({id:'',revision:null,rows:[]});setSelected(new Set());setBrand('');setFilter('');setDownloadSaved(false);H(false);M('')}}>New batch</button></div>{batchId&&<p role="status" className="mt-3 text-sm">{draft.status}{draft.lastSaved&&' · Last saved '+draft.lastSaved.toLocaleString('en-GB',{timeZone:'Europe/London'})}</p>}{draft.localRecoveryFailed&&<p className="text-sm text-amber-800">Browser draft recovery is unavailable. Save before refreshing.</p>}{(draft.error||msg)&&<p role="status" className="mt-3 max-h-48 overflow-auto whitespace-pre-line rounded-lg bg-zinc-100 p-3 text-sm">{draft.error||msg}</p>}</section>{!history&&<ProductPicker disabled={loading||draft.recovering} onAdd={items=>S(previous=>[...previous,...items])}/>} {history?<section className="rounded-xl border border-zinc-200 bg-white p-4"><h2 className="font-semibold mb-3">Saved promotion batches</h2>{batches.map(b=><div key={b.id} className="flex items-center justify-between border-b py-3"><div><p>{b.count} products · {new Date(b.created_at).toLocaleString("en-GB")}</p><p className="text-xs text-slate-500">Updated: {new Date(b.updated_at).toLocaleString("en-GB")}</p></div><button disabled={busy} className="rounded-lg border px-3 py-2 text-emerald-700" onClick={()=>openBatch(b.id)}>Open / Edit</button></div>)}</section>:<section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm"><div className="border-b border-zinc-200 p-4"><h2 className="font-semibold">{history?"Promotion history":"Current promotion batch"}</h2><p className="text-sm text-zinc-500">{rows.length} products{rows.some(duplicate)&&<span className="ml-3 text-red-700">{rows.filter(duplicate).length} duplicate rows — review before printing</span>}</p></div>
 <BrandSuggestions query={brandQuery}/>
 <BulkEdit count={selectedCount} disabled={loading||draft.recovering} brands={brands} brand={brand} filter={filter}
   onBrand={setBrand} onFilter={setFilter}
   onApply={change=>S(previous=>previous.map(row=>selected.has(row.id)?{...row,...change}:row))}
   onPaste={patches=>S(previous=>{
     let position = 0;
     return previous.map(row=>selected.has(row.id)?{...row,...patches[position++]}:row);
   })}
   onRemove={()=>{S(previous=>previous.filter(row=>!selected.has(row.id)));setSelected(new Set());}}
   onDuplicate={()=>S(previous=>[...previous,...previous.filter(row=>selected.has(row.id)).map(row=>({...row,id:crypto.randomUUID()}))])}/>
 <div className="max-h-[calc(100dvh-230px)] min-h-[240px] overflow-auto"><table className="w-full min-w-[1550px] table-fixed border-collapse text-sm"><colgroup>{[52,135,120,120,260,150,90,115,145,145,100,110,65].map((w,i)=><col key={i} style={{width:w}}/>)}</colgroup><thead className="sticky top-0 z-10 bg-slate-100 text-slate-600 shadow-sm"><tr><th className="p-3"><input type="checkbox" aria-label="Select filtered rows" checked={allVisibleSelected} disabled={loading||!visible.length} onChange={event=>select(visible.map(row=>row.id), event.target.checked)}/></th>{['Barcode / PLU','ItemCode','Product image','Product name','Brand','Weight','Offer price','Start date','End date','Open-ended','Unit','Action'].map(k=><th key={k} className="px-3 py-3 text-left text-xs font-semibold">{k}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.id} className={duplicate(r)?"border-b border-red-200 bg-red-50 hover:bg-red-100":"border-b border-slate-200 odd:bg-white even:bg-slate-50/70 hover:bg-emerald-50/40"}><td className="p-3"><input type="checkbox" aria-label={'Select row '+(r.itemCode||r.barcode||r.name)} checked={selected.has(r.id)} disabled={loading} onChange={event=>select([r.id], event.target.checked)}/></td><td className="px-3 py-3 font-medium tabular-nums">{r.barcode}<div className="text-xs text-slate-500">{r.created}</div>{r.importWarnings?.length ? <details className="text-xs text-amber-800"><summary>Import warnings</summary><ul>{r.importWarnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul></details> : null}{duplicate(r)&&<span className="text-xs font-medium text-red-700">Duplicate</span>}</td><td className="px-3 py-3 text-sm font-medium text-slate-700">{r.itemCode||"—"}</td><td className="px-2 py-3"><div className="flex flex-col items-center gap-1.5"><div className="flex h-16 w-16 items-center justify-center rounded-lg border border-slate-200 bg-white p-1">{r.image?<img src={r.image} loading="lazy" alt={r.name||'Product'} className="h-full w-full object-contain"/>:<ImageOff className="h-6 w-6 text-slate-400"/>}</div>{!history&&<label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"><Upload className="h-3 w-3"/>{r.image?'Replace':'Upload image'}<input className="sr-only" disabled={loading||draft.recovering} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void rowImage(r,f);e.target.value=''}}/></label>}{!r.image&&<span className="text-xs text-amber-700">Missing image</span>}</div></td>{fields.map(k=><td key={k} className="px-2 py-3">{k==='name'?<textarea aria-label={k} title={r[k]} rows={2} className={fieldClass+' resize-y leading-5'} disabled={history||loading||draft.recovering} value={r[k]} onChange={e=>patch(r.id,{[k]:e.target.value})}/>:<input aria-label={k} list={k==='brand'?'promotion-brand-suggestions':undefined} className={fieldClass}
   disabled={history||loading||draft.recovering} value={r[k]} onFocus={()=>{if(k==='brand')setBrandQuery(r[k]);}}
   onChange={e=>{if(k==='brand')setBrandQuery(e.target.value);patch(r.id,{[k]:e.target.value});}}/>}</td>)}<td className="px-2 py-3">{dateField(r,'start')}</td><td className="px-2 py-3">{dateField(r,'end')}</td><td className="px-2 py-3 text-center"><label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" className="h-4 w-4 accent-emerald-700" disabled={history||loading||draft.recovering} checked={r.open} onChange={e=>patch(r.id,{open:e.target.checked})}/>{r.open?'Yes':'No'}</label></td><td className="px-2 py-3"><select className={fieldClass} disabled={history||loading||draft.recovering} value={r.unit} onChange={e=>patch(r.id,{unit:e.target.value})}>{Array.from(new Set(['EACH','KG','PACK',r.unit])).map(u=><option key={u}>{u}</option>)}</select></td><td className="px-2 py-3"><button title="Remove from batch" aria-label="Remove from batch" disabled={history||loading||draft.recovering} className="rounded-md p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-40" onClick={()=>S(a=>a.filter(x=>x.id!==r.id))}><Trash2 className="h-4 w-4"/></button></td></tr>)}</tbody></table></div>
 {rows.length>0&&!visible.length&&<p className="p-5 text-sm">No rows match these filters.</p>}{!rows.length&&<div className="flex flex-col items-center gap-2 py-16 text-center"><Package className="h-10 w-10 text-zinc-300"/><p className="font-semibold text-zinc-700">No products yet</p><p className="text-sm text-zinc-500">Scan a barcode or enter an ItemCode above to start your promotion batch.</p></div>}</section>}{!history&&<div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg print:hidden"><span className="text-sm text-slate-600">{rows.length} products · {rows.filter(r=>!r.image).length} missing images</span><div className="flex flex-wrap items-center gap-2">
 {batchId&&draft.canReprint&&<label className="flex gap-1 text-sm"><input type="checkbox" checked={downloadSaved} onChange={event=>setDownloadSaved(event.target.checked)} disabled={busy}/>Reprint downloads</label>}
 {(['pdf','jpg','png'] as const).map(format=><button key={format} type="button" className="rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-40"
   disabled={busy||!rows.length} onClick={()=>void output(downloadSaved&&draft.canReprint, format)}>
   {format!=='pdf'&&(selectedCount||rows.length)>1 ? 'ZIP ' : 'Download '}{format.toUpperCase()}{selectedCount>0?' selected':''}
 </button>)}
 <button disabled={busy||(!rows.length&&!batchId)} onClick={save} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"><Save className="h-4 w-4"/>Save Data</button><button disabled={busy||!rows.length} onClick={()=>void output()} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm"><Printer className="h-4 w-4"/>Finalise and Print / PDF</button></div>{msg&&<p role="status" className="w-full text-sm">{msg}</p>}</div>}<div className="poster-print">{rows.map(r=><section key={r.id} data-poster-row={r.id} className="poster" style={{border:'6px solid #c90000',borderRadius:20,padding:24,fontFamily:'Arial, sans-serif',boxSizing:'border-box',display:'flex',flexDirection:'column',justifyContent:'space-between'}}><header style={{display:'flex',justifyContent:'space-between',fontSize:26,fontWeight:800}}><span style={{color:'#c90000'}}>POLSKIE SUPERMARKETY MIESZKO</span><span style={{background:'#c90000',color:'white',padding:12,borderRadius:12}}>Promotion Period: {r.open?'Until Further Notice':uk(r.start)+' – '+uk(r.end)}</span></header><div style={{display:'flex',alignItems:'center',justifyContent:'space-around',flex:1}}>{r.image&&<img src={r.image} alt="" style={{width:'45%',height:'105mm',objectFit:'contain'}}/>}<div style={{background:'#ffdf00',borderRadius:'50%',padding:35,textAlign:'center',fontWeight:900,fontSize:r.price.length>10?62:90}}>{parseOffer(r.price)?.label}<div style={{background:'#c90000',color:'white',fontSize:28}}>{r.unit}</div></div></div><footer style={{display:'flex',justifyContent:'space-between',gap:20,fontSize:26,fontWeight:700,overflowWrap:'anywhere'}}><span>{r.barcode}</span><span>{r.name.toUpperCase()}<br/>{[r.weight,r.brand].filter(Boolean).join(' / ')}</span></footer></section>)}</div></div></AppShell>
}


function duplicateKeys(row: Row) {
  return [
    row.barcode && 'barcode:' + row.barcode,
    row.itemCode && 'item:' + row.itemCode.toUpperCase(),
    row.productId && 'product:' + row.productId,
  ].filter((key): key is string => typeof key === 'string' && Boolean(key));
}
