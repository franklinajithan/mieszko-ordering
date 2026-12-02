import Papa from 'papaparse';
import { validDate, type PromotionRow } from './validation';

const fields = ['price', 'start', 'end', 'open', 'brand', 'unit'] as const;
type Field = typeof fields[number];
type Patch = Partial<Pick<PromotionRow, Field>>;

export function spreadsheetPatches(text: string, selectedCount: number): Patch[] {
  const { data, errors } = Papa.parse<string[]>(text, { delimiter: '\t' });
  if (errors.length) throw new Error('Paste a tab-separated selection from your spreadsheet.');
  const header = data.shift()?.map(value => value.trim().toLowerCase()) ?? [];
  if (!header.length || header.some(field => !fields.includes(field as Field)) ||
      new Set(header).size !== header.length) {
    throw new Error('Use unique column headings from price, start, end, open, brand and unit.');
  }
  if (data.length === selectedCount + 1 && data.at(-1)?.length === 1 && data.at(-1)?.[0] === '') data.pop();
  if (data.length !== selectedCount || !selectedCount) {
    throw new Error('Paste exactly one data row for each selected promotion.');
  }
  return data.map((cells, index) => {
    const fail = (message: string) => new Error('Spreadsheet row ' + (index + 2) + ' · ' + message);
    if (cells.length !== header.length) throw fail('Column count does not match the headings.');
    const patch: Patch = {};
    for (const [column, raw] of cells.entries()) {
      const field = header[column] as Field;
      const value = raw.trim();
      if (field === 'open') {
        if (!/^(yes|no|true|false|1|0)?$/i.test(value)) throw fail('Use Yes or No for open.');
        patch.open = /^(yes|true|1)$/i.test(value);
      } else if (field === 'start' || field === 'end') {
        const uk = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
        const date = uk ? uk[3] + '-' + uk[2].padStart(2, '0') + '-' + uk[1].padStart(2, '0') : value;
        if (date && !validDate(date)) throw fail('Use a valid date in DD/MM/YYYY or YYYY-MM-DD.');
        patch[field] = date;
      } else {
        patch[field] = field === 'unit' ? value.toUpperCase() || 'EACH' : value;
      }
    }
    return patch;
  });
}
