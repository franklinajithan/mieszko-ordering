import {describe, expect, it} from "vitest";
import {claimDraftAmount} from "./claim-draft";

describe("count-based claim draft valuation", () => {
  it("extends claim quantity and splits net and VAT", () => {
    expect(claimDraftAmount("2", "8.00", "20")).toEqual({net:"16.00",vat:"3.20",gross:"19.20"});
    expect(claimDraftAmount("1", "1.025", "20")).toEqual({net:"1.03",vat:"0.21",gross:"1.24"});
  });
  it("does not apply count rules to fractional or empty receipts", () => {
    for (const qty of ["0.300", "0", "-1"]) expect(claimDraftAmount(qty, "4", "0")).toBeNull();
  });
  it("preserves precision at the invoice register limit", () => {
    expect(claimDraftAmount("99999999999999999999", "99999999999999999999", "0")?.net)
      .toBe("9999999999999999999800000000000000000001.00");
  });
});
