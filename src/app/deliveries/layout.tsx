import {AppShell} from "@/components/layout/app-shell";

export default function DeliveryDetailLayout({children}:{children:React.ReactNode}){
  return process.env.MRMS_AUTH_ENFORCE==="1"?<AppShell contentAs="div" workspace="Delivery">{children}</AppShell>:children;
}
