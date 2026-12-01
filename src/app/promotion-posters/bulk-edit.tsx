'use client';

import { useState } from 'react';
import type { PromotionRow } from '@/lib/promotions/validation';

export function BulkEdit({
  count, disabled, brands, brand, onBrand, onFilter, filter, onApply, onRemove, onDuplicate,
}: {
  count: number;
  disabled: boolean;
  brands: string[];
  brand: string;
  filter: string;
  onBrand: (brand: string) => void;
  onFilter: (filter: string) => void;
  onApply: (patch: Partial<PromotionRow>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
}) {
  const [field, setField] = useState<'price' | 'start' | 'end' | 'brand' | 'unit' | 'open'>('price');
  const [value, setValue] = useState('');
  const control = 'rounded border border-slate-300 bg-white px-2 py-1.5 disabled:opacity-40';
  const labels = { price: 'Offer price', start: 'Start date', end: 'End date', brand: 'Brand', unit: 'Unit', open: 'Open-ended' };
  return <div className="flex flex-wrap items-end gap-2 border-b bg-white p-3 text-sm">
    <label>Filter rows<input className={control+' block'} type="search" value={filter} onChange={e=>onFilter(e.target.value)} placeholder="Name, ItemCode or barcode"/></label>
    <label>Brand filter<select className={control+' block'} value={brand} onChange={e=>onBrand(e.target.value)}>
      <option value="">All brands</option>{brands.map(value=><option key={value}>{value}</option>)}
    </select></label>
    <label>Bulk field<select className={control+' block'} value={field} onChange={event=>{ setValue(''); setField(event.target.value as typeof field); }}>
      {Object.entries(labels).map(([key, name])=><option key={key} value={key}>{name}</option>)}
    </select></label>
    {field === 'open'
      ? <label>Value<select className={control+' block'} value={value} onChange={e=>setValue(e.target.value)}><option value="">No</option><option value="yes">Yes</option></select></label>
      : <label>Value<input className={control+' block'} value={value} type={field==='start'||field==='end'?'date':'text'} onChange={e=>setValue(e.target.value)}/></label>}
    <button disabled={disabled||!count} className="rounded bg-emerald-700 px-3 py-1.5 text-white disabled:opacity-40"
      onClick={()=>onApply({ [field]: field==='open' ? value==='yes' : value })}>Apply to {count} selected</button>
    <button className={control} disabled={disabled||!count} onClick={()=>onApply({ [field]: field==='open' ? false : field==='unit' ? 'EACH' : '' })}>Clear field</button>
    <button className={control} disabled={disabled||!count} onClick={onDuplicate}>Duplicate</button>
    <button className={control+' text-red-700'} disabled={disabled||!count} onClick={onRemove}>Remove</button>
  </div>;
}
