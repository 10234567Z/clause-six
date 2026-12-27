import { expect, test, type Page } from "@playwright/test";

async function twoPages(page: Page) {
  // Only the test browser generates this document. No external files are required.
  await page.setContent(`<p style="break-after:page">Test · ₹ million · 3.98</p>
    <p>Test · ₹ · 400000</p><p>Test · year · 2022</p>`);
  const buffer = await page.pdf({ format: "A4" });
  await page.goto("review/");
  await page.locator('input[accept*="pdf"]').setInputFiles({
    name: "unit-test.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  const editor = page.getByRole("group", { name: "Page 1 crop editor" });
  await editor.press("Enter");
  return editor;
}

test("new PDF pages reset the field and same-page selections require an identity check", async ({
  page,
}) => {
  await twoPages(page);
  await page.locator("#notice").selectOption("january");
  const task = page.getByLabel("Field to read");
  await task.selectOption("millions");
  await page.getByRole("button", { name: "Next page" }).click();
  const editor = page.getByRole("group", { name: "Page 2 crop editor" });
  await editor.press("Enter");
  await expect(task).toHaveValue("gross");
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await entry.fill("400000");
  await page.getByRole("button", { name: "Link ₹4,00,000" }).click();
  await editor.press("ArrowDown");
  await task.selectOption("year");
  await entry.fill("2022");
  await page.getByRole("button", { name: "Link 2022" }).click();
  const result = page.locator("#result");
  await expect(result).toHaveAttribute("data-status", "abstain");
  await expect(result).toContainText("different selections on this page");
  await page.getByRole("checkbox", { name: /sources describe the same work/ }).check();
  await expect(result).toContainText("Below the required value");
});

test("Escape while panning protects the current unlinked transcription", async ({ page }) => {
  const editor = await twoPages(page);
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await entry.fill("500000");
  await page.getByRole("button", { name: "Pan page" }).click();
  await editor.hover({ position: { x: 18, y: 18 } });
  await page.mouse.down();
  const confirmation = page.waitForEvent("dialog").then(async (dialog) => {
    expect(dialog.message()).toContain("unlinked transcription");
    await dialog.dismiss();
  });
  await Promise.all([confirmation, page.keyboard.press("Escape")]);
  await page.mouse.up();
  await expect(entry).toHaveValue("500000");
});

test("a link confirmation follows the work key and disappears on direct edits", async ({ page }) => {
  await twoPages(page);
  const add = page.getByRole("button", { name: "Add another work" });
  await add.click();
  await add.click();
  await page.getByLabel("Apply to").selectOption("2");
  await page.getByRole("textbox", { name: /Transcribe this selection/ }).fill("400000");
  await page.getByRole("button", { name: "Link ₹4,00,000" }).click();
  const confirmation = page.getByRole("status").filter({ hasText: "applied · Work" });
  await expect(confirmation).toContainText("applied · Work 2 · source 1");
  await page.getByRole("button", { name: "Remove work 1" }).click();
  await expect(confirmation).toContainText("applied · Work 1 · source 1");
  await expect(page.locator("#work-1-gross")).toHaveValue("400000");
  await page.locator("#work-1-gross").fill("500000");
  await expect(confirmation).toHaveCount(0);
  await page.getByLabel("Field to read").selectOption("one");
  await page.getByRole("textbox", { name: /Transcribe this selection/ }).fill("400000");
  await page.getByRole("button", { name: "Link ₹4,00,000" }).click();
  const term = page.getByRole("status").filter({ hasText: "applied · Tender" });
  await expect(term).toBeVisible();
  await page.locator("#rule-one").fill("500000");
  await expect(term).toHaveCount(0);
});
