export type Bill = {row:number; item:string; quantity:string; cost:string};
export type Candidate = {importId:string; row:number; item:string; delivery:string;
  day:string; available:string; blocked:boolean};

export const receiptKey = (r:Candidate) => r.importId + ":" + r.row;

// The allocation endpoint accepts six decimal places. Avoid binary rounding.
function units(value:string) {
  if (!/^\d{1,20}(?:\.\d{1,6}0*)?$/.test(value)) return null;
  const [whole, fraction=""] = value.split(".");
  return BigInt(whole + fraction.padEnd(6,"0").slice(0,6));
}

export function displayUnits(value:bigint) {
  const digits = value.toString().padStart(7,"0");
  return (digits.slice(0,-6)+"."+digits.slice(-6)).replace(/\.?0+$/,"");
}

export function previewDraft(text:string, bills:Bill[], candidates:Candidate[]) {
  const invoice = new Map(bills.map(b=>[b.row,units(b.quantity)] as const));
  const available = new Map(candidates.map(r=>[receiptKey(r),units(r.available)] as const));
  const products = new Map(bills.map(b=>[b.row,b.item] as const));
  const sources = new Map(candidates.map(r=>[receiptKey(r),r] as const));
  const pairs = new Set<string>();
  const rows = text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const result = (error="") => ({invoice,available,pairs,error,rows});
  if (rows.length>200) return result("A draft can contain up to 200 links.");
  for (const [index,line] of rows.entries()) {
    const fail = (message:string) => result("Link "+(index+1)+" · "+message);
    const fields = line.split(/\s+/);
    const [bill,id,row,qty] = fields;
    if (fields.length!==4 || !/^\d{1,3}$/.test(bill) || !/^\d{1,9}$/.test(row)
        || !/^\d{1,20}(?:\.\d{1,6})?$/.test(qty)) return fail("Check the four fields and quantity precision.");
    const key = id+":"+Number(row), number = Number(bill), pair = number+":"+key;
    const source = sources.get(key), left = invoice.get(number), capacity = available.get(key);
    if (!source || source.blocked || left==null || capacity==null || source.item!==products.get(number))
      return fail("Select a current receipt for the same product.");
    if (pairs.has(pair)) return fail("Duplicate link. Edit the existing quantity.");
    const amount = units(qty);
    if (!amount) return fail("Enter a positive quantity.");
    if (amount>left) return fail("Invoice quantity exceeded.");
    if (amount>capacity) return fail("Receipt quantity exceeded.");
    pairs.add(pair);
    invoice.set(number,left-amount);
    available.set(key,capacity-amount);
  }
  return result();
}
