'use client';
import {useState} from 'react';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { identifier, parseOffer, validDate, type PromotionRow } from '@/lib/promotions/validation';
export function normalizeDetails<T extends {brand:string;weight:string;unit:string}>(r:T):T {
 const isUnit=(v:string)=>/^(EACH|SZT|KG|PACK|PCS|PC|UNIT|L|BOX)$/i.test(v.trim());
 const isWeight=(v:string)=>/^\d+(?:[.,]\d+)?\s*(?:KG|G|MG|ML|CL|L)$/i.test(v.trim());
 let {brand,weight,unit}=r;
 brand=String(brand||'').trim();weight=String(weight||'').trim();unit=String(unit||'').trim();
 if(isWeight(unit)){if(!weight||isUnit(weight))weight=unit;unit=isUnit(brand)?brand:'EACH';}
 if(isUnit(brand)){if(!isUnit(unit))unit=brand;brand='';}
 if(isWeight(brand)){if(!weight)weight=brand;brand='';}
 if(isUnit(weight)){if(!isUnit(unit))unit=weight;weight='';}
 return {...r,brand,weight,unit:unit.toUpperCase()==='SZT'?'EACH':unit.toUpperCase()||'EACH'};
}

const imageExtension = /\.(webp|png|jpe?g)$/i;
const suffix = /(?:\s*-\s*Copy|\s+Copy|\s*\(\d+\))$/i;
const imageLimit = 25 * 1024 * 1024;
const defaultDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/London' }).format(new Date());

function imageKey(name: string) {
  return name.replace(imageExtension, '').replace(suffix, '').trim();
}

function parseDate(value: string) {
  const uk = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const iso = uk ? uk[3] + '-' + uk[2].padStart(2, '0') + '-' + uk[1].padStart(2, '0') : value;
  if (!validDate(iso)) throw Error('Invalid date');
  return iso;
}

function parsePeriod(value: string, defaultStart: string) {
  if (/^until further notice$/i.test(value)) return { start: defaultStart, end: '', open: true };
  if (!value) return { start: defaultStart, end: '', open: false };
  const month = value.match(/^end of ([a-z]+)(?:\s+(\d{4}))?$/i);
  if (month) {
    const names = 'january february march april may june july august september october november december'.split(' ');
    const index = names.indexOf(month[1].toLowerCase());
    if (index < 0) throw Error('Invalid month');
    const end = new Date(Date.UTC(Number(month[2] || defaultStart.slice(0, 4)), index + 1, 0)).toISOString().slice(0, 10);
    if (end < defaultStart) throw Error('End before start');
    return { start: defaultStart, end, open: false };
  }
  const parts = value.split(/\s+[-–]\s+/);
  const start = parts.length === 2 ? parseDate(parts[0]) : defaultStart;
  const end = parseDate(parts.at(-1) || '');
  if (end < start) throw Error('End before start');
  return { start, end, open: false };
}

async function lookupImage(code: string) {
  const response = await fetch('/api/promotion-images?barcode=' + encodeURIComponent(code), { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('Image lookup failed');
  return (await response.json())?.image as string | undefined;
}

async function importRow(values: string[], file: string, start: string): Promise<PromotionRow> {
  const [rawCode, brand, unit, weight, name, price, filename, period] = values;
  const warnings: string[] = [];
  const code = identifier.test(rawCode) ? rawCode : '';
  if (!code) warnings.push(rawCode ? 'Review invalid identifier: ' + rawCode.slice(0, 100) : 'Missing identifier');
  if (!parseOffer(price)) warnings.push('Review price');
  let dates = { start, end: '', open: false };
  try { dates = parsePeriod(period, start); }
  catch { warnings.push('Review promotion period: ' + period.slice(0, 300)); }
  let product: Partial<PromotionRow> = {};
  if (code) {
    try {
      const response = await fetch('/api/promotion-posters?barcode='+encodeURIComponent(code), { signal: AbortSignal.timeout(15000) });
      if (response.ok) product = await response.json();
      else if (response.status === 409) warnings.push('Identifier matches multiple products');
      else warnings.push('Product lookup unavailable');
    } catch { warnings.push('Product lookup unavailable'); }
  }
  const key = imageKey(filename);
  let image = product.image || '';
  if (identifier.test(key)) {
    try { image = await lookupImage(key) || image; }
    catch { warnings.push('Image lookup unavailable'); }
  }
  return normalizeDetails({
    id: crypto.randomUUID(), barcode: product.barcode || code, itemCode: product.itemCode,
    productId: product.productId, imageCode: product.imageCode, brand: brand || product.brand || '',
    unit: unit || 'EACH', weight: weight || product.weight || '', name: name || product.name || '',
    price, image, ...dates, sourceFile: file.slice(0, 300), importedAt: new Date().toISOString(),
    importWarnings: warnings, originalPeriod: period.slice(0, 500),
  });
}

function zipImage(entry: JSZip.JSZipObject, remaining: number) {
  // JSZip has an incremental browser stream; its JSZipObject typings omit it.
  const stream = (entry as JSZip.JSZipObject & {
    internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array<ArrayBuffer>>;
  }).internalStream('uint8array');
  return new Promise<Blob>((resolve, reject) => {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    stream.on('data', chunk => {
      size += chunk.byteLength;
      if (size > Math.min(imageLimit, remaining)) {
        stream.pause();
        reject(Error('ZIP entry exceeds the uncompressed image limit'));
        return;
      }
      chunks.push(chunk);
    }).on('error', reject).on('end', () => resolve(new Blob(chunks))).resume();
  });
}

export async function compressProductImage(file: Blob) {
  if (file.size > imageLimit) throw Error('Image exceeds 25 MB');
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => header[index] === value);
  const jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255;
  const webp = String.fromCharCode(...header.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...header.slice(8, 12)) === 'WEBP';
  if (!png && !jpeg && !webp) throw Error('Select a valid PNG, JPEG or WebP image');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 60_000_000) throw Error('Image dimensions are too large');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    bitmap.close();
  }
}

export default function BulkImport({ onImport, disabled, imagesOnly = false }: {
  onImport?: (rows: PromotionRow[]) => void;
  disabled?: boolean;
  imagesOnly?: boolean;
}) {
  const [start, setStart] = useState(defaultDate);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [replace, setReplace] = useState(false);

  async function images(files: File[]) {
    setBusy(true);
    setErrors([]);
    const errors: string[] = [];
    let count = 0, skipped = 0, unpacked = 0;
    async function upload(name: string, blob: Blob) {
      const code = imageKey(name);
      if (!imageExtension.test(name) || !identifier.test(code)) throw Error('Use an ItemCode, barcode or PLU in the filename');
      const image = await compressProductImage(blob);
      const response = await fetch('/api/promotion-images', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barcode: code, filename: code + '.webp', image, replace }),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'Image upload failed');
      if (result.image) count++;
      else skipped++;
      setMessage(count + skipped + ' images processed');
    }
    try {
      for (const file of files) {
        try {
          if (!/\.zip$/i.test(file.name)) await upload(file.name, file);
          else {
            if (file.size > 50 * 1024 * 1024) throw Error('ZIP exceeds 50 MB');
            const zip = await JSZip.loadAsync(file);
            const entries = Object.values(zip.files);
            if (entries.length > 2000) throw Error('ZIP contains more than 2,000 entries');
            for (const entry of entries) {
              if (entry.dir || !imageExtension.test(entry.name)) continue;
              if (entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name) {
                errors.push(entry.name + ': unsupported archive path');
                continue;
              }
              const remaining = 150 * 1024 * 1024 - unpacked;
              if (remaining <= 0) throw Error('Total uncompressed ZIP images exceed 150 MB');
              const blob = await zipImage(entry, remaining);
              unpacked += blob.size;
              const basename = entry.name.split('/').at(-1) || '';
              try { await upload(basename, blob); }
              catch (error) { errors.push(basename + ': ' + (error instanceof Error ? error.message : String(error))); }
            }
          }
        } catch (error) { errors.push(file.name + ': ' + (error instanceof Error ? error.message : String(error))); }
      }
    } finally {
      setErrors(errors);
      setBusy(false);
      setMessage(count + ' images saved · ' + skipped + ' existing images skipped · ' + errors.length + ' errors');
    }
  }

  async function excel(files: File[]) {
    setBusy(true);
    setErrors([]);
    const errors: string[] = [];
    const imported: PromotionRow[] = [];
    try {
      if (!validDate(start)) throw Error('Choose a default start date');
      for (const file of files) {
        try {
          if (file.size > 20 * 1024 * 1024) throw Error('Spreadsheet exceeds 20 MB');
          const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', dateNF: 'dd/mm/yyyy', sheetRows: 1502 });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          if (!sheet?.['!ref']) throw Error('Spreadsheet is empty');
          const range = XLSX.utils.decode_range(sheet['!ref']);
          const input: string[][] = [];
          for (let row = range.s.r; row <= range.e.r; row++) {
            const values = Array.from({ length: 8 }, (_, column) => {
              const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })];
              const value = cell ? XLSX.utils.format_cell(cell).trim() : '';
              if (column === 0 && cell?.t === 'n' && /\d[eE][+-]?\d/.test(value) && Number.isSafeInteger(cell.v)) {
                return String(cell.v);
              }
              return value;
            });
            if (!values.some(Boolean) || (row === range.s.r && /^(barcode|ean|plu|itemcode|item code)$/i.test(values[0]))) continue;
            input.push(values);
          }
          if (input.length + imported.length > 1500) throw Error('Import up to 1,500 rows at a time');
          for (let index = 0; index < input.length; index += 6) {
            const rows = await Promise.all(input.slice(index, index + 6).map(values => importRow(values, file.name, start)));
            imported.push(...rows);
            setMessage('Imported ' + imported.length + ' products');
          }
        } catch (error) { errors.push(file.name + ': ' + (error instanceof Error ? error.message : String(error))); }
      }
      if (imported.length) onImport?.(imported);
      setMessage(imported.length + ' products imported · ' + imported.filter(row => !row.image).length + ' missing images');
    } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
    finally { setErrors(errors); setBusy(false); }
  }

  return <section className="space-y-3">
    <div className={imagesOnly ? '' : 'grid gap-4 lg:grid-cols-2'}>
      {!imagesOnly&&<div className="rounded-xl border bg-white p-5 shadow-sm">
        <h3 className="font-semibold">Import Excel</h3>
        <p className="text-sm text-zinc-500">Existing A–H spreadsheets · duplicates retained</p>
        <label className="block my-3 text-sm">Default start date <input type="date" className="border rounded p-2" value={start} onChange={event=>setStart(event.target.value)}/></label>
        <input aria-label="Import promotion spreadsheets" type="file" multiple accept=".xlsx,.xls" disabled={busy||disabled}
          onChange={event=>{ const files = Array.from(event.target.files || []); event.target.value = ''; if (files.length) void excel(files); }}/>
      </div>}
      <div className="rounded-xl border bg-white p-5 shadow-sm">
        <h3 className="font-semibold">Bulk Image Library</h3>
        <p className="text-sm text-zinc-500">Identifier-named WEBP, JPG, PNG or ZIP</p>
        <label className="block my-3 text-sm"><input type="checkbox" checked={replace} onChange={event=>setReplace(event.target.checked)}/> Replace existing images</label>
        <input aria-label="Upload product images" type="file" multiple accept=".webp,.jpg,.jpeg,.png,.zip" disabled={busy||disabled}
          onChange={event=>{ const files = Array.from(event.target.files || []); event.target.value = ''; if (files.length) void images(files); }}/>
      </div>
    </div>
    <p role="status">{message}</p>
    {errors.length>0&&<ul className="rounded-lg bg-amber-50 p-3 max-h-48 overflow-auto">{errors.map((error, i)=><li key={i}>{error}</li>)}</ul>}
  </section>;
}
