import { cookies } from "next/headers";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { navigationProfile } from "@/lib/auth/navigation";
import { NavigationProfileProvider } from "@/components/layout/navigation-profile";
import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { ErpMismatchModalHost } from "@/components/ui/erp-mismatch-modal";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mieszko Retail Management System",
  description: "Retail operations, ordering and supplier management for Mieszko.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const config = process.env.MRMS_AUTH_ENFORCE === "1" ? browserAuthConfig() : null;
  const token = config && (await cookies()).get(config.cookie)?.value;
  const profile = token ? await navigationProfile(token) : null;
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-screen antialiased">
        <NavigationProfileProvider key={profile?.username} profile={profile}>{children}</NavigationProfileProvider>
        <ErpMismatchModalHost />
      </body>
    </html>
  );
}
