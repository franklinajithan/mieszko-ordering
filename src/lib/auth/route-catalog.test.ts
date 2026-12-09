import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { apiRule, isReviewedApiPath, pageModule } from "./route-catalog";

const root = join(process.cwd(), "src", "app");
const source = readdirSync(root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile());

function pathname(parent: string) {
  return ("/" + relative(root, parent)).replace(/\\/g, "/").replace(/\[[a-zA-Z]+\]/g, "123");
}

describe("MRMS route access inventory", () => {
  it("classifies existing business pages and wraps API handlers", () => {
    for (const entry of source) {
      const path = pathname(entry.parentPath);
      if (entry.name === "page.tsx" && !["/login", "/login/recovery", "/setup", "/account"].includes(path)) {
        expect(pageModule(path), path).toBeTruthy();
      }
      if (entry.name === "route.ts" && path !== "/api/identity") {
        expect(isReviewedApiPath(path), path).toBe(true);
        expect(readFileSync(join(entry.parentPath, entry.name), "utf8"), path).toMatch(/\b(guardApi|route)\(/);
      }
    }
  });

  it("classifies worker commands and requires export permission on download routes", () => {
    const search = new URLSearchParams();
    for (const path of [
      "/api/automation/imports", "/api/download-queue", "/api/data-operations/book-stock",
    ]) expect(apiRule(path, "POST", search)?.action, path).toBe("import-worker");
    for (const path of [
      "/api/daily-wastage/2026-12-03/run", "/api/weekly-wastage/2026-11-30/redownload",
      "/api/reports/item-sales-enquiry", "/api/reports/downloader",
    ]) expect(apiRule(path, "POST", search)?.action, path).toBe("report-worker");
    expect(apiRule("/api/active-promotions/retry", "POST", search)).toBeNull();
    expect(apiRule("/api/unknown", "POST", search)).toBeNull();
    expect(apiRule("/api/reports/item-sales-enquiry/files/Hayes/2026-12-03", "HEAD", search)).toEqual({
      module: "item_sales_enquiry", action: "export",
    });
    expect(apiRule("/api/promotion-extraction", "GET", new URLSearchParams("view=verification&format=xlsx"))).toEqual({
      module: "promotion_verification", action: "export",
    });
  });
});
