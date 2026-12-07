import { expect, test } from "@playwright/test";

test("home, portal, admin, and partners routes render without runtime errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/");
  await expect(page.locator("body")).toBeVisible();

  await page.goto("/portal");
  await expect(page.locator("body")).toBeVisible();

  await page.goto("/admin");
  await expect(page.locator("body")).toBeVisible();

  await page.goto("/partners");
  await expect(page.locator("body")).toBeVisible();

  expect(errors).toEqual([]);
});
