import type { Cell, Workbook } from "exceljs";

export const requiredFields = ["deliveryId", "deliveryDate", "store", "supplierId", "deliveredQuantity"] as const;
export const optionalFields = [
  "supplierName", "supplierProductCode", "itemCode", "barcode", "productName", "invoiceNumber",
  "caseSize", "cases", "units", "orderedQuantity", "caseCost", "unitCost", "deliveryValue",
  "discount", "vat", "netPurchaseCost", "retailPrice", "status", "unitOfMeasure",
] as const;
const fields = [...requiredFields, ...optionalFields];
type DeliveryField = typeof fields[number];
type DeliveryValues = Partial<Record<DeliveryField, string>>;
const required = new Set<DeliveryField>(requiredFields);
const identifiers = new Set<DeliveryField>(["deliveryId", "supplierId", "supplierProductCode", "itemCode", "barcode", "invoiceNumber"]);
const decimals = new Set<DeliveryField>([
  "deliveredQuantity", "orderedQuantity", "caseSize", "cases", "units", "caseCost", "unitCost",
  "deliveryValue", "discount", "vat", "netPurchaseCost", "retailPrice",
]);

export type DeliveryWorkbookMapping = {
  worksheet: string;
  headerRow: number;
  columns: Record<typeof requiredFields[number], string> &
    Partial<Record<typeof optionalFields[number], string>>;
};

export type DeliveryWorkbookRow =
  | { row: number; values: DeliveryValues; raw: DeliveryValues }
  | { row: number; issues: { field: DeliveryField; message: string }[]; raw: DeliveryValues };

function readCell(cell: Cell, field: DeliveryField): { raw?: string; value?: string; error?: string } {
  const source = cell.value;
  if (source === null || source === undefined || source === "") return {};
  if (typeof source !== "string" && typeof source !== "number" && !(source instanceof Date)) {
    return { error: "Expected a literal text, number or date cell" };
  }

  if (source instanceof Date && (!Number.isFinite(source.getTime()) || field !== "deliveryDate")) {
    return { error: "Unexpected Excel date cell" };
  }
  const raw = source instanceof Date ? source.toISOString() : String(source);
  const value = raw.trim();
  if (!value) return { raw };

  if (field === "deliveryDate") {
    const date = source instanceof Date ? value.slice(0, 10) : value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { raw, error: "Use an Excel date or YYYY-MM-DD" };
    const instant = new Date(date + "T00:00:00Z");
    if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== date) {
      return { raw, error: "Invalid calendar date" };
    }
    return { raw, value: date };
  }

  if (identifiers.has(field) && typeof source === "number") {
    if (!Number.isSafeInteger(source) || source < 0 || value.length > 15) {
      return { raw, error: "Store long identifiers as Excel text to prevent precision loss" };
    }
    return { raw, value: /^0+$/.test(cell.numFmt ?? "") ? value.padStart(cell.numFmt.length, "0") : value };
  }

  if (decimals.has(field) && !/^-?\d+(\.\d+)?$/.test(value)) {
    return { raw, error: "Use a plain decimal without separators or currency symbols" };
  }
  return { raw, value };
}

/** Parse a decoded workbook using operator-supplied headers. No Nebula format is assumed. */
export function* readDeliveryWorkbook(workbook: Workbook, mapping: DeliveryWorkbookMapping): Generator<DeliveryWorkbookRow> {
  const sheet = workbook.getWorksheet(mapping.worksheet);
  if (!sheet) throw new Error("Mapped worksheet was not found");
  if (!Number.isSafeInteger(mapping.headerRow) || mapping.headerRow < 1 || mapping.headerRow > sheet.rowCount) {
    throw new Error("Mapping header row is outside the worksheet");
  }

  const headers = new Map<string, number[]>();
  sheet.getRow(mapping.headerRow).eachCell((cell, column) => {
    if (typeof cell.value !== "string") return;
    const header = cell.value.trim();
    headers.set(header, [...(headers.get(header) ?? []), column]);
  });

  const columns = new Map<DeliveryField, number>();
  const mappedColumns = new Set<number>();
  for (const field of fields) {
    const header = mapping.columns[field]?.trim();
    if (!header) {
      if (required.has(field)) throw new Error(`Missing mapping for ${field}`);
      continue;
    }
    const positions = headers.get(header);
    if (positions?.length !== 1) throw new Error(`Mapped header for ${field} is missing or ambiguous`);
    if (mappedColumns.has(positions[0])) throw new Error("Multiple fields use the same worksheet column");
    columns.set(field, positions[0]);
    mappedColumns.add(positions[0]);
  }

  for (let row = mapping.headerRow + 1; row <= sheet.rowCount; row++) {
    const sheetRow = sheet.getRow(row);
    const raw: DeliveryValues = {};
    const values: DeliveryValues = {};
    const issues: { field: DeliveryField; message: string }[] = [];
    let hasData = false;
    for (const [field, column] of columns) {
      const result = readCell(sheetRow.getCell(column), field);
      if (result.raw !== undefined) raw[field] = result.raw;
      if (result.value !== undefined) values[field] = result.value;
      if (result.value !== undefined || result.error) hasData = true;
      if (result.error || (required.has(field) && result.value === undefined)) {
        issues.push({ field, message: result.error ?? "Required value is missing" });
      }
    }
    if (!hasData) continue;
    yield issues.length ? { row, issues, raw } : { row, values, raw };
  }
}
