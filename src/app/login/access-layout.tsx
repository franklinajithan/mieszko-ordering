import { ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

export function AccessLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-100 px-4 py-6 sm:px-8 sm:py-10">
      <div className="w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 md:grid md:grid-cols-[0.95fr_1.05fr]">
        <div className="flex flex-col justify-between gap-10 bg-[#101d34] px-6 py-7 text-white sm:px-10 md:min-h-[570px] md:py-11">
          <div>
            <div className="mb-6 flex items-center gap-3 md:mb-16">
              <span aria-hidden="true" className="grid size-10 place-items-center rounded-lg bg-white text-xl font-bold text-[#101d34]">M</span>
              <span className="text-lg font-semibold">Mieszko</span>
            </div>
            <p className="text-3xl font-semibold tracking-tight md:text-5xl">MRMS 2.0</p>
            <p className="mt-3 max-w-52 text-base leading-relaxed text-slate-200">Mieszko Retail Management System</p>
          </div>
          <p className="flex items-center gap-2 text-sm text-slate-200">
            <ShieldCheck className="size-5 shrink-0" aria-hidden="true" />
            Secure access for authorised Mieszko staff
          </p>
        </div>
        <div className="flex flex-col justify-between gap-10 px-6 py-8 sm:px-10 md:px-12 md:py-11">
          <section className="my-auto" aria-labelledby="access-heading">{children}</section>
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-600">
            <span>© {new Date().getUTCFullYear()} Mieszko</span>
            <span>Version 2.0</span>
          </footer>
        </div>
      </div>
    </main>
  );
}
