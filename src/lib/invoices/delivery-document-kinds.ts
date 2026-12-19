export const documentKinds = {
  invoice: "Supplier invoice",
  delivery_note: "Delivery note",
  credit_note: "Credit note",
  other: "Supporting evidence",
} as const;
export type DocumentKind = keyof typeof documentKinds;
