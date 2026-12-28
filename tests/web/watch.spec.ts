import { expect, test } from "@playwright/test";

test("home, primary and footer links share the film and two-page brief", async ({ page, baseURL }) => {
  await page.goto("./");
  const main = page.getByRole("main");
  const primary = page.getByRole("navigation", { name: "Primary" });
  const footer = page.getByRole("navigation", { name: "Footer" });
  const film = new URL("demo/", baseURL);
  const brief = new URL("clause-six.pdf", baseURL);
  for (const area of [main, primary, footer]) {
    const watch = area.getByRole("link", { name: "Watch demo" });
    await expect(watch).toBeVisible();
    await expect(watch).toHaveAttribute("href", film.pathname);
    const pdf = area.getByRole("link", { name: /brief \(PDF\)/i });
    await expect(pdf).toHaveAttribute("href", brief.pathname);
    await expect(pdf).toHaveAttribute("download", "clause-six.pdf");
  }
  await expect(main.getByRole("link", { name: "Open review desk" })).toHaveAttribute(
    "href",
    new URL("review/", baseURL).pathname,
  );
  await expect(main.getByRole("link", { name: "See a real case" })).toHaveAttribute(
    "href",
    new URL("case/", baseURL).pathname,
  );
  await main.getByRole("link", { name: "Watch demo" }).click();
  await expect(page).toHaveURL(film.href);
  await expect(primary.getByRole("link", { name: "Watch demo" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("the narrow menu closes after opening the film", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("./");
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.click();
  const primary = page.getByRole("navigation", { name: "Primary" });
  await expect(primary.getByRole("link", { name: "Brief (PDF)" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await primary.getByRole("link", { name: "Watch demo" }).click();
  await expect(page.locator("#film-title")).toBeVisible();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(primary).toBeHidden();
});

test("the mobile menu reaches the film and brief if scripts fail to load", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/*", (route) =>
    route.request().resourceType() === "script" ? route.abort() : route.continue(),
  );
  await page.goto("./");
  await page.getByRole("link", { name: "Menu", exact: true }).click();
  const footer = page.getByRole("navigation", { name: "Footer" });
  await expect(footer).toBeFocused();
  await expect(footer.getByRole("link", { name: "Brief (PDF)" })).toBeInViewport();
  await footer.getByRole("link", { name: "Watch demo" }).click();
  await expect(page.locator("#film-title")).toBeVisible();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 360, height: 740 } });

  test("the narrow primary navigation and footer work as plain links", async ({ page }) => {
    await page.goto("./");
    const primary = page.getByRole("navigation", { name: "Primary" });
    await expect(primary.getByRole("link", { name: "Brief (PDF)" })).toBeVisible();
    await primary.getByRole("link", { name: "Watch demo" }).click();
    await expect(page.locator("#film-title")).toBeVisible();
    const footer = page.getByRole("navigation", { name: "Footer" });
    await footer.getByRole("link", { name: "Evaluation" }).click();
    await expect(page).toHaveURL(/\/evaluation\/$/);
    await footer.getByRole("link", { name: "Watch demo" }).click();
    await expect(page.locator("#film-title")).toBeVisible();
  });
});

test("the brief downloads in place and both film links protect unsaved edits", async ({ page }) => {
  await page.goto("review/?file=november");
  const date = page.locator("#work-1-completion");
  await expect(date).toHaveValue("2022");
  await date.fill("10-12-2022");
  const warnings: string[] = [];
  page.on("dialog", async (dialog) => {
    warnings.push(dialog.type());
    await dialog.dismiss();
  });
  const primary = page.getByRole("navigation", { name: "Primary" });
  const pending = page.waitForEvent("download");
  await primary.getByRole("link", { name: "Brief (PDF)" }).click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe("clause-six.pdf");
  expect(await file.failure()).toBeNull();
  expect(warnings).toEqual([]);
  const footer = page.getByRole("navigation", { name: "Footer" });
  for (const area of [primary, footer]) {
    await area.getByRole("link", { name: "Watch demo" }).click();
    await expect(date).toHaveValue("10-12-2022");
  }
  expect(warnings).toEqual(["beforeunload", "beforeunload"]);
});
