import {AppShell} from "@/components/layout/app-shell";

export default function WorkflowLayout({children}:{children:React.ReactNode}){
  return process.env.MRMS_AUTH_ENFORCE==="1" ? <AppShell contentAs="div">{children}</AppShell> : children;
}
