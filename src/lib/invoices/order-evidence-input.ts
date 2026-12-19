import Decimal from "decimal.js";

const D = Decimal.clone({ precision: 60 });
const code = /^[^\u0000-\u001f\u007f]{1,100}$/u;
const amount = /^\d{1,20}(?:\.\d{1,6})?$/;
export type OrderEvidenceLine = { itemCode: string; quantity: string; netUnitCost: string };

export function parseOrderEvidenceLines(input: string) {
  const lines = input.trim().split(/\r?\n/);
  if (!input.trim() || input.length > 100000 || lines.length > 500) throw new Error("Enter 1 to 500 order lines.");
  const seen = new Set<string>();
  return lines.map((line, index): OrderEvidenceLine => {
    const [itemCode, quantity, netUnitCost, extra] = line.split("\t").map(piece => piece.trim());
    if (extra !== undefined || !itemCode || !code.test(itemCode) || !quantity || !netUnitCost ||
        !amount.test(quantity) || !amount.test(netUnitCost) || new D(quantity).lte(0)) {
      throw new Error("Invalid order row " + (index + 1) + ".");
    }
    if (seen.has(itemCode)) throw new Error("Duplicate ItemCode on order row " + (index + 1) + ".");
    seen.add(itemCode);
    return { itemCode, quantity, netUnitCost };
  });
}

export function orderVariance(agreed: string | null, invoice: string | null, quantity: string | null) {
  if (agreed === null || invoice === null || quantity === null) return null;
  const change = new D(invoice).minus(agreed);
  return { unit: change.toFixed(), billedLine: change.times(quantity).toFixed(2) };
}
