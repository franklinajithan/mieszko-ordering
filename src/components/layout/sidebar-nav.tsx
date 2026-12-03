"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  ArrowLeftRight,
  BookOpen,
  CalendarDays,
  FileSpreadsheet,
  Home,
  Layers,
  LayoutDashboard,
  Package,
  AlertTriangle,
  Store,
  Tags,
  Trash2,
  TrendingUp,
  Truck,
  BadgePercent,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/utils/cn";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  match?: (path: string) => boolean;
};

export type NavGroup = {
  title: string;
  items: NavItem[];
};

const item = (href: string, label: string, icon: LucideIcon): NavItem => ({ href, label, icon });
export const navGroups: NavGroup[] = [
 { title: "Dashboard", items: [item("/", "Home", Home), item("/operations", "Office Operations", LayoutDashboard)] },
 { title: "Order Management", items: [item("/order-sheet", "Order Sheet", FileSpreadsheet), item("/orders", "Order History", FileSpreadsheet)] },
 { title: "Promotion Management", items: [
 item("/promotion-dashboard", "Promotion Dashboard", LayoutDashboard), item("/promotion-posters", "Promotion Posters", BadgePercent), item("/promotion-register", "Promotion Register", BookOpen),
 ...(process.env.NEXT_PUBLIC_MIESZKO_STAGED_EXTRACTION === "1" ? [item("/active-promotions", "Active Promotions", BadgePercent), item("/promotion-verification", "Promotion Verification", BookOpen), item("/extraction-history", "Extraction History", FileSpreadsheet)] : []),
 item("/promotion-calendar", "Promotion Calendar", CalendarDays)] },
 { title: "Sales Management", items: [item("/daily-sales", "Daily Sales", TrendingUp), item("/promo-sales", "Promotion Sales", BadgePercent), item("/rtc", "RTC Sales", ArrowLeftRight)] },
 { title: "Wastage Management", items: [item("/wastage", "Wastage", Trash2), item("/daily-wastage", "Daily Wastage Files", FileSpreadsheet), item("/weekly-wastage", "Weekly Wastage", Trash2)] },
 { title: "Stock Management", items: [item("/book-stock", "Book Stock", BookOpen)] },
 { title: "Supplier Management", items: [item("/supplier-prices", "Supplier Prices", Truck), item("/supplier-codes", "Supplier Codes", Tags)] },
 { title: "Product Management", items: [item("/products", "Products", Package), item("/brands", "Brands", Tags), item("/product-image-library", "Product Image Library", Package), item("/departments", "Departments", Layers)] },
 { title: "Report Management", items: [item("/reports/item-sales-enquiry", "Item Sales Enquiry (Report 6)", FileSpreadsheet), item("/downloads", "Download Queue", FileSpreadsheet)] },
 { title: "Data Quality Centre", items: [item("/data-quality", "Data Quality", Layers), item("/unmatched-products", "Unmatched Products", AlertTriangle)] },
 { title: "Scheduling & Automation", items: [item("/automation", "CRM Downloads", FileSpreadsheet)] },
 { title: "Administration", items: [item("/stores", "Stores & Suppliers", Store), item("/setup", "Setup", Layers)] },
];

function isActive(pathname: string, item: NavItem) {
  if (item.match) return item.match(pathname);
  return pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/"));
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  const activeGroup = navGroups.find(g => g.items.some(i => isActive(pathname, i)))?.title ?? "";
  const [opened, setOpened] = useState(activeGroup);
  const [query, setQuery] = useState("");
  useEffect(() => { setOpened(activeGroup); }, [activeGroup, pathname]);
  const search = query.trim().toLowerCase();
  return (
    <nav aria-label="Main navigation" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-3">
      <input aria-label="Search navigation" placeholder="Search menu..." value={query} onChange={e => setQuery(e.target.value)} className="mb-2 w-full rounded-lg border border-sidebar-border bg-sidebar px-3 py-2 text-sm text-white placeholder:text-sidebar-muted" />
      {navGroups.map(group => {
        const items = group.items.filter(i => !search || group.title.toLowerCase().includes(search) || i.label.toLowerCase().includes(search));
        if (!items.length) return null;
        const expanded = Boolean(search) || opened === group.title;
        const Icon = group.items[0].icon;
        return <div key={group.title}>
          <button type="button" aria-expanded={expanded} onClick={() => { setQuery(""); setOpened(expanded ? "" : group.title); }} className={cn("flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-sidebar-hover", activeGroup === group.title ? "text-white bg-sidebar-hover" : "text-sidebar-foreground/80")}>
            <Icon className="h-4 w-4 shrink-0" /><span className="flex-1">{group.title}</span>{expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
          {expanded && <ul className="ml-5 border-l border-sidebar-border pl-2 py-1">{items.map(i => <li key={i.href}><Link href={i.href} aria-current={isActive(pathname,i) ? "page" : undefined} onClick={() => { setQuery(""); onNavigate?.(); }} className={cn("block rounded-md px-3 py-2 text-sm", isActive(pathname,i) ? "bg-sidebar-accent text-white" : "text-sidebar-foreground/80 hover:bg-sidebar-hover hover:text-white")}>{i.label}</Link></li>)}</ul>}
        </div>;
      })}
      {search && !navGroups.some(g => g.title.toLowerCase().includes(search) || g.items.some(i => i.label.toLowerCase().includes(search))) && <p className="px-3 text-sm text-sidebar-muted">No matching pages</p>}
    </nav>
  );
}

export function SidebarBrand() {
  return (
    <Link href="/" className="flex items-center gap-3 px-3 py-1">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sidebar-accent shadow-lg shadow-emerald-900/30">
        <LayoutDashboard className="h-5 w-5 text-white" />
      </div>
      <div>
        <p className="text-sm font-semibold text-white">Mieszko</p>
        <p className="text-xs text-sidebar-muted">Retail Management System</p>
      </div>
    </Link>
  );
}
