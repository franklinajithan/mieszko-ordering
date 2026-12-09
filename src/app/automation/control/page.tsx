import { AppShell } from "@/components/layout/app-shell";
import { AutomationControl } from "./automation-control";

export default function AutomationControlPage() {
  return (
    <AppShell title="Automation Control Centre" description="Manage store workflows, run jobs and review their results.">
      <AutomationControl />
    </AppShell>
  );
}
