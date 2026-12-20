import { Suspense } from "react";
import { DashboardOverview } from "@/components/layout/dashboard-overview";
import { AppShell } from "@/components/layout/app-shell";

export default async function HomePage({searchParams}:{searchParams:Promise<{view?:string|string[];store?:string|string[]}>}) {
  const params=await searchParams;
  return <AppShell title="Dashboard" description="Daily and weekly Normal Sales by store.">
    <Suspense fallback={<p role="status">Loading store sales…</p>}><DashboardOverview params={params}/></Suspense>
  </AppShell>;
}
