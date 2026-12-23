import { Buffer as NodeBuffer } from "node:buffer";
import type { Readable } from "node:stream";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { SaxesParser } from "saxes";
import { fromBuffer } from "yauzl";
import type { Entry, ZipFile } from "yauzl";
import { z } from "zod";
import { optionalFields, readDeliveryWorkbook, type DeliveryWorkbookMapping } from "./workbook";

export const maxWorkbookSize = 4 * 1024 * 1024;
const maxExpandedSize = 16 * 1024 * 1024;
const maxRows = 10000;
const maxSheetRow = maxRows + 100;
const maxSheetColumn = 256;
const heading = z.string().trim().min(1).max(160);
const optionalColumns = Object.fromEntries(optionalFields.map(field => [field, heading.optional()]));
const mappingSchema = z.strictObject({
  worksheet: heading,
  headerRow: z.number().int().min(1).max(100),
  columns: z.strictObject({
    ...optionalColumns,
    deliveryId: heading,
    deliveryDate: heading,
    store: heading,
    supplierId: heading,
    deliveredQuantity: heading,
  }),
});

export class DeliveryInputError extends Error {}

export function parseDeliveryMapping(input: string): DeliveryWorkbookMapping {
  let json: unknown;
  try { json = JSON.parse(input); }
  catch { throw new DeliveryInputError("Enter a valid JSON column mapping."); }
  const result = mappingSchema.safeParse(json);
  if (!result.success) throw new DeliveryInputError("Check the worksheet, header row and mapped column names.");
  return result.data;
}

type StreamingZip = ZipFile & {
  eachEntry(): AsyncIterable<Entry>;
  openReadStreamPromise(entry: Entry): Promise<Readable>;
};

function openArchive(bytes: Buffer): Promise<StreamingZip> {
  return new Promise((resolve, reject) => fromBuffer(bytes, {
    lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true,
  }, (error, archive) => {
    if (error || !archive) reject(error ?? new Error("Invalid archive"));
    else resolve(archive as StreamingZip);
  }));
}

function coordinate(reference: string) {
  const parts = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,4})$/.exec(reference);
  if (!parts) throw new Error("Invalid cell reference");
  const column = [...parts[1]].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
  const row = Number(parts[2]);
  if (column > maxSheetColumn || row > maxSheetRow) throw new Error("Worksheet dimensions exceed limits");
  return { column, row };
}

function workbookXmlValidator() {
  let tags = 0;
  let mergedCells = 0;
  return (text: string) => {
    if (text.includes("\0")) throw new Error("Unsupported workbook XML");
    const parser = new SaxesParser();
    parser.on("doctype", () => { throw new Error("Unsupported workbook XML declaration"); });
    parser.on("opentag", ({ name, attributes }) => {
      if (++tags > 500000) throw new Error("Workbook XML exceeds the structural limit");
      const element = name.split(":").at(-1);
      if (element === "row" && name === "row") {
        const row = Number(attributes.r);
        if (!Number.isInteger(row) || row < 1 || row > maxSheetRow) throw new Error("Unsupported row reference");
      }
      if (element === "col") {
        const min = Number(attributes.min);
        const max = Number(attributes.max);
        if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > maxSheetColumn) {
          throw new Error("Unsupported column range");
        }
      }
      if (element === "c" && attributes.r) coordinate(attributes.r);
      if (element === "mergeCell" || element === "table" || element === "f" && attributes.ref) {
        const [from, to = from, extra] = (attributes.ref ?? "").split(":");
        if (extra) throw new Error("Unsupported cell range");
        const start = coordinate(from);
        const end = coordinate(to);
        if (end.row < start.row || end.column < start.column) throw new Error("Unsupported cell range");
        if (element === "mergeCell") {
          mergedCells += (end.row - start.row + 1) * (end.column - start.column + 1);
          if (mergedCells > 20000) throw new Error("Workbook exceeds merged cell limit");
        }
      }
    });
    parser.write(text).close();
  };
}

/** Decode and repackage bounded XML parts before passing the archive to ExcelJS. */
async function checkedArchive(bytes: Buffer, nebulaWideDefaultColumn = false) {
  const archive = await openArchive(bytes);
  const safe = new JSZip();
  const names = new Set<string>();
  const validateXml = workbookXmlValidator();
  let expanded = 0;
  try {
    if (archive.entryCount > 256) throw new Error("Too many parts");
    for await (const entry of archive.eachEntry()) {
      const name = entry.fileName;
      if (name.endsWith("/") && entry.uncompressedSize === 0) continue;
      if (!/^[A-Za-z0-9_./\[\]-]+\.(xml|rels)$/i.test(name) || names.has(name.toLowerCase())) {
        throw new Error("Unsupported or ambiguous archive part");
      }
      names.add(name.toLowerCase());
      if (entry.uncompressedSize > maxExpandedSize - expanded) throw new Error("Expansion limit exceeded");
      const stream = await archive.openReadStreamPromise(entry);
      const parts: Buffer[] = [];
      for await (const chunk of stream) {
        expanded += chunk.length;
        if (expanded > maxExpandedSize) throw new Error("Expansion limit exceeded");
        parts.push(chunk);
      }
      let text = new TextDecoder("utf-8", { fatal: true }).decode(NodeBuffer.concat(parts));
      // Nebula exports format all unused columns to XFD. Remove only the
      // known trailing formatting declaration, never cells or row data.
      // The starting column varies with the user's Nebula column layout.
      // The same structural validator still rejects cells/ranges over 256.
      if (nebulaWideDefaultColumn && name === "xl/worksheets/sheet1.xml") {
        text = text.replace(/<col min="([1-9][0-9]{0,2})" max="16384" width="[0-9]+(?:\.[0-9]+)?" customWidth="1" style="[0-9]+"\/>/g, (declaration, start: string) => Number(start) >= 2 && Number(start) <= maxSheetColumn ? "" : declaration);
      }
      validateXml(text);
      safe.file(name, text);
    }
    if (!safe.file("xl/workbook.xml")) throw new Error("Workbook content missing");
    return safe.generateAsync({ type: "arraybuffer", compression: "STORE" });
  } finally {
    archive.close();
  }
}

export async function loadCheckedWorkbook(bytes: Buffer, nebulaWideDefaultColumn = false) {
  if (bytes.length < 1 || bytes.length > maxWorkbookSize) throw new DeliveryInputError("Upload an XLSX workbook of up to 4 MB.");
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(await checkedArchive(bytes, nebulaWideDefaultColumn));
  } catch {
    throw new DeliveryInputError("This file is not a supported XLSX workbook or exceeds the workbook limits.");
  }

  return workbook;
}

export async function decodeDeliveryUpload(bytes: Buffer, mapping: DeliveryWorkbookMapping, store: { code: string; name: string }) {
  const workbook = await loadCheckedWorkbook(bytes);
  return decodeDeliveryWorkbook(workbook, mapping, store);
}

/** Reuse the same bounded row validation for a verified Nebula detail export. */
export function decodeDeliveryWorkbook(workbook: ExcelJS.Workbook, mapping: DeliveryWorkbookMapping, store: { code: string; name: string }) {
  const sheet = workbook.getWorksheet(mapping.worksheet);
  if (sheet && sheet.rowCount > maxRows + mapping.headerRow) throw new DeliveryInputError("Use up to 10,000 worksheet rows per import.");
  const allowedStores = [store.code.toLowerCase(), store.name.toLowerCase()];
  const records = [];
  let recordBytes = 0;
  try {
    for (const record of readDeliveryWorkbook(workbook, mapping)) {
      if ("issues" in record) {
        const issue = record.issues[0];
        throw new DeliveryInputError(`Row ${record.row}, ${issue.field}. ${issue.message}.`);
      }
      const { deliveryId, deliveryDate, supplierId, deliveredQuantity, store: sourceStore } = record.values;
      if (!sourceStore || !allowedStores.includes(sourceStore.toLowerCase())) {
        throw new DeliveryInputError(`Row ${record.row} does not match the selected store name or code.`);
      }
      if (!deliveryId || !deliveryDate || deliveryDate.startsWith("0000") || !supplierId || !deliveredQuantity ||
        !/^-?\d{1,20}(\.\d{1,12})?$/.test(deliveredQuantity) ||
        Object.values(record.raw).some(value => value.length > 512 || value.includes("\0")) ||
        Object.values(record.values).some(value => value.length > 512 || value.includes("\0"))) {
        throw new DeliveryInputError(`Row ${record.row} contains an unsupported field value.`);
      }
      const observation = {
        source_row: record.row,
        delivery_ref: deliveryId,
        business_date: deliveryDate,
        supplier_ref: supplierId,
        delivered_quantity: deliveredQuantity,
        normalised_values: record.values,
        raw_values: record.raw,
      };
      recordBytes += Buffer.byteLength(JSON.stringify(observation));
      if (recordBytes > 8 * 1024 * 1024) throw new DeliveryInputError("Split the workbook into smaller imports.");
      records.push(observation);
    }
  } catch (error) {
    if (error instanceof DeliveryInputError) throw error;
    throw new DeliveryInputError(error instanceof Error ? error.message : "Check the workbook column mapping.");
  }
  if (!records.length) throw new DeliveryInputError("This worksheet contains no delivery rows after the header.");
  return records;
}
