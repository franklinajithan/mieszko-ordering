import Papa from "papaparse";

export const settlementCsvLimit = 64 * 1024;
export const settlementCsvTemplate = "Type,Reference,Gross GBP\r\n";
export type SettlementEvidencePreview = {
  type: "bank_payment" | "credit_note";
  reference: string;
  amount: string;
};

export function previewSettlementCsv(input: string): SettlementEvidencePreview[] {
  if (new TextEncoder().encode(input).length > settlementCsvLimit) throw new Error("Use a prepared CSV under 64 KB.");
  const parsed = Papa.parse<string[]>(input, {delimiter:",", skipEmptyLines:"greedy", dynamicTyping:false});
  const [header, ...rows] = parsed.data;
  if (parsed.errors.length || header?.length !== 3 ||
      header.map(i=>i.trim()).join(",") !== settlementCsvTemplate.trim()) {
    throw new Error("Use the MRMS template: Type, Reference, Gross GBP.");
  }
  if (!rows.length || rows.length > 100) throw new Error("Include between 1 and 100 evidence records.");
  const unique = new Set<string>();
  return rows.map((row,i) => {
    const [type, reference, amount] = row.map(cell=>cell.trim());
    if (row.length !== 3 || (type !== "bank_payment" && type !== "credit_note") ||
        !reference || reference.length > 150 || /\p{Cc}/u.test(reference) ||
        !amount || !/^\d{1,18}(?:\.\d{1,2})?$/.test(amount) || !/[1-9]/.test(amount)) {
      throw new Error("Evidence record "+(i+1)+": enter a supported type, exact reference and positive GBP gross amount.");
    }
    const key = type+"\0"+reference.toLowerCase();
    if (unique.has(key)) throw new Error("Evidence record "+(i+1)+": this source reference is repeated.");
    unique.add(key);
    return {type, reference, amount};
  });
}
