"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { NavigationPreferences, NavigationProfile } from "@/lib/auth/navigation";

type PreferenceAction =
  | { preference: "compact"; enabled: boolean }
  | { preference: "favourite"; path: string; enabled: boolean }
  | { preference: "recent"; path: string };

const NavigationContext = createContext<{
  profile: NavigationProfile;
  preferences: NavigationPreferences;
  update: (action: PreferenceAction) => void;
  failed: boolean;
} | null>(null);

export function NavigationProfileProvider({ profile, children }: { profile: NavigationProfile | null; children: ReactNode }) {
  const [preferences, setPreferences] = useState(profile?.preferences);
  const [failed, setFailed] = useState(false);
  const queue = useRef(Promise.resolve());

  const update = useCallback((action: PreferenceAction) => {
    setPreferences(current => {
      if (!current) return current;
      if (action.preference === "compact") return { ...current, compact: action.enabled };
      if (action.preference === "recent") {
        return { ...current, recent: [action.path, ...current.recent.filter(path => path !== action.path)].slice(0, 5) };
      }
      const remaining = current.favourites.filter(path => path !== action.path);
      return { ...current, favourites: action.enabled ? [...remaining, action.path].slice(0, 100) : remaining };
    });
    const body = new URLSearchParams({ action: "navigation-preference", preference: action.preference });
    if ("path" in action) body.set("path", action.path);
    if ("enabled" in action) body.set("enabled", action.enabled ? "1" : "0");
    queue.current = queue.current.then(async () => {
      const response = await fetch("/api/identity", { method: "POST", body });
      setFailed(!response.ok);
    }).catch(() => setFailed(true));
  }, []);

  if (!profile || !preferences) return children;
  return <NavigationContext.Provider value={{ profile, preferences, update, failed }}>{children}</NavigationContext.Provider>;
}

export function useNavigationProfile() {
  return useContext(NavigationContext);
}

export function AccountMenu() {
  const navigation = useNavigationProfile();
  if (!navigation) return null;
  const { username, roles, stores, allStores } = navigation.profile;

  return (
    <details className="shrink-0 text-sm">
      <summary className="cursor-pointer rounded-md border border-slate-300 px-3 py-2 font-medium text-slate-900">{username}</summary>
      <div className="absolute right-4 z-20 mt-2 grid w-56 gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
        <p className="text-slate-700">{roles.join(", ") || "No roles assigned"}</p>
        <p className="text-slate-700">{allStores ? "All active stores" : stores.join(", ") || "No stores assigned"}</p>
        <Link href="/account" className="font-semibold text-blue-800">My account</Link>
        <Link href="/account#change-password" className="font-semibold text-blue-800">Change password</Link>
        <form action="/api/identity" method="post">
          <button name="action" value="sign-out" className="font-semibold text-blue-800">Sign out</button>
        </form>
      </div>
    </details>
  );
}
