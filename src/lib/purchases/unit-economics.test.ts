import { describe, expect, it } from "vitest";
import { calculateUnitMargin, normalisePurchaseCost } from "./unit-economics";

describe("purchase unit economics", () => {
  const cost = {
    cases: "2",
    unitsPerCase: "6",
    looseUnits: "3",
    netMerchandiseCost: "14.50",
    netDeliveryCharge: "1.25",
  };

  it("normalises delivered cases and loose units and includes the allocated delivery charge", () => {
    expect(normalisePurchaseCost(cost)).toEqual({
      units: "15",
      netMerchandisePerUnit: "0.96666667",
      netLandedPerUnit: "1.05000000",
    });
  });

  it("distinguishes missing cost from an explicit zero", () => {
    expect(normalisePurchaseCost({ ...cost, netDeliveryCharge: null })?.netLandedPerUnit).toBeNull();
    expect(normalisePurchaseCost({ ...cost, netMerchandiseCost: null })?.netMerchandisePerUnit).toBeNull();
    expect(normalisePurchaseCost({ ...cost, netMerchandiseCost: "0" })?.netMerchandisePerUnit).toBe("0.00000000");
  });

  it("requires case size only when cases were delivered and rejects zero delivered units", () => {
    expect(normalisePurchaseCost({ ...cost, unitsPerCase: null })).toBeNull();
    expect(normalisePurchaseCost({ ...cost, cases: "0", looseUnits: "0" })).toBeNull();
    expect(normalisePurchaseCost({ ...cost, cases: "0", unitsPerCase: null })?.units).toBe("3");
  });

  it("compares net-of-VAT prices and detects losses", () => {
    expect(calculateUnitMargin("1.20", "20", "1.10")).toEqual({
      netRetail: "1.00000000", grossProfitPerUnit: "-0.10000000",
      grossMarginPercent: "-10.0000", negativeMargin: true,
    });
    expect(calculateUnitMargin("1.20", null, "1.10")).toBeNull();
    expect(calculateUnitMargin("0", "0", "1.10")?.grossMarginPercent).toBeNull();
  });
});
