import {cookies} from "next/headers";
import {Readable} from "node:stream";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {invoiceEvidenceOptions, invoiceHeader, invoiceReportRows, invoicesEnabled, type ReconciliationRow} from "@/lib/invoices/register";

const baseHeaders={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const error=(status:number,message:string)=>Response.json({error:message},{status,headers:baseHeaders});
const price=(r:ReconciliationRow)=>r.reported_price_difference===null?"Unverified":r.reported_price_difference?"Differs":"Agrees";
const cells=(r:ReconciliationRow)=>[r.code,r.invoice_qty,r.invoice_cost,r.delivery_qty,r.delivery_min_cost,r.delivery_max_cost,r.quantity_status,price(r)];
const columns=["Item Code","Invoice quantity","Invoice net unit cost","Scan quantity","Scan minimum unit cost","Scan maximum unit cost","Quantity comparison","Price comparison"];

export const GET=guardApi(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
  const config=browserAuthConfig(), id=userId((await params).id);
  if(!config||!id||!invoicesEnabled()) return error(404,"Invoice unavailable.");
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  const session=await readSession(token);
  if(!digest||!session||session.must_change_password) return error(404,"Invoice unavailable.");
  const invoice=await invoiceHeader(digest,id);
  if(!invoice?.can_export) return error(404,"Invoice unavailable.");
  const query=new URL(request.url).searchParams;
  const format=query.get("format"), scope=query.get("scope"), delivery=query.get("delivery");
  if((format!=="pdf"&&format!=="xlsx")||(scope!==null&&!["exceptions","missing","prices"].includes(scope))) return error(400,"Select a report type.");
  const evidence=delivery ? (await invoiceEvidenceOptions(digest,id)).find(item=>item.id===delivery) : undefined;
  if((delivery||scope)&&!evidence) return error(400,"Select an available delivery workbook.");
  const report=await invoiceReportRows(digest,id,evidence?.id??null,scope==="exceptions",scope==="missing"||scope==="prices"?scope:"all");
  if(!report) return error(404,"Invoice unavailable.");
  if(report.rows.length>2000) return error(422,"This report exceeds 2,000 rows. Use a narrower source workbook.");
  const meta=[
    ["Store",invoice.store],["Supplier",invoice.supplier_ref],["Invoice",invoice.invoice_ref],["Invoice date",invoice.day],
    ["Delivery evidence",evidence?.name??"Not selected"],["Report scope",scope??"Full comparison"],
    ["Scan rows without Item Code",String(report.unkeyed)],
    ["Note","A scan difference is not proof of shortage. Verify units, price basis and physical receipt before claiming."],
  ];
  const filename=`MRMS-invoice-${id}-${scope??"full"}.${format}`;
  const headers={...baseHeaders,"Content-Disposition":`attachment; filename="${filename}"`};
  if(format==="xlsx"){
    const book=new ExcelJS.Workbook();
    book.addWorksheet("Summary").addRows(meta);
    const append=(name:string,rows:ReconciliationRow[])=>{
      const sheet=book.addWorksheet(name,{views:[{state:"frozen",ySplit:1}]});
      sheet.addRow(columns).font={bold:true};
      sheet.addRows(rows.map(cells));
      sheet.columns.forEach((col,i)=>{col.width=i===0?25:23;});
    };
    append("Comparison",report.rows);
    append("Quantity review",report.rows.filter(r=>r.quantity_status!=="Quantity agrees"));
    append("Price review",report.rows.filter(r=>r.reported_price_difference!==false));
    const xlsx=await book.xlsx.writeBuffer();
    return new Response(new Uint8Array(xlsx),{headers:{...headers,"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}});
  }
  const pdf=new PDFDocument({size:"A4",margin:42});
  const stream=Readable.toWeb(pdf) as ReadableStream<Uint8Array>;
  pdf.fontSize(17).text("MRMS invoice comparison").moveDown();
  pdf.fontSize(10);
  for(const [k,v] of meta) pdf.text(k+": "+v);
  pdf.moveDown();
  for(const r of report.rows){
    pdf.font("Helvetica-Bold").text(r.code).font("Helvetica");
    pdf.text(`Invoice qty ${r.invoice_qty??"n/a"} | Scan qty ${r.delivery_qty??"n/a"} | ${r.quantity_status}`);
    pdf.text(`Invoice net cost ${r.invoice_cost??"n/a"} | Scan cost ${r.delivery_min_cost??"n/a"} to ${r.delivery_max_cost??"n/a"} | ${price(r)}`).moveDown(0.45);
  }
  pdf.end();
  return new Response(stream,{headers:{...headers,"Content-Type":"application/pdf"}});
});
