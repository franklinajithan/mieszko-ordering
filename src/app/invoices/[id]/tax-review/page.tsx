import Link from "next/link";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {taxReviewEnabled,taxReviewView} from "@/lib/invoices/invoice-tax-review";
const cell=(v:string|number|null|undefined)=>({text:v==null?"Unknown":String(v)});
export default async function TaxReview({params}:{params:Promise<{id:string}>}){
 const config=browserAuthConfig(),id=userId((await params).id);if(!config||!id||!taxReviewEnabled())notFound();
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token);
 if(!digest)redirect("/login");const account=await readSession(token);if(!account||account.must_change_password)redirect("/account");
 const data=await taxReviewView(digest,id);if(!data)notFound();
 const {source,current,revisions,fresh}=data,oldRates=new Map(current?.input.lines.map(l=>[l.id,l.rate])??[]);
 return <main className="mx-auto max-w-6xl space-y-4 p-4">
  <Link className="underline" href={"/invoices/"+id}>Back to invoice and booking</Link>
  <h1 className="text-2xl font-semibold">VAT and header adjustment review · {source.reference}</h1>
  <p>Supplier {source.supplier} · Receipt review v{source.review_version}. This records original invoice arithmetic, not a VAT determination or proof of booking. Net line values are computed from the immutable invoice quantities and effective net unit costs. Resolve a discount or rounding difference explicitly; no amount is silently adjusted.</p>
  {current&&<section className="space-y-2 rounded border p-3"><h2 className="font-semibold">Latest saved tax review v{current.version} · {current.state}{fresh?"":" · source changed — recheck"}</h2>
   {current.result.issues.map(issue=><p role="status" key={issue}>{issue}</p>)}
   {current.result.totals&&<><WorkbookGrid title="VAT rate breakdown" scopeLabel="Saved original invoice review" canExport={false}
    columns={[{key:"rate",label:"VAT rate %",kind:"number"},{key:"net",label:"Net GBP",kind:"number"},{key:"vat",label:"VAT GBP",kind:"number"},{key:"gross",label:"Gross GBP",kind:"number"}]}
    rows={current.result.buckets.map(b=>({id:b.rate,cells:{rate:cell(b.rate),net:cell(b.net),vat:cell(b.vat),gross:cell(b.gross)}}))}/>
    <p>Calculated net £{current.result.totals.net} · VAT £{current.result.totals.vat} · Gross £{current.result.totals.gross}</p>
    <p>Printed less calculated: net £{current.result.totals.delta.net} · VAT £{current.result.totals.delta.vat} · Gross £{current.result.totals.delta.gross}</p></>}
  </section>}
  {source.can_approve&&<form method="post" encType="multipart/form-data" action={"/api/invoices/"+id+"/tax-review"} className="space-y-3 rounded border p-4">
   <input type="hidden" name="expected" value={current?.version??0}/><input type="hidden" name="review" value={source.review_version}/>
   <h2 className="font-semibold">Verify VAT by original invoice line</h2>
   <div className="overflow-auto"><table className="w-full text-sm"><thead><tr>{["Row","ItemCode","Qty","Net cost","Line net","VAT rate %"].map(x=><th key={x} className="p-2 text-left">{x}</th>)}</tr></thead>
    <tbody>{source.lines.map(l=><tr key={l.row} className="border-t"><td className="p-2">{l.row}</td><td>{l.item}</td><td>{l.qty}</td><td>{l.cost}</td><td>{l.net}</td><td><input name={"vat_"+l.row} aria-label={"VAT rate row "+l.row} defaultValue={oldRates.get(String(l.row))??""} placeholder="Unknown" maxLength={20} className="rounded border p-2 w-28"/></td></tr>)}</tbody></table></div>
   <label>Header adjustments (one per line: kind rate amount, e.g. charge 20 3.00; discount 5 1.00)<textarea name="adjustments" rows={5} maxLength={4000} className="block w-full rounded border p-2" defaultValue={current?.input.adjustments.map(a=>[a.kind,a.rate,a.amount].join(" ")).join("\n")??""}/></label>
   <p>Allocate a charge or discount across the exact VAT rates printed on the invoice. Do not repeat line discounts here. Leave adjustment list empty if none.</p>
   <div className="grid gap-3 sm:grid-cols-3">{(["net","vat","gross"] as const).map(k=><label key={k}>Printed {k} GBP<input name={k} required defaultValue={current?.input.printed[k]??""} className="block w-full rounded border p-2"/></label>)}</div>
   <label>Printed rounding rule<select name="rounding" required defaultValue={current?.input.rounding??""} className="block rounded border p-2"><option value="">Select verified rule</option><option value="line">Per line/adjustment</option><option value="rate">Per VAT rate</option></select></label>
   <label>Original document and decisions<textarea name="note" required maxLength={1000} className="block w-full rounded border p-2"/></label>
   <label><input type="checkbox" name="basis" value="yes" required/> I checked source lines after discounts, all separate adjustments and the printed totals.</label>
   <button className="w-fit rounded bg-emerald-800 px-4 py-2 text-white">Save financial review revision</button>
  </form>}
  <section><h2 className="font-semibold">Tax review history</h2>{revisions.slice(0,100).map(r=><p key={r.version} className="border-b py-2">v{r.version} · receipt review v{r.review_version} · {r.state} · {r.actor} · {r.at} · {r.note}</p>)}</section>
 </main>;
}
