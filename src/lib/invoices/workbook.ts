import type { Cell } from "exceljs";
import { DeliveryInputError, loadCheckedWorkbook } from "@/lib/deliveries/upload";

export const invoiceColumns = ["Store", "Supplier ID", "Invoice number", "Invoice date", "ItemCode", "Quantity", "Net unit cost"] as const;

function cellText(cell: Cell) {
  const { value } = cell;
  if (value === null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString().slice(0, 10);
  return null;
}

const decimal = /^\d{1,20}(?:\.\d{1,6})?$/;

export async function readInvoiceWorkbook(bytes: Buffer, store: { name: string; code: string }) {
  const workbook = await loadCheckedWorkbook(bytes);
  const sheet = workbook.getWorksheet("Invoice");
  if (!sheet || !invoiceColumns.every((name, index) => cellText(sheet.getRow(1).getCell(index + 1)) === name)) {
    throw new DeliveryInputError("Use the MRMS invoice template with the Invoice worksheet and the listed headings.");
  }
  if (sheet.rowCount > 501) throw new DeliveryInputError("Use up to 500 invoice lines per workbook.");

  let header: { supplier: string; reference: string; date: string } | undefined;
  const lines = [];
  const seen = new Set<string>();
  const stores = [store.name.toLowerCase(), store.code.toLowerCase()];
  for (let index = 2; index <= sheet.rowCount; index++) {
    const source = sheet.getRow(index);
    const cells = invoiceColumns.map((_, column) => source.getCell(column + 1));
    const values = cells.map(cellText);
    if (values.every(value => value === "")) continue;
    const [branch, supplier, reference, date, item, units, cost] = values;
    if (!branch || !stores.includes(branch.toLowerCase())) {
      throw new DeliveryInputError(`Row ${index} must match the selected store.`);
    }
    if (![0, 1, 2, 4].every(column => typeof cells[column].value === "string") ||
        !supplier || !reference || !item || [supplier, reference, item].some(value => value.length > 100 || value.includes("\0"))) {
      throw new DeliveryInputError(`Row ${index} needs text identifiers of up to 100 characters. Format code cells as text.`);
    }
    const parsed = date && new Date(date + "T00:00:00Z");
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000") ||
        !parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new DeliveryInputError(`Row ${index} needs a valid invoice date.`);
    }
    if (!units || !decimal.test(units) || !/[1-9]/.test(units) || !cost || !decimal.test(cost)) {
      throw new DeliveryInputError(`Row ${index} needs a positive quantity and nonnegative net unit cost, with at most six decimal places.`);
    }
    if (header && (header.supplier !== supplier || header.reference !== reference || header.date !== date)) {
      throw new DeliveryInputError(`Row ${index} does not belong to the same invoice as the previous rows.`);
    }
    if (seen.has(item)) throw new DeliveryInputError(`Row ${index} repeats an ItemCode. Use one line per item.`);
    seen.add(item);
    header ??= { supplier, reference, date };
    lines.push({ source_row: index, item_code: item, invoiced_units: units, net_unit_cost: cost });
  }
  if (!header) throw new DeliveryInputError("The workbook contains no invoice lines.");
  return { header, lines };
}
