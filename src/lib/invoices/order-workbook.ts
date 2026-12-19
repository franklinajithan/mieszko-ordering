import type { Cell } from "exceljs";
import { DeliveryInputError, loadCheckedWorkbook } from "@/lib/deliveries/upload";
import { parseOrderEvidenceLines } from "./order-evidence-input";

export const orderWorkbookColumns = ["Store code", "Supplier ID", "Order reference", "Expected delivery", "ItemCode", "Ordered units", "Agreed net unit cost"] as const;
const cleanId = /^[^\p{Cc}]{1,100}$/u;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function text(cell: Cell) {
  return typeof cell.value === "string" ? cell.value.trim() : "";
}
function decimal(cell: Cell) {
  return typeof cell.value === "number" && Number.isFinite(cell.value) ? String(cell.value) : text(cell);
}
function dateText(cell: Cell) {
  return cell.value instanceof Date && Number.isFinite(cell.value.getTime()) ? cell.value.toISOString().slice(0, 10) : text(cell);
}

export async function readOrderWorkbook(bytes: Buffer, expected: { storeCode: string; supplier: string }) {
  const book = await loadCheckedWorkbook(bytes);
  const sheet = book.getWorksheet("Confirmed Order");
  if (!sheet || !orderWorkbookColumns.every((column, index) => text(sheet.getRow(1).getCell(index + 1)) === column)) {
    throw new DeliveryInputError("Use the Confirmed Order worksheet and the specified columns.");
  }
  if (sheet.rowCount > 501) throw new DeliveryInputError("Use up to 500 order lines.");
  let orderRef = "", expectedDate = "";
  const pasted: string[] = [];
  for (let n = 2; n <= sheet.rowCount; n++) {
    const cells = orderWorkbookColumns.map((_, index) => sheet.getRow(n).getCell(index + 1));
    if (cells.every(cell => cell.value === null || cell.value === "")) continue;
    const [store, supplier, ref, item] = [0, 1, 2, 4].map(i => text(cells[i]));
    if (!cleanId.test(store) || !cleanId.test(supplier) || !cleanId.test(ref) || !cleanId.test(item)) {
      throw new DeliveryInputError("Row " + n + ": enter identifiers as text, preserving leading zeros.");
    }
    if (store !== expected.storeCode || supplier !== expected.supplier) throw new DeliveryInputError("Row " + n + ": store or supplier does not match the selected invoice.");
    const day = dateText(cells[3]);
    const date = new Date(day + "T00:00:00Z");
    if (!datePattern.test(day) || day.startsWith("0000") || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
      throw new DeliveryInputError("Row " + n + ": use a valid expected delivery date.");
    }
    if (orderRef && (orderRef !== ref || expectedDate !== day)) throw new DeliveryInputError("Use one order reference and delivery date per workbook.");
    orderRef = ref;
    expectedDate = day;
    pasted.push([item, decimal(cells[5]), decimal(cells[6])].join("\t"));
  }
  try {
    return { orderRef, expectedDate, lines: parseOrderEvidenceLines(pasted.join("\n")) };
  } catch {
    throw new DeliveryInputError("Use distinct ItemCodes, positive units and valid net GBP costs, with up to six decimal places.");
  }
}
