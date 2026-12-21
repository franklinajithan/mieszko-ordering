import {z} from "zod";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import {paymentBookMapping,readPaymentBook} from "./payment-book-workbook";

const profileShape=z.strictObject({storeCode:z.string().min(1).max(30),spreadsheetId:z.string().regex(/^[A-Za-z0-9_-]{10,160}$/),
  sheetId:z.number().int().nonnegative().max(2147483647),mapping:z.unknown(),endColumn:z.string().regex(/^[A-Z]{1,2}$/),
  endRow:z.number().int().min(2).max(600)});
export function sheetsProfiles(raw:string){
  const profiles=z.array(profileShape).max(20).parse(JSON.parse(raw)).map(p=>{
    const mapping=paymentBookMapping(JSON.stringify(p.mapping));
    if(p.endRow>mapping.headerRow+500||p.endRow<=mapping.headerRow)throw new Error("Invalid row bounds");
    return {...p,mapping};
  });
  if(new Set(profiles.map(p=>p.storeCode)).size!==profiles.length)throw new Error("Duplicate store configuration");
  return profiles;
}
type Profile=ReturnType<typeof sheetsProfiles>[number];
const metadata=z.object({sheets:z.array(z.object({properties:z.object({sheetId:z.number(),title:z.string(),hidden:z.boolean().optional()})}))});
const values=z.object({majorDimension:z.literal("ROWS"),values:z.array(z.array(z.string().max(512)).max(256)).max(600)});
const fixedDate=new Date("2000-01-01T00:00:00Z");
export async function sheetSnapshot(profile:Profile,accessToken:string,request:typeof fetch=fetch){
  if(!accessToken||/[\r\n]/.test(accessToken))throw new Error("Read-only credential unavailable");
  const base="https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(profile.spreadsheetId);
  const get=async(url:string)=>{
    const response=await request(url,{method:"GET",headers:{Authorization:"Bearer "+accessToken},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error("Sheets read failed");
    // Bound the response before JSON decoding.
    const reader=response.body?.getReader();
    if(!reader)throw new Error("No source response");
    const parts:Uint8Array[]=[];let size=0;
    while(true){const result=await reader.read();if(result.done)break;size+=result.value.byteLength;
      if(size>2*1024*1024){await reader.cancel();throw new Error("Source exceeds size limit");}parts.push(result.value);}
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  };
  const meta=metadata.parse(await get(base+"?fields=sheets.properties(sheetId,title,hidden)"));
  const sheet=meta.sheets.find(s=>s.properties.sheetId===profile.sheetId)?.properties;
  if(!sheet||sheet.hidden||sheet.title!==profile.mapping.worksheet)throw new Error("Configured visible worksheet not verified");
  const range="'"+sheet.title.replaceAll("'","''")+"'!A1:"+profile.endColumn+profile.endRow;
  const result=values.parse(await get(base+"/values/"+encodeURIComponent(range)+"?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE"));
  if(result.values.length>profile.endRow)throw new Error("Out of bound source rows");
  const book=new ExcelJS.Workbook();book.created=fixedDate;book.modified=fixedDate;
  const target=book.addWorksheet(sheet.title);
  for(const [i,row] of result.values.entries())for(const [j,value] of row.entries())if(value!=="")target.getCell(i+1,j+1).value=value;
  // Stable archive metadata for exact-content deduplication in the existing importer.
  const zip=await JSZip.loadAsync(await book.xlsx.writeBuffer() as unknown as ArrayBuffer);
  zip.forEach((_,entry)=>{entry.date=fixedDate;});
  const bytes=await zip.generateAsync({type:"nodebuffer",compression:"DEFLATE"});
  const rows=await readPaymentBook(bytes,profile.mapping,profile.storeCode);
  return {bytes,rows,mapping:profile.mapping,name:"google-payment-book-"+profile.storeCode+".xlsx"};
}
