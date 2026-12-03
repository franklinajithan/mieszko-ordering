import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { readSession } from "@/lib/auth/session";
import { AccessLayout } from "./access-layout";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const config = browserAuthConfig();
  if (!config) notFound();
  if (await readSession((await cookies()).get(config.cookie)?.value)) redirect("/account");
  const { error } = await searchParams;

  return (
    <AccessLayout>
      <h1 id="access-heading" className="text-3xl font-semibold tracking-tight text-slate-950">Sign in</h1>
      <p className="mt-2 text-sm text-slate-600">Use your company account to continue.</p>
      {error && <p role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
        {error === "limited" ? "Sign-in is temporarily limited. Try again later." : "The username or password was not accepted."}
      </p>}
      <LoginForm />
    </AccessLayout>
  );
}
