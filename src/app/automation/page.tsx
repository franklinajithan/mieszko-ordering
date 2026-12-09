import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { CrmAutomation } from "@/components/operations/crm-automation";

export default function AutomationPage() {
  return <AppShell title="CRM Downloads" description="Store URLs, nightly eligibility and daily report requests."><div className="space-y-4">
    <Link className="inline-flex rounded-lg border bg-white px-3 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-50" href="/automation/control">
      Automation Control Centre
    </Link>
    <CrmAutomation />
  </div></AppShell>;
}
