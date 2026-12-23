import {describe,it,expect} from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import {decodeNebulaWorkbook,nebulaPreview} from "./nebula-workbook";
const store={code:"WAT",name:"Watford"};
const meta={delivery:"12345",date:"2026-01-02",supplier:"Example Supplier",dispatch:"REF-123"};
const headers=["Line #","Item Code","Supp. Code","Inner EAN","Item Name (Long)","Del Total Unit","Rec Total Unit","Del Case size","Del Case Qty","Del Unit Qty","Delivered Case Cost","Total Net Cost","New Retail","Delivery New Margin"];
async function example(omit?:string, blankLine=false){
  const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet("Table");
  const vals=[blankLine?null:1,"M0001","SUP1",1234567890123,"Sample",1.672,1.6,1.7,0,0,10.268,10.268,16,18.25];
  sheet.addRow(headers.filter(h=>h!==omit));sheet.addRow(vals.filter((_,i)=>headers[i]!==omit));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
describe("Nebula source deliveries",()=>{
  it("keeps decimal delivered quantities, barcode, source row, store and verified metadata",async()=>{
    const out=await decodeNebulaWorkbook(await example(),meta,store);
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({source_row:2,delivery_ref:"12345",business_date:"2026-01-02",supplier_ref:"Example Supplier",delivered_quantity:"1.672",normalised_values:{itemCode:"M0001",barcode:"1234567890123",store:"WAT"}});
    expect(out.rows[0].normalised_values.invoiceNumber).toBeUndefined();
    expect(out.rows[0].normalised_values.status).toBeUndefined();
    expect(out.mapping.nebula.dispatch).toBe("REF-123");
  });
  it("accepts genuine item rows without Line #",async()=>{
    const out=await decodeNebulaWorkbook(await example(undefined,true),meta,store);
    expect(out.rows[0].source_row).toBe(2);
  });
  it.each([57,59,67,82])("clips the Nebula trailing default formatting declaration starting at %i",async(start)=>{
    const zip=await JSZip.loadAsync(await example());
    const name="xl/worksheets/sheet1.xml";
    const xml=await zip.file(name)!.async("string");
    zip.file(name,xml.replace("<sheetData>",`<cols><col min="${start}" max="16384" width="9.140625" customWidth="1" style="1"/></cols><sheetData>`));
    const bytes=await zip.generateAsync({type:"nodebuffer"});
    expect((await decodeNebulaWorkbook(bytes,meta,store)).rows).toHaveLength(1);
  });
  it("does not bypass actual out-of-range cells or unsupported column declarations",async()=>{
    const name="xl/worksheets/sheet1.xml";
    for(const change of [
      (s:string)=>s.replace("<sheetData>",'<cols><col min="59" max="16384" width="9.140625" customWidth="1" style="1"/></cols><sheetData>').replace("</row>",'<c r="XFD1" t="n"><v>1</v></c></row>'),
      (s:string)=>s.replace("<sheetData>",'<cols><col min="1" max="16384" width="9.140625" customWidth="1" style="1"/></cols><sheetData>'),
    ]){
      const zip=await JSZip.loadAsync(await example());
      zip.file(name,change(await zip.file(name)!.async("string")));
      await expect(decodeNebulaWorkbook(await zip.generateAsync({type:"nodebuffer"}),meta,store)).rejects.toThrow("exceeds the workbook limits");
    }
  });
  it("fails closed if the delivered quantity header changes",async()=>expect(decodeNebulaWorkbook(await example("Del Total Unit"),meta,store)).rejects.toThrow("Del Total Unit"));
  it("previews delivered and received quantities and source margin separately",async()=>{
    const p=await nebulaPreview(await example(),0);
    expect(p.rows[0].values[p.headers.indexOf("Del Total Unit")]).toBe("1.672");
    expect(p.rows[0].values[p.headers.indexOf("Rec Total Unit")]).toBe("1.6");
    expect(p.rows[0].values[p.headers.indexOf("Delivery New Margin")]).toBe("18.25");
  });
});
