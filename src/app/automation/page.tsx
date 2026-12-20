import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { CrmAutomation } from "@/components/operations/crm-automation";

export default function AutomationPage() {
  return <AppShell title="CRM Downloads" description="Store URLs, nightly eligibility and daily report requests."><div className="space-y-4"><Link href="/operations" className="inline-flex rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800">Import monitoring and recovery</Link><CrmAutomation /></div></AppShell>;
}
