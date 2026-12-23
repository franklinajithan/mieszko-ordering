"use client";

import Link from "next/link";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronRight, LayoutDashboard, Star } from "lucide-react";
import { cn } from "@/utils/cn";
import { useNavigationProfile } from "./navigation-profile";
import { getNavigationMatch, navGroups, type NavItem } from "./navigation";

const preferenceKey = "mieszko.navigation.v1";

type Preferences = { compact: boolean; favourites: string[]; recent: string[] };
const defaults: Preferences = { compact: false, favourites: [], recent: [] };
const emptySnapshot = "{}";
function readSnapshot() {
  try { return localStorage.getItem(preferenceKey) ?? emptySnapshot; }
  catch { return emptySnapshot; }
}
function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(preferenceKey, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(preferenceKey, listener);
  };
}
function readPreferences(snapshot: string): Preferences {
  try {
    const value = JSON.parse(snapshot);
    const paths = (items: unknown) => Array.isArray(items)
      ? items.filter((item): item is string => typeof item === "string")
      : [];
    return { compact: value.compact === true, favourites: paths(value.favourites), recent: paths(value.recent) };
  } catch { return defaults; }
}
function updatePreferences(update: (value: Preferences) => Preferences) {
  const previous = readSnapshot();
  const next = JSON.stringify(update(readPreferences(previous)));
  if (previous === next) return;
  try { localStorage.setItem(preferenceKey, next); }
  catch { return; }
  window.dispatchEvent(new Event(preferenceKey));
}
export function useNavigationPreferences() {
  const navigation = useNavigationProfile();
  const legacy = readPreferences(useSyncExternalStore(subscribe, readSnapshot, () => emptySnapshot));
  return navigation?.preferences ?? legacy;
}
export function toggleCompactNavigation() {
  updatePreferences(value => ({ ...value, compact: !value.compact }));
}

export function NavigationBreadcrumbs() {
  const pathname = usePathname();
  const match = getNavigationMatch(pathname);
  if (!match || pathname === "/") return null;
  const { group, item } = match;
  return (
    <nav aria-label="Breadcrumb" className="mb-2 text-xs text-zinc-600">
      <ol className="flex flex-wrap items-center gap-2">
        <li>{group.title}</li>
        <li aria-hidden="true">/</li>
        <li>{pathname === item.href
          ? <span aria-current="page">{item.label}</span>
          : <Link href={item.href} className="underline">{item.label}</Link>}</li>
      </ol>
    </nav>
  );
}

export function SidebarNav({ onNavigate, compact = false }: { onNavigate?: () => void; compact?: boolean }) {
  const pathname = usePathname();
  const match = getNavigationMatch(pathname);
  const activeHref = match?.item.href;
  const activeGroup = match?.group.title;
  const preferences = useNavigationPreferences();
  const navigation = useNavigationProfile();
  const update = navigation?.update;
  const allowedLinks = navigation?.profile.links;
  const id = useId();
  const [selection, setSelection] = useState<{ pathname: string; group: string | null }>();
  const [query, setQuery] = useState("");
  const [expandAll, setExpandAll] = useState(false);

  useEffect(() => {
    if (activeHref && (!allowedLinks || allowedLinks.includes(activeHref))) {
      if (update) {
        update({ preference: "recent", path: activeHref });
        return;
      }
      updatePreferences(value => ({
        ...value, recent: [activeHref, ...value.recent.filter(href => href !== activeHref)].slice(0, 5),
      }));
    }
  }, [activeHref, update, allowedLinks]);

  const search = compact ? "" : query.trim().toLowerCase();
  const opened = selection?.pathname === pathname ? selection.group : activeGroup;
  const groups = navGroups.map(group => ({ ...group, items: group.items.filter(item =>
    navigation ? navigation.profile.links.includes(item.href) : !/^\/(account|deliveries|invoices|delivery-quality|purchase-history|bookkeeping)(\/|$)/.test(item.href),
  ) }));
  const visibleGroups = groups.map(group => ({
    ...group,
    items: group.items.filter(item => !search || group.title.toLowerCase().includes(search) || item.label.toLowerCase().includes(search)),
  })).filter(group => group.items.length > 0);
  const allItems = new Map(groups.flatMap(group => group.items.map(item => [item.href, item] as const)));
  const shortcuts = [
    { label: "Favourites", paths: preferences.favourites },
    { label: "Recently visited", paths: preferences.recent },
  ];

  function navigate() {
    setQuery("");
    onNavigate?.();
  }

  function renderItem(item: NavItem) {
    const favourite = preferences.favourites.includes(item.href);
    const selected = activeHref === item.href;
    const Icon = item.icon;
    return (
      <li key={item.href} className="flex items-center gap-1">
        <Link href={item.href} aria-current={selected ? "page" : undefined} onClick={navigate}
          aria-label={compact ? item.label : undefined} title={compact ? item.label : undefined}
          className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-sm", compact && "justify-center",
            selected ? "bg-sidebar-accent text-white" : "text-sidebar-foreground/80 hover:bg-sidebar-hover hover:text-white")}>
          <Icon aria-hidden="true" className="size-4 shrink-0 opacity-90" />{!compact&&<span className="leading-snug">{item.label}</span>}
        </Link>
        {!compact && (
          <button type="button" aria-label={`Favourite ${item.label}`} aria-pressed={favourite}
            className="rounded-md p-2 text-sidebar-foreground/80 hover:bg-sidebar-hover hover:text-white"
            onClick={() => {
              if (update) update({ preference: "favourite", path: item.href, enabled: !favourite });
              else updatePreferences(value => ({
                ...value,
                favourites: favourite ? value.favourites.filter(path => path !== item.href) : [...value.favourites, item.href],
              }));
            }}>
            <Star aria-hidden="true" className={cn("size-3.5", favourite && "fill-current text-amber-300")} />
          </button>
        )}
      </li>
    );
  }

  return (
    <nav aria-label="Main navigation" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {!compact && (
        <div className="shrink-0 border-b border-sidebar-border px-3 py-3">
        <input type="search" aria-label="Search navigation" placeholder="Search menu…" value={query}
          onChange={event => setQuery(event.target.value)}
          className="w-full rounded-lg border border-sidebar-border bg-sidebar px-3 py-2 text-sm text-white placeholder:text-sidebar-muted" />
        <button type="button" onClick={()=>{setQuery("");setExpandAll(value=>!value);setSelection(undefined);}} className="mt-2 text-xs font-medium text-sidebar-foreground/80 underline underline-offset-2 hover:text-white">{expandAll?"Show active group only":"Show all menu links"}</button>
        </div>
      )}
      <div role="region" aria-label="Scrollable navigation links" tabIndex={0} className="sidebar-menu-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-2 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-400">
      {!compact && !search && shortcuts.map(({ label, paths }) => {
        const items = paths.flatMap(path => allItems.get(path) ?? []);
        if (!items.length) return null;
        return (
          <details key={label} className="px-2 text-sidebar-foreground/80">
            <summary className="cursor-pointer rounded-md py-2 text-sm">{label}</summary>
            <ul>{items.map(item => (
              <li key={item.href}>
                <Link href={item.href} onClick={navigate} className="block rounded-md px-2 py-2 text-sm hover:bg-sidebar-hover">
                  {item.label}
                </Link>
              </li>
            ))}</ul>
          </details>
        );
      })}
      {visibleGroups.map((group, index) => {
        const expanded = Boolean(search) || (!compact && expandAll) || opened === group.title;
        const Icon = group.items[0].icon;
        const panel = `${id}-${index}`;
        return (
          <div key={group.title}>
            <button type="button" aria-label={compact ? group.title : undefined} title={compact ? group.title : undefined}
              aria-expanded={expanded} aria-controls={panel}
              onClick={() => { setQuery(""); setExpandAll(false); setSelection({ pathname, group: expanded ? null : group.title }); }}
              className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left text-sm font-semibold hover:bg-sidebar-hover",
                compact && "justify-center",
                activeGroup === group.title ? "bg-sidebar-hover text-white" : "text-sidebar-foreground/80")}>
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {!compact && <span className="flex-1">{group.title}</span>}
              {!compact && (expanded ? <ChevronDown aria-hidden="true" className="size-4" /> : <ChevronRight aria-hidden="true" className="size-4" />)}
            </button>
            <ul id={panel} hidden={!expanded} className={cn("border-l border-sidebar-border py-1", !compact && "ml-4 pl-1")}>
              {expanded && group.items.map(renderItem)}
            </ul>
          </div>
        );
      })}
      {navigation?.failed && <p role="status" className="px-3 text-sm text-sidebar-muted">Could not save your navigation preferences.</p>}
      {search && !visibleGroups.length && <p role="status" className="px-3 text-sm text-sidebar-muted">No matching pages</p>}
      </div>
    </nav>
  );
}

export function SidebarBrand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" aria-label="Mieszko Retail Management System" className={cn("flex items-center gap-3 py-1", !compact && "px-3")}>
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sidebar-accent shadow-lg shadow-emerald-900/30">
        <LayoutDashboard className="h-5 w-5 text-white" />
      </div>
      {!compact && <div>
        <p className="text-sm font-semibold text-white">Mieszko</p>
        <p className="text-xs text-sidebar-muted">Retail Management System</p>
      </div>}
    </Link>
  );
}
