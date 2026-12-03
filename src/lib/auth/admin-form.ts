import type { AccountChange } from "./admin";
import { validateNewPassword } from "./credentials";

export function userId(value: string | null) {
  return value && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= BigInt("9223372036854775807") ? value : null;
}

export function accountChange(form: URLSearchParams): AccountChange | null {
  const type = form.get("admin-action");
  const name = (form.get("name") ?? "").trim();
  const validName = name.length >= 1 && name.length <= 160;
  const password = form.get("temporary-password") ?? "";
  if (type === "create") {
    const username = (form.get("username") ?? "").trim().toLowerCase();
    return /^[a-z0-9][a-z0-9_.-]{2,63}$/.test(username) && validName && validateNewPassword(password)
      ? { type, username, name, password } : null;
  }

  const id = userId(form.get("user"));
  if (!id) return null;
  if (type === "reset") return validateNewPassword(password) ? { type, id, password } : null;
  if (type === "revoke" || type === "unlock") return { type, id };
  if (type !== "access" || !validName) return null;

  const roles = [...new Set(form.getAll("role"))];
  const stores = [...new Set(form.getAll("store").map(Number))];
  if (roles.length > 30 || roles.some(role => !/^[a-z_]{1,50}$/.test(role))) return null;
  if (stores.length > 100 || stores.some(store => !Number.isInteger(store) || store < 1 || store > 2147483647)) return null;
  return { type, id, name, active: form.get("active") === "on", roles, stores, allStores: form.get("all-stores") === "on" };
}

export function auditFilters(params: URLSearchParams) {
  const event = params.get("event") ?? "";
  const actor = (params.get("actor") ?? "").trim().toLowerCase();
  return {
    before: userId(params.get("before")),
    event: /^[a-z_]{1,64}$/.test(event) ? event : "",
    actor: /^[a-z0-9][a-z0-9_.-]{2,63}$/.test(actor) ? actor : "",
  };
}
