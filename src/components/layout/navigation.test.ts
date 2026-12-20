import { describe, expect, it } from "vitest";
import { getNavigationMatch, navGroups } from "./navigation";

describe("retail navigation", () => {
  it("keeps the longest matching route for nested pages", () => {
    expect(getNavigationMatch("/orders/123")?.item.href).toBe("/orders");
    expect(getNavigationMatch("/orders-archive")).toBeUndefined();
    expect(getNavigationMatch("/")?.group.title).toBe("Dashboard");
  });

  it("groups bookkeeping routes and highlights the most specific entry", () => {
    expect(navGroups[1].title).toBe("Bookkeeping");
    expect(navGroups[1].items.map(item => item.href)).toEqual(["/bookkeeping", "/invoices", "/bookkeeping/payment-book"]);
    expect(getNavigationMatch("/bookkeeping/payment-book")?.item.href).toBe("/bookkeeping/payment-book");
    expect(getNavigationMatch("/invoices/123/settlement")?.item.href).toBe("/invoices");
  });

  it("prioritizes office workflows while keeping operations with scheduling", () => {
    expect(navGroups.slice(0, 5).map(group => group.title)).toEqual([
      "Dashboard", "Bookkeeping", "Delivery Management", "Order Management", "Promotion Management",
    ]);
    expect(getNavigationMatch("/operations")?.group.title).toBe("Automation & Operations");
    expect(navGroups.find(group => group.title === "Automation & Operations")?.items.map(item => item.href))
      .toEqual(["/operations", "/automation", "/scheduled-activity"]);
    expect(navGroups.find(group => group.title === "Promotion Management")?.items).toHaveLength(8);
  });

  it("publishes each route only once in the main menu", () => {
    const routes = navGroups.flatMap(group => group.items.map(item => item.href));
    expect(new Set(routes).size).toBe(routes.length);
  });
});
