import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export function OfficePageHeader({title,description,backLabel="Invoice Desk",backHref="/bookkeeping",eyebrow="Bookkeeping workspace"}:{
  title:string;description:string;backLabel?:string;backHref?:string;eyebrow?:string;
}){
  return <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
    <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-800 underline"><ArrowLeft aria-hidden="true" className="size-4"/>{backLabel}</Link>
    <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-emerald-800">{eyebrow}</p>
    <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
    <p className="mt-2 max-w-4xl text-sm leading-relaxed text-slate-600">{description}</p>
  </header>;
}
