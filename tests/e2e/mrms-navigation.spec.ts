import { expect, test } from "@playwright/test";

test("searches navigation and remembers the compact desktop setting", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/setup");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav.getByRole("link", { name: "Setup", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Order Sheet", exact: true })).toHaveCount(0);
  await nav.getByRole("button", {name:"Show all menu links"}).click();
  await expect(nav.getByRole("link", {name:"Order Sheet",exact:true})).toBeVisible();
  await nav.getByRole("button", {name:"Show active group only"}).click();
  await expect(nav.getByRole("link", {name:"Order Sheet",exact:true})).toHaveCount(0);
  await nav.getByRole("searchbox", { name: "Search navigation" }).fill("order sheet");
  await expect(nav.getByRole("link", { name: "Order Sheet", exact: true })).toHaveAttribute("href", "/order-sheet");
  await nav.getByRole("button", { name: "Favourite Order Sheet", exact: true }).click();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await nav.getByText("Favourites", { exact: true }).click();
  await expect(nav.getByRole("link", { name: "Order Sheet", exact: true })).toBeVisible();
});

test("opens and dismisses the mobile navigation with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/setup");
  const trigger = page.getByRole("button", { name: "Open menu" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog", { name: "Mieszko navigation" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Setup", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
