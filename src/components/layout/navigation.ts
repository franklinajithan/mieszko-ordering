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
    title: "Dashboard",
    items: [
      item("/", "Management Dashboard", Home),
      item("/operations", "Office Operations", LayoutDashboard),
    ],
  },
  {
    title: "Bookkeeping",
    items: [
      item("/bookkeeping", "Bookkeeping inbox", BookOpen),
      item("/invoices", "Supplier invoices", FileSpreadsheet),
      item("/bookkeeping/payment-book", "Payment Book import", FileSpreadsheet),
    ],
  },
  {
    title: "Order Management",
    items: [
      item("/order-sheet", "Order Sheet", FileSpreadsheet),
      item("/orders", "Order History", FileSpreadsheet),
      item("/adm-order", "ADM Ordering", FileSpreadsheet),
      item("/adm-order/history", "ADM Order History", FileSpreadsheet),
    ],
  },
  {
    title: "Promotion Management",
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
    title: "Delivery Management",
    items: [
      item("/deliveries", "Delivery imports", Truck),
      item("/purchase-history", "Purchase history", FileSpreadsheet),
      item("/delivery-quality", "Delivery data quality", AlertTriangle),
    ],
  },
  {
    title: "Sales Management",
    items: [
      item("/daily-sales", "Daily Sales", TrendingUp),
      item("/sales-report", "Daily Sales Report Archive", FileSpreadsheet),
      item("/promo-sales", "Promotion Sales", BadgePercent),
      item("/rtc", "RTC Sales", ArrowLeftRight),
    ],
  },
  {
    title: "Wastage Management",
    items: [
      item("/wastage", "Daily Wastage", Trash2),
      item("/daily-wastage", "Daily Wastage Files", FileSpreadsheet),
      item("/weekly-wastage", "Weekly Wastage", Trash2),
    ],
  },
  {
    title: "Stock Management",
    items: [
      item("/book-stock", "Book Stock", BookOpen),
    ],
  },
  {
    title: "Supplier Management",
    items: [
      item("/supplier-prices", "Supplier Prices", Truck),
      item("/supplier-codes", "Supplier Codes", Tags),
    ],
  },
  {
    title: "Product Management",
    items: [
      item("/products", "Products", Package),
      item("/brands", "Brands", Tags),
      item("/product-image-library", "Product Image Library", Package),
      item("/departments", "Departments", Layers),
    ],
  },
  {
    title: "Report Management",
    items: [
      item("/reports/item-sales-enquiry", "Item Sales Enquiry Report 6", FileSpreadsheet),
      item("/reports/downloader", "Office Report Downloader", FileSpreadsheet),
      item("/downloads", "Download Queue", FileSpreadsheet),
    ],
  },
  {
    title: "Data Quality Centre",
    items: [
      item("/data-quality", "Data Quality Dashboard", Layers),
      item("/unmatched-products", "Unmatched Products", AlertTriangle),
    ],
  },
  {
    title: "Scheduling and Automation",
    items: [
      item("/automation", "CRM Downloads", FileSpreadsheet),
      item("/scheduled-activity", "Till Receive Activity", CalendarDays),
    ],
  },
  {
    title: "System Administration",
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
