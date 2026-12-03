export const qualityStatuses = {
  new: "New",
  investigating: "Under investigation",
  confirmed: "Confirmed error",
  false_positive: "False positive",
  resolved: "Resolved",
  dismissed: "Dismissed",
} as const;

export type QualityStatus = keyof typeof qualityStatuses;

export const reviewTransitions = {
  new: ["investigating", "dismissed"],
  investigating: ["investigating", "confirmed", "false_positive", "dismissed"],
  confirmed: ["resolved", "investigating"],
  false_positive: ["investigating"],
  resolved: ["investigating"],
  dismissed: ["investigating"],
} as const satisfies Record<QualityStatus, readonly QualityStatus[]>;

export const qualityRules = {
  missing_supplier_code: "Missing supplier product code",
  negative_price: "Negative reported price",
  supplier_code_conflict: "Supplier code linked to different ItemCodes",
  case_size_variation: "Different case sizes for the same supplier code",
} as const;

export function readQualityStatus(value: unknown): QualityStatus | null {
  return typeof value === "string" && Object.hasOwn(qualityStatuses, value) ? value as QualityStatus : null;
}

export function approvalRequired(previous: QualityStatus, next: QualityStatus) {
  return !(next === "investigating" && (previous === "new" || previous === "investigating"));
}
