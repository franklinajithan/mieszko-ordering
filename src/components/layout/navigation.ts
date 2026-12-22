import {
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

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
};

export type NavGroup = {
  title: string;
  items: NavItem[];
};

const item = (href: string, label: string, icon: LucideIcon): NavItem => ({ href, label, icon });
export const navGroups: NavGroup[] = [
  {
    title: "Dashboard & Sales",
    items: [
      item("/", "Management Dashboard", Home),
      item("/daily-sales", "Daily Sales", TrendingUp),
      item("/sales-report", "Daily Sales Report Archive", FileSpreadsheet),
      item("/promo-sales", "Promotion Sales", BadgePercent),
      item("/rtc", "RTC Sales", ArrowLeftRight),
    ],
  },
  {
    title: "Bookkeeping",
    items: [
      item("/bookkeeping", "Bookkeeping inbox", BookOpen),
      item("/invoices", "Supplier invoices", FileSpreadsheet),
      item("/bookkeeping/payment-book", "Payment Book import", FileSpreadsheet),
      item("/bookkeeping/closeout", "Invoice closeout", FileSpreadsheet),
      item("/bookkeeping/claims", "Supplier claim follow-ups", AlertTriangle),
      item("/bookkeeping/catalogue", "Catalogue & HO work queue", Package),
    ],
  },
  {
    title: "Deliveries",
    items: [
      item("/deliveries", "Delivery imports", Truck),
      item("/purchase-history", "Purchase history", FileSpreadsheet),
      item("/delivery-quality", "Delivery data quality", AlertTriangle),
    ],
  },
  {
    title: "Orders & Stock",
    items: [
      item("/order-sheet", "Order Sheet", FileSpreadsheet),
      item("/orders", "Order History", FileSpreadsheet),
      item("/adm-order", "ADM Ordering", FileSpreadsheet),
      item("/adm-order/history", "ADM Order History", FileSpreadsheet),
      item("/book-stock", "Book Stock", BookOpen),
    ],
  },
  {
    title: "Promotions",
    items: [
      item("/promotion-dashboard", "Promotion Dashboard", LayoutDashboard),
      item("/promotion-posters", "Promotion Posters", BadgePercent),
      item("/promotion-bulk-data", "Promotion Bulk Data", FileSpreadsheet),
      item("/active-promotions", "Active Promotions", BadgePercent),
      item("/promotion-register", "Promotion Register", BookOpen),
      item("/promotion-verification", "Promotion Verification", BookOpen),
      item("/extraction-history", "Extraction History", FileSpreadsheet),
      item("/promotion-calendar", "Promotion Calendar", CalendarDays),
    ],
  },
  {
    title: "Products & Suppliers",
    items: [
      item("/products", "Products", Package),
      item("/brands", "Brands", Tags),
      item("/product-image-library", "Product Image Library", Package),
      item("/departments", "Departments", Layers),
      item("/supplier-prices", "Supplier Prices", Truck),
      item("/supplier-codes", "Supplier Codes", Tags),
      item("/data-quality", "Data Quality Dashboard", Layers),
      item("/unmatched-products", "Unmatched Products", AlertTriangle),
    ],
  },
  {
    title: "Reports & Automation",
    items: [
      item("/operations", "Office Operations", LayoutDashboard),
      item("/automation", "CRM Downloads", FileSpreadsheet),
      item("/scheduled-activity", "Till Receive Activity", CalendarDays),
      item("/downloads", "Download Queue", FileSpreadsheet),
      item("/reports/downloader", "Office Report Downloader", FileSpreadsheet),
      item("/reports/item-sales-enquiry", "Item Sales Enquiry Report 6", FileSpreadsheet),
      item("/wastage", "Daily Wastage", Trash2),
      item("/daily-wastage", "Daily Wastage Files", FileSpreadsheet),
      item("/weekly-wastage", "Weekly Wastage", Trash2),
    ],
  },
  {
    title: "Administration",
    items: [
      item("/stores", "Stores & Suppliers", Store),
      item("/setup", "Setup", Layers),
      item("/account/users", "User management", Store),
      item("/account/roles", "Roles and permissions", Layers),
      item("/account/audit", "Audit logs", BookOpen),
      item("/account/security", "Security settings", Layers),
    ],
  },
];

export function getNavigationMatch(pathname: string, groups: readonly NavGroup[] = navGroups) {
  return groups.flatMap(group => group.items.map(item => ({ group, item })))
    .filter(({ item }) => pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/")))
    .sort((left, right) => right.item.href.length - left.item.href.length)[0];
}
