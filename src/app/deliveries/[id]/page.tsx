import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { userId } from "@/lib/auth/admin-form";
import { digestSessionToken } from "@/lib/auth/credentials";
import { deliveryImportDetails, deliveryImportsEnabled } from "@/lib/deliveries/imports";

import { scanEnabled } from "@/lib/invoices/delivery-scans";

export default async function DeliveryImportPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ after?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !deliveryImportsEnabled()) notFound();
  const { id } = await params;
  if (!userId(id)) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const { after } = await searchParams;
  const rowCursor = after && /^\d{1,5}$/.test(after) ? Number(after) : 0;
  const detail = await deliveryImportDetails(digest, id, rowCursor);
  if (!detail) notFound();
  const rows = detail.rows.slice(0, 30);
  const showScans = scanEnabled() && detail.can_view_invoices;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <Link href="/deliveries" className="text-sm font-medium text-emerald-800 underline">Import history</Link>
      <h1 className="mt-2 break-all text-2xl font-semibold">{detail.name}</h1>
      <p className="mt-2">{detail.store} · {detail.count} rows</p>
      {detail.can_export && <a href={`/api/delivery-imports/${id}`} className="mt-3 inline-block text-emerald-800 underline">
        Download original workbook
      </a>}
      {rows.length === 0 ? <p className="mt-5">There are no more rows in this import.</p> :
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b">
              {["Source row", "Delivery", "Business date", "Supplier", "Product", "Barcode", "Delivered", ...(showScans ? ["Invoice"] : [])].map(label =>
                <th className="p-2" key={label}>{label}</th>)}
            </tr></thead>
            <tbody>{rows.map(row => <tr key={row.row} className="border-b">
              <td className="p-2">{row.row}</td><td className="p-2">{row.delivery}</td>
              <td className="p-2">{row.day}</td><td className="p-2">{row.supplier}</td>
              <td className="p-2">{row.product ?? row.code ?? "—"}</td>
              <td className="p-2">{row.barcode ?? "—"}</td><td className="p-2">{row.quantity}</td>
              {showScans && <td className="p-2"><Link className="underline"
                href={`/deliveries/${id}/invoice-scan/${row.row}`}>Invoice drafts</Link></td>}
            </tr>)}</tbody>
          </table>
        </div>}
      {detail.rows.length > rows.length && <Link className="mt-4 inline-block underline"
        href={`/deliveries/${id}?after=${rows.at(-1)!.row}`}>More rows</Link>}
    </main>
  );
}
