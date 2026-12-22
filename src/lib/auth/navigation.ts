import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { navGroups } from "@/components/layout/navigation";
import { claimFollowupsEnabled } from "@/lib/invoices/claim-followups";
import { catalogueFollowupsEnabled } from "@/lib/deliveries/catalogue-followups";
import { deliveryImportsEnabled, deliveryNavigation } from "@/lib/deliveries/imports";
import { bookkeepingQueueEnabled, bookkeepingStores } from "@/lib/invoices/bookkeeping-queue";
import { paymentBookImportsEnabled } from "@/lib/invoices/payment-book-import";
import { canViewInvoices, invoicesEnabled } from "@/lib/invoices/register";
import { digestSessionToken } from "./credentials";
import { accountDetails, readSession } from "./session";

export type NavigationPreferences = { compact: boolean; favourites: string[]; recent: string[] };
export type NavigationProfile = {
  username: string;
  roles: string[];
  stores: string[];
  allStores: boolean;
  links: string[];
  preferences: NavigationPreferences;
};

export async function navigationProfile(token: string): Promise<NavigationProfile | null> {
  const digest = digestSessionToken(token);
  if (!digest) return null;
  const account = await readSession(token);
  if (!account || account.must_change_password) return null;
  const details = await accountDetails(token);
  if (!details) return null;
  const access = deliveryImportsEnabled() ? await deliveryNavigation(digest) : null;
  const invoice = invoicesEnabled() && await canViewInvoices(digest);
  const bookkeeping = invoice && bookkeepingQueueEnabled() && (await bookkeepingStores(digest)).length > 0;
  const links = account.can_manage_users ? navGroups.flatMap(group => group.items.map(item => item.href))
    .filter(href => !["/setup", "/deliveries", "/purchase-history", "/delivery-quality", "/invoices", "/bookkeeping", "/bookkeeping/payment-book", "/bookkeeping/closeout", "/bookkeeping/catalogue", "/bookkeeping/claims"].includes(href)) : [];
  if (access?.delivery) links.push("/deliveries");
  if (access?.purchase) links.push("/purchase-history");
  if (access?.quality) links.push("/delivery-quality");
  if (invoice) links.push("/invoices");
  if (bookkeeping) {
    links.push("/bookkeeping", "/bookkeeping/closeout");
    if (catalogueFollowupsEnabled()) links.push("/bookkeeping/catalogue");
    if (claimFollowupsEnabled()) links.push("/bookkeeping/claims");
    if (paymentBookImportsEnabled()) links.push("/bookkeeping/payment-book");
  }
  if (account.can_manage_users) links.push("/account/users", "/account/roles", "/account/audit", "/account/security");
  links.push("/account");

  const [preferences] = await getDb().execute<NavigationPreferences>(sql`
    SELECT compact, favourites, recent FROM mrms_identity.navigation_preferences WHERE user_id = ${account.id}
  `);
  return {
    username: account.username, roles: details.roles, stores: details.stores, allStores: details.all_stores,
    links, preferences: {
      compact: preferences?.compact ?? false,
      favourites: (preferences?.favourites ?? []).filter(path => links.includes(path)),
      recent: (preferences?.recent ?? []).filter(path => links.includes(path)),
    },
  };
}

export async function saveNavigationPreference(token: string, form: URLSearchParams) {
  const profile = await navigationProfile(token);
  const digest = digestSessionToken(token);
  if (!profile || !digest) return false;
  const kind = form.get("preference");
  const path = form.get("path") ?? "";
  const enabled = form.get("enabled") === "1";
  if (kind !== "compact" && ((kind !== "favourite" && kind !== "recent") || !profile.links.includes(path))) return false;

  return getDb().transaction(async tx => {
    const [owner] = await tx.execute<{ user_id: string }>(sql`
      SELECT s.user_id FROM mrms_identity.sessions s JOIN mrms_identity.users u ON u.id = s.user_id
      WHERE s.token_digest = ${digest} AND s.revoked_at IS NULL AND s.expires_at > statement_timestamp()
        AND u.is_active AND NOT u.must_change_password
    `);
    if (!owner) return false;
    await tx.execute(sql`
      INSERT INTO mrms_identity.navigation_preferences (user_id) VALUES (${owner.user_id}) ON CONFLICT DO NOTHING
    `);
    if (kind === "compact") {
      await tx.execute(sql`UPDATE mrms_identity.navigation_preferences SET compact = ${enabled} WHERE user_id = ${owner.user_id}`);
    } else if (kind === "recent") {
      await tx.execute(sql`
        UPDATE mrms_identity.navigation_preferences SET recent = (array_prepend(${path}, array_remove(recent, ${path})))[1:5]
        WHERE user_id = ${owner.user_id}
      `);
    } else {
      await tx.execute(sql`
        UPDATE mrms_identity.navigation_preferences SET favourites = CASE WHEN ${enabled}
          THEN (array_append(array_remove(favourites, ${path}), ${path}))[1:100]
          ELSE array_remove(favourites, ${path}) END WHERE user_id = ${owner.user_id}
      `);
    }
    return true;
  });
}
