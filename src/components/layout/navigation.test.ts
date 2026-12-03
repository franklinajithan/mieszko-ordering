import { describe, expect, it } from "vitest";
import { getNavigationMatch, navGroups } from "./navigation";

describe("retail navigation", () => {
  it("keeps the longest matching route for nested pages", () => {
    expect(getNavigationMatch("/orders/123")?.item.href).toBe("/orders");
    expect(getNavigationMatch("/orders-archive")).toBeUndefined();
    expect(getNavigationMatch("/")?.group.title).toBe("Dashboard");
  });

  it("publishes each route only once in the main menu", () => {
    const routes = navGroups.flatMap(group => group.items.map(item => item.href));
    expect(new Set(routes).size).toBe(routes.length);
  });
});
