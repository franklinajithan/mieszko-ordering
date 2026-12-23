import { loadCheckedWorkbook, decodeDeliveryWorkbook, DeliveryInputError } from "./upload";
import type { DeliveryWorkbookMapping } from "./workbook";

export type NebulaMetadata={delivery:string;date:string;supplier:string;dispatch:string};
const COLUMNS = {
  deliveredQuantity:"Del Total Unit", itemCode:"Item Code", barcode:"Inner EAN",
  supplierProductCode:"Supp. Code",productName:"Item Name (Long)",
  caseSize:"Del Case size",cases:"Del Case Qty",units:"Del Unit Qty",
  caseCost:"Delivered Case Cost",retailPrice:"New Retail",
} as const;
const VIRTUAL={deliveryId:"__MRMS_DeliveryId",deliveryDate:"__MRMS_DeliveryDate",store:"__MRMS_Store",supplierId:"__MRMS_Supplier"} as const;
export async function decodeNebulaWorkbook(bytes:Buffer,meta:NebulaMetadata,store:{code:string;name:string}){
  const workbook=await loadCheckedWorkbook(bytes,true);
  const sheet=workbook.getWorksheet("Table");
  if(!sheet || sheet.rowCount<2 || sheet.rowCount>10001 || sheet.columnCount>252) throw new DeliveryInputError("Expected the Nebula Table worksheet with 1–10,000 items.");
  const headers=new Map<string,number[]>();
  sheet.getRow(1).eachCell((c,i)=>{if(typeof c.value==="string"){const k=c.value.trim();headers.set(k,[...(headers.get(k)??[]),i]);}});
  for(const name of Object.values(COLUMNS)) if(headers.get(name)?.length!==1) throw new DeliveryInputError("Nebula column missing or ambiguous: "+name);
  if(headers.get("Line #")?.length!==1 || Object.values(VIRTUAL).some(h=>headers.has(h))) throw new DeliveryInputError("Unexpected Nebula headers.");
  const metadata=[meta.delivery,meta.date,store.code,meta.supplier];
  if(!/^\d{1,20}$/.test(meta.delivery)||!/^\d{4}-\d{2}-\d{2}$/.test(meta.date)||!meta.supplier.trim()||metadata.some(v=>v.length>512)) throw new DeliveryInputError("Delivery metadata is invalid.");
  const offset=sheet.columnCount;
  Object.values(VIRTUAL).forEach((h,i)=>sheet.getCell(1,offset+i+1).value=h);
  const lineColumn=headers.get("Line #")![0];
  for(let n=2;n<=sheet.rowCount;n++){
    const row=sheet.getRow(n);
    if(!row.hasValues) continue;
    const line=row.getCell(lineColumn).value;
    const code=row.getCell(headers.get(COLUMNS.itemCode)![0]).value;
    const product=row.getCell(headers.get(COLUMNS.productName)![0]).value;
    // The real export includes zero-delivered/free items with no assigned Line #.
    // They are still evidence; keep the physical worksheet row for identity.
    const validLine=line===null||line===undefined||line===""||(typeof line==="number"&&Number.isSafeInteger(line)&&line>0);
    if(!validLine||!(typeof code==="string"&&code.trim()||typeof code==="number")||typeof product!=="string"||!product.trim()) throw new DeliveryInputError("Unexpected delivery item at row "+n);
    metadata.forEach((v,i)=>row.getCell(offset+i+1).value=v);
  }
  const mapping:DeliveryWorkbookMapping={worksheet:"Table",headerRow:1,columns:{...COLUMNS,...VIRTUAL}};
  // Original XLSX bytes remain unchanged. The extra provenance explains the
  // virtual metadata columns and keeps Dispatch No distinct from invoice number.
  const rows=decodeDeliveryWorkbook(workbook,mapping,store);
  return {rows,mapping:{...mapping,nebula:{...meta,store:store.code}}};
}
export async function nebulaPreview(bytes:Buffer,after:number){
  const workbook=await loadCheckedWorkbook(bytes,true),sheet=workbook.getWorksheet("Table");
  if(!sheet||sheet.rowCount>10001) throw new DeliveryInputError("Unexpected Nebula worksheet.");
  const wanted=["Item Code","Supp. Code","Inner EAN","Item Name (Long)","Del Total Unit","Rec Total Unit","Delivered Case Cost","Total Net Cost","New Retail","Delivery New Margin"];
  const columns=wanted.map(h=>{
    const positions:number[]=[];sheet.getRow(1).eachCell((c,i)=>{if(c.value===h)positions.push(i);});
    if(positions.length!==1)throw new DeliveryInputError("Missing or ambiguous column: "+h);
    return positions[0];
  });
  const rows=[];
  for(let n=Math.max(2,after+1);n<=sheet.rowCount&&rows.length<50;n++){
    const row=sheet.getRow(n); if(!row.hasValues)continue;
    rows.push({row:n,values:columns.map(c=>{const v=row.getCell(c).value;return typeof v==="string"||typeof v==="number"?String(v).slice(0,512):"";})});
  }
  return {headers:wanted,rows,total:sheet.rowCount-1};
}
