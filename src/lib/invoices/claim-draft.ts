import Decimal from "decimal.js";

const Exact = Decimal.clone({precision: 70, rounding: Decimal.ROUND_HALF_UP});
export function claimDraftAmount(quantity: string, netUnitCost: string, vatRate: string) {
  const units = new Exact(quantity);
  if (!units.isPositive() || !units.isInteger() || units.isZero()) return null;
  const net = units.times(netUnitCost).toDecimalPlaces(2);
  const vat = net.times(vatRate).dividedBy(100).toDecimalPlaces(2);
  return {net: net.toFixed(2), vat: vat.toFixed(2), gross: net.plus(vat).toFixed(2)};
}
