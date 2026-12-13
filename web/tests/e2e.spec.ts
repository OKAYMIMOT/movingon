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

  const harborRequests: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/harbor-light")) {
      harborRequests.push(req.url());
    }
  });

  await page.goto("/partners");
  await expect(page.locator("body")).toBeVisible();
  expect(harborRequests).toEqual([]);

  expect(errors).toEqual([]);
});

test("protected API routes reject unauthenticated requests", async ({ request }) => {
  const replyRes = await request.post("/api/marketplace-reply", {
    data: { itemName: "Chair", buyerMessage: "Is this available?" },
  });
  expect(replyRes.status()).toBe(401);

  const harborRes = await request.get("/api/harbor-light");
  expect(harborRes.status()).toBe(401);
});
