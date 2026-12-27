import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const route of ["./", "case/", "review/", "evaluation/"]) {
  test(`WCAG A/AA checks: ${route}`, async ({ page }) => {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      violations.map(({ id, nodes }) => ({
        id,
        issues: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      })),
    ).toEqual([]);
  });
}

test.describe("narrow touch screen", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test("menu, case, and populated desk fit the viewport", async ({ page }) => {
    const fits = async () => {
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    };
    await page.goto("./");
    await fits();
    const menu = page.getByRole("button", { name: "Menu" });
    const nav = page.getByRole("navigation", { name: "Primary" });
    await menu.tap();
    await expect(nav).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await expect(nav).toBeHidden();
    await menu.tap();
    await nav.getByRole("link", { name: "Case study" }).tap();
    await expect(page.getByRole("slider")).toBeVisible();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "Next day" }).tap();
    await expect(page.getByRole("slider")).toHaveAttribute("aria-valuetext", "10 Dec 2022");
    await fits();
    await page.locator("#january").getByRole("link", { name: "Open in desk" }).tap();
    await expect(page.getByRole("status").filter({ hasText: "Meets the value test" })).toContainText(
      "730",
    );
    await page.getByText(/Show calculations/).tap();
    await expect(page.getByText("₹48,15,800 adjusted").first()).toBeVisible();
    await fits();
  });
});
