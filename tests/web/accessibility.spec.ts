import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function checkPage(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      issues: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
    })),
  ).toEqual([]);
}

for (const route of ["./", "case/", "review/", "report/", "evaluation/"]) {
  test(`WCAG A/AA checks: ${route}`, async ({ page }) => {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (route === "review/") await expect(page.locator("#notice")).toBeEnabled();
    if (route === "report/") await expect(page.locator("#saved-report")).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);
    await checkPage(page);
  });
}

test.describe("narrow touch screen", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test("manual review skips the reader and confirms the deadline in words", async ({ page }) => {
    await page.goto("review/");
    const manual = page.getByRole("link", { name: "Enter values manually" });
    await expect(manual).toBeInViewport();
    await manual.tap();
    const tender = page.getByRole("region", { name: "Tender terms" });
    await expect(tender).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator("#notice")).toBeFocused();
    const deadline = page.getByLabel("Bid deadline", { exact: true });
    await expect(deadline).toBeInViewport();
    await deadline.fill("2025-05-04");
    await expect(deadline).toHaveAccessibleDescription("4 May 2025");
    await expect(tender.locator("time")).toHaveText("4 May 2025");
    await deadline.fill("2025-04-05");
    await expect(tender.locator("time")).toHaveText("5 Apr 2025");
    await deadline.fill("");
    await expect(tender.locator("time")).toHaveCount(0);
    await page.locator("#notice").selectOption("november");
    await expect(deadline).toHaveAccessibleDescription(/19 Nov 2025 .*removes its link/);
    await checkPage(page);
  });

  test("the calendar displays the active convention and amount beside the date", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("case/#calendar");
    const slider = page.getByRole("slider");
    const basis = page.locator("#calendar-basis");
    const edit = page.getByRole("link", { name: "Change assumptions" });
    await expect(basis).toBeInViewport();
    await expect(basis).toHaveText("Prorated · ₹39,80,000 · as printed");
    await edit.tap();
    const settings = page.getByRole("complementary", { name: "Calculation assumptions" });
    await expect(settings).toBeFocused();
    await settings.getByLabel("Count only full years").check();
    const amount = settings.getByLabel("Value before uplift");
    await amount.selectOption("3975000");
    await expect(basis).toHaveText("Full years only · ₹39,75,000 · −₹5,000");
    await page.evaluate(() => document.fonts.ready);
    expect(await basis.locator("span").evaluate((el) => el.getClientRects().length)).toBe(1);
    await amount.selectOption("3985000");
    await expect(slider).toHaveAccessibleDescription("Full years only · ₹39,85,000 · +₹5,000");
    await page.getByRole("button", { name: "Reset", exact: true }).tap();
    await expect(slider).toHaveAccessibleDescription("Prorated · ₹39,80,000 · as printed");
    await checkPage(page);
  });

  test("the open menu closes when focus or a tap moves into the review", async ({ page }) => {
    await page.goto("review/?file=january");
    const menu = page.getByRole("button", { name: "Menu" });
    const nav = page.getByRole("navigation", { name: "Primary" });
    const checker = page.getByRole("link", { name: "Check saved report" });
    await expect(checker).toBeVisible();
    await menu.press("Enter");
    await page.keyboard.press("Tab");
    await expect(nav.getByRole("link", { name: "Case study" })).toBeFocused();
    await nav.getByRole("link", { name: "GitHub" }).focus();
    await page.keyboard.press("Tab");
    await expect(checker).toBeFocused();
    await expect(nav).toBeHidden();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await checker.click({ trial: true });

    await menu.tap();
    await expect(nav).toBeVisible();
    await page.touchscreen.tap(18, 690);
    await expect(nav).toBeHidden();
  });

  test("touch scroll leaves the crop alone until Select, and setup remains accessible", async ({
    page,
    context,
  }) => {
    await page.goto("review/");
    await page.locator('input[accept*="pdf"]').setInputFiles("public/stress/work-02-clean.png");
    const editor = page.getByRole("group", { name: "Page 1 crop editor" });
    await expect(editor.getByRole("img")).toHaveAccessibleName(/Page 1, \d+ by \d+ pixels/);
    const pan = page.getByRole("button", { name: "Pan page" });
    await expect(pan).toHaveAttribute("aria-pressed", "true");
    const touch = await context.newCDPSession(page);
    const swipe = async (select = false) => {
      await editor.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await expect(pan).toHaveAttribute("aria-pressed", String(!select));
      const r = (await editor.boundingBox())!;
      const movement =
        !select &&
        (await page.evaluateHandle(() => {
          const start = window.scrollY;
          return {
            finished: new Promise<number>((resolve) => {
              function finish() {
                if (window.scrollY === start) return;
                document.removeEventListener("scrollend", finish);
                resolve(window.scrollY - start);
              }
              document.addEventListener("scrollend", finish);
            }),
          };
        }));
      const point = (f: number) => [
        { x: r.x + r.width * (select ? 0.2 + f / 2 : 0.5), y: r.y + r.height * (0.8 - f * 0.6) },
      ];
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
      for (let i = 1; i <= 6; i++) {
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(i / 6) });
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      // The first tap during a fling stops momentum instead of activating a button.
      if (movement) expect(await movement.evaluate((m) => m.finished)).toBeGreaterThan(0);
    };
    await swipe();
    await expect(page.getByLabel("Field to read")).toHaveCount(0);
    await page.getByRole("button", { name: "Select area" }).tap();
    await swipe(true);
    await expect(page.getByLabel("Field to read")).toHaveValue("gross");
    await expect(editor).toHaveAccessibleDescription(
      /Selection: \d+ by \d+ pixels\. Left \d+, top \d+/,
    );
    const before = await page.getByText(/^\d+ × \d+ px$/).innerText();
    await checkPage(page);
    await pan.tap();
    await swipe();
    await expect(page.getByText(before, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Set up Patram to read" }).tap();
    await expect(page.getByRole("button", { name: "Select local files" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await checkPage(page);
  });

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
