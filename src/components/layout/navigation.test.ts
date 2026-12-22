import { describe, expect, it } from "vitest";
import { getNavigationMatch, navGroups } from "./navigation";

describe("retail navigation", () => {
  it("keeps the longest matching route for nested pages", () => {
    expect(getNavigationMatch("/orders/123")?.item.href).toBe("/orders");
    expect(getNavigationMatch("/orders-archive")).toBeUndefined();
    expect(getNavigationMatch("/")?.group.title).toBe("Dashboard & Sales");
  });

  it("groups bookkeeping routes and highlights the most specific entry", () => {
    expect(navGroups[1].title).toBe("Bookkeeping");
    expect(navGroups[1].items.map(item => item.href)).toEqual(["/bookkeeping", "/invoices", "/bookkeeping/payment-book", "/bookkeeping/closeout", "/bookkeeping/claims", "/bookkeeping/catalogue"]);
    expect(getNavigationMatch("/bookkeeping/payment-book")?.item.href).toBe("/bookkeeping/payment-book");
    expect(getNavigationMatch("/invoices/123/settlement")?.item.href).toBe("/invoices");
  });

  it("prioritizes office workflows while keeping operations with scheduling", () => {
    expect(navGroups.slice(0, 5).map(group => group.title)).toEqual([
      "Dashboard & Sales", "Bookkeeping", "Deliveries", "Orders & Stock", "Promotions",
    ]);
    expect(getNavigationMatch("/operations")?.group.title).toBe("Reports & Automation");
    expect(navGroups.find(group => group.title === "Reports & Automation")?.items.map(item => item.href))
      .toEqual(["/operations", "/automation", "/scheduled-activity", "/downloads", "/reports/downloader", "/reports/item-sales-enquiry", "/wastage", "/daily-wastage", "/weekly-wastage"]);
    expect(navGroups.find(group => group.title === "Promotions")?.items).toHaveLength(8);
  });

  it("publishes each route only once in the main menu", () => {
    const routes = navGroups.flatMap(group => group.items.map(item => item.href));
    expect(new Set(routes).size).toBe(routes.length);
    expect(routes).toHaveLength(50);
    expect(navGroups).toHaveLength(8);
  });
});
