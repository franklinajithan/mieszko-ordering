import { z } from "zod";
import type { Cell } from "exceljs";
import { DeliveryInputError, loadCheckedWorkbook } from "@/lib/deliveries/upload";

const heading = z.string().trim().min(1).max(160);
const mappingShape = z.strictObject({
  worksheet: z.string().trim().min(1).max(31), headerRow: z.number().int().min(1).max(100),
  // Only explicitly verified supplier IDs for this store export; never infer from group branding.
  verifiedLonReferenceSupplierIds: z.array(z.string().regex(/^\d{1,100}$/)).max(30).optional(),
  columns: z.strictObject({ storeCode: heading, supplierId: heading, date: heading, invoiceNumber: heading,
    additionalInvoiceNumbers: z.array(heading).max(3).optional(), gross: heading.optional(), paymentStatus: heading.optional() }),
});
export const paymentBookDefaultMapping = { worksheet:"Payment Book", headerRow:1, columns: {
  storeCode:"Store code", supplierId:"Supplier ID", date:"Date", invoiceNumber:"Invoice number", gross:"Gross", paymentStatus:"Payment status",
} };
export type PaymentBookRow = { row: number; supplier: string; day: string; reference: string | null; references?: string[]; gross: string | null; reported_status: string | null };
export function paymentBookMapping(raw: string) {
  try {
    const parsed = mappingShape.parse(JSON.parse(raw));
    const headings = Object.values(parsed.columns).flat();
    if (new Set(parsed.verifiedLonReferenceSupplierIds).size !== (parsed.verifiedLonReferenceSupplierIds?.length ?? 0)) throw new Error("Repeated supplier ID");
    if (new Set(headings).size !== headings.length) throw new Error("Repeated heading");
    return parsed;
  } catch { throw new DeliveryInputError("Check the Payment Book worksheet, header row and distinct column mappings."); }
}

const safeText = (value: string, limit: number) => value.length <= limit && !/\p{Cc}/u.test(value);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export async function readPaymentBook(bytes: Buffer, mapping: ReturnType<typeof paymentBookMapping>, expectedStore: string) {
  const book = await loadCheckedWorkbook(bytes);
  if (book.worksheets.length !== 1) throw new DeliveryInputError("Export only the selected store worksheet. Hidden tabs cannot be retained in a store-scoped copy.");
  const sheet = book.getWorksheet(mapping.worksheet);
  if (sheet?.state !== "visible") throw new DeliveryInputError("The mapped worksheet must be visible.");
  if (!sheet) throw new DeliveryInputError("The mapped worksheet was not found.");
  if (sheet.rowCount > mapping.headerRow + 500) throw new DeliveryInputError("Use up to 500 Payment Book rows per workbook.");
  const header = sheet.getRow(mapping.headerRow);
  const positions = new Map<string, number>();
  for (const name of Object.values(mapping.columns).flat()) {
    const matches: number[] = [];
    header.eachCell((cell, index) => { if (typeof cell.value === "string" && cell.value.trim() === name) matches.push(index); });
    if (matches.length !== 1) throw new DeliveryInputError("Every mapped heading must appear exactly once.");
    positions.set(name, matches[0]!);
  }
  const rows: PaymentBookRow[] = [];
  for (let row = mapping.headerRow + 1; row <= sheet.rowCount; row++) {
    const record = sheet.getRow(row);
    const cell = (name?: string): Cell["value"] => name ? record.getCell(positions.get(name)!).value : null;
    const c = mapping.columns;
    const [store, supplier, date, reference, gross, reported_status] = [c.storeCode,c.supplierId,c.date,c.invoiceNumber,c.gross,c.paymentStatus].map(cell);
    const extra = (c.additionalInvoiceNumbers ?? []).map(cell);
    if ([store,supplier,date,reference,gross,reported_status,...extra].every(v => v === null || v === "")) continue;
    if (typeof store !== "string" || store.trim() !== expectedStore) throw new DeliveryInputError("Row "+row+": store code does not match the selected store.");
    if (typeof supplier !== "string" || !supplier.trim() || !safeText(supplier.trim(),100) ||
        [reference,...extra].some(ref=>ref!==null&&(typeof ref!=="string"||!safeText(ref.trim(),100)))) {
      throw new DeliveryInputError("Row "+row+": use text supplier and invoice identifiers; do not drop leading zeros.");
    }
    const day = date instanceof Date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0,10) : typeof date === "string" ? date.trim() : "";
    const parsed = new Date(day+"T00:00:00Z");
    if (!datePattern.test(day) || day.startsWith("0000") || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== day) {
      throw new DeliveryInputError("Row "+row+": use a valid date.");
    }
    const grossText = gross === null || gross === "" ? null : typeof gross === "number" && Number.isFinite(gross) ? String(gross) : typeof gross === "string" ? gross.trim() : "invalid";
    if (grossText !== null && !/^-?\d{1,20}(?:\.\d{1,6})?$/.test(grossText)) throw new DeliveryInputError("Row "+row+": amount must be a signed decimal without a currency symbol.");
    if (reported_status !== null && (typeof reported_status !== "string" || !safeText(reported_status.trim(),120))) {
      throw new DeliveryInputError("Row "+row+": payment status must be text.");
    }
    rows.push({row, supplier:supplier.trim(), day, reference:typeof reference === "string" ? reference.trim() || null : null,
      references:[...new Set([reference,...extra].flatMap(ref=>typeof ref==="string"&&ref.trim()?[ref.trim()]:[]))],
      gross:grossText, reported_status:typeof reported_status === "string" ? reported_status.trim() || null : null });
  }
  if (!rows.length) throw new DeliveryInputError("No Payment Book rows found.");
  return rows;
}
