import { describe, expect, it } from "vitest";
import { orderVariance, parseOrderEvidenceLines } from "./order-evidence-input";

describe("confirmed order evidence", () => {
  it("preserves item identifiers and decimal precision", () => {
    expect(parseOrderEvidenceLines("00017\t10\t7.0000")).toEqual([{itemCode:"00017", quantity:"10", netUnitCost:"7.0000"}]);
    expect(orderVariance("7", "8", "10")).toEqual({unit:"1", billedLine:"10.00"});
    expect(orderVariance("4.190000", "4.195000", "12.375")).toEqual({unit:"0.005", billedLine:"0.06"});
    expect(orderVariance("8", "7", "3")).toEqual({unit:"-1", billedLine:"-3.00"});
    expect(orderVariance(null, "8", "2")).toBeNull();
  });
  it("refuses duplicate identities, nonpositive units and bad values", () => {
    for (const input of ["X\t1\t2\nX\t2\t2", "X\t0\t2", "X\t2\t£8", "X\t2\t-1", "X\t1\t3\tQ", ""]) {
      expect(() => parseOrderEvidenceLines(input)).toThrow();
    }
  });
});
