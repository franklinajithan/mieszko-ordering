export const productTransferKey = 'mieszko.promotion-selected-products.v1';
export const identifier = /^[a-z\d_-]{1,100}$/i;
export const batchIdPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export const assetPath = /^\/api\/promotion-images\?asset=([a-f\d]{64})$/;
export const imageData = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

export type PromotionRow = {
  id: string;
  barcode: string;
  itemCode?: string;
  productId?: number;
  imageCode?: string;
  name: string;
  brand: string;
  weight: string;
  image: string;
  price: string;
  start: string;
  end: string;
  open: boolean;
  unit: string;
  created?: string;
  sourceFile?: string;
  importedAt?: string;
  importWarnings?: string[];
  originalPeriod?: string;
};

export function parseOffer(input: string) {
  const value = input.trim();
  const pennies = value.match(/^(\d{1,8})\s*p$/i);
  if (pennies) {
    const amountPence = Number(pennies[1]);
    return amountPence > 0 ? { quantity: 1, amountPence, unit: null, label: amountPence + 'p' } : null;
  }
  const match = value.match(/^(?:(\d{1,4})\s+FOR\s+)?£?\s*(\d{1,6})(?:\.(\d{1,2}))?(?:\s+per\s+(KG|L))?$/i);
  if (!match) return null;
  const quantity = Number(match[1] ?? 1);
  const amountPence = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  if (!quantity || !amountPence || (match[1] && match[4])) return null;
  const unit = match[4]?.toUpperCase() ?? null;
  const price = '£' + (amountPence / 100).toFixed(2);
  return { quantity, amountPence, unit, label: match[1] ? quantity + ' FOR ' + price : unit ? price + ' per ' + unit : price };
}

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function posterErrors(row: PromotionRow) {
  const issues: string[] = [];
  if (!identifier.test(row.barcode) && !identifier.test(row.itemCode ?? '')) issues.push('Product identifier missing');
  if (!row.name.trim()) issues.push('Product name missing');
  if (!parseOffer(row.price)) issues.push(row.price.trim() ? 'Offer price invalid' : 'Offer price missing');
  if (!validDate(row.start)) issues.push(row.start ? 'Start date invalid' : 'Start date missing');
  if (!row.open && !validDate(row.end)) issues.push(row.end ? 'End date invalid' : 'End date missing');
  if (!row.open && row.end && row.start && row.end < row.start) issues.push('End date is before start date');
  if (!row.image) issues.push('Product image missing');
  return issues;
}

export function rowMessage(row: Pick<PromotionRow, 'itemCode' | 'barcode'>, index: number, message: string) {
  const product = row.itemCode ? ' — ItemCode ' + row.itemCode : row.barcode ? ' — ' + row.barcode : '';
  return 'Row ' + (index + 1) + product + ': ' + message;
}
