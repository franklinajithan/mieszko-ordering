import Decimal from "decimal.js";

const Money = Decimal.clone({ precision: 48 });

function nonnegative(value: string | null): Decimal | null {
  if (value === null || !/^\d{1,20}(?:\.\d{1,12})?$/.test(value)) return null;
  return new Money(value);
}

export type PurchaseCostInput = {
  cases: string;
  unitsPerCase: string | null;
  looseUnits: string;
  /** Total merchandise cost after discounts, excluding VAT. */
  netMerchandiseCost: string | null;
  /** Allocated delivery charge excluding VAT, or null if the allocation is unknown. */
  netDeliveryCharge: string | null;
};

export function normalisePurchaseCost(input: PurchaseCostInput) {
  const cases = nonnegative(input.cases);
  const size = nonnegative(input.unitsPerCase);
  const loose = nonnegative(input.looseUnits);
  if (!cases?.isInteger() || !loose?.isInteger()) return null;
  if (cases.gt(0) && (!size?.isInteger() || size.lte(0))) return null;

  const units = cases.times(size ?? 0).plus(loose);
  if (units.lte(0)) return null;
  const merchandise = nonnegative(input.netMerchandiseCost);
  const delivery = nonnegative(input.netDeliveryCharge);
  return {
    units: units.toFixed(0),
    netMerchandisePerUnit: merchandise?.div(units).toFixed(8) ?? null,
    netLandedPerUnit: merchandise && delivery ? merchandise.plus(delivery).div(units).toFixed(8) : null,
  };
}

export function calculateUnitMargin(grossRetail: string | null, vatPercent: string | null, netUnitCost: string | null) {
  const gross = nonnegative(grossRetail);
  const vat = nonnegative(vatPercent);
  const cost = nonnegative(netUnitCost);
  if (!gross || !vat || !cost) return null;
  const retail = gross.div(vat.div(100).plus(1));
  const profit = retail.minus(cost);
  return {
    netRetail: retail.toFixed(8),
    grossProfitPerUnit: profit.toFixed(8),
    grossMarginPercent: retail.gt(0) ? profit.div(retail).times(100).toFixed(4) : null,
    negativeMargin: profit.lt(0),
  };
}
