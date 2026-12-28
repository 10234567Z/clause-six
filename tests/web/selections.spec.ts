import { expect, test, type Page } from "@playwright/test";

async function twoPages(page: Page) {
  // Only the test browser generates this document. No external files are required.
  await page.setContent(`<p style="break-after:page">Test · ₹ million · 3.98 · Bid deadline: 31-01-2026</p>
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

test("taps, cancelled drags and a lost pointer keep the original pixels and entry", async ({
  page,
}) => {
  const editor = await twoPages(page);
  await page.getByLabel("Field to read").selectOption("millions");
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await entry.fill("3.98");
  const selection = editor.locator('[data-mode="move"]');
  const description = await editor.getAttribute("aria-describedby");
  const position = page.locator(`[id="${description!.split(" ")[1]}"]`);
  const original = await position.textContent();
  expect(original).toMatch(/Left \d+, top \d+/);
  const dialogs: string[] = [];
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.dismiss();
  });
  await selection.click();
  await editor.click({ position: { x: 5, y: 5 } });
  await expect(page.getByText(/Drag a larger rectangle/)).toBeVisible();
  for (const via of ["escape", "release"]) {
    await selection.hover();
    const r = (await selection.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(r.x + 16, r.y + 16);
    await expect(page.locator("div[inert] input").first()).toHaveValue("3.98");
    if (via === "escape") await page.keyboard.press("Escape");
    else {
      await editor.evaluate((el) => el.releasePointerCapture(1));
      await page.mouse.move(r.x + 20, r.y + 18);
    }
    await page.mouse.up();
    await expect(position).toHaveText(original!);
    await expect(entry).toHaveValue("3.98");
    await expect(page.getByLabel("Field to read")).toHaveValue("millions");
  }
  expect(dialogs).toEqual([]);
  await page.getByRole("button", { name: "Link ₹39,80,000" }).click();
  const linked = page.getByRole("status").filter({ hasText: "applied · Work 1 · source 1" });
  await selection.click();
  await expect(linked).toBeVisible();
  await editor.press("ArrowRight");
  await expect(linked).toHaveCount(0);
  await expect(position).not.toHaveText(original!);
});

test("linking terms across pages in a bundle requires checking the notice and revision", async ({
  page,
}) => {
  await twoPages(page);
  const field = page.getByLabel("Field to read");
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await field.selectOption("deadline");
  await entry.fill("31-01-2026");
  await page.getByRole("button", { name: "Link 31 Jan 2026" }).click();
  await page.getByRole("button", { name: "Next page" }).click();
  await page.getByRole("group", { name: "Page 2 crop editor" }).press("Enter");
  await field.selectOption("one");
  await entry.fill("400000");
  await page.getByRole("button", { name: "Link ₹4,00,000" }).click();
  const check = page.getByRole("checkbox", { name: /same notice and revision/ });
  const result = page.locator("#result");
  await expect(result).toContainText("Confirm the notice and revision.");
  await expect(page.locator("#tender")).toContainText("Deadline: unit-test.pdf · p. 1");
  await expect(page.locator("#tender")).toContainText("One work: unit-test.pdf · p. 2");
  await check.check();
  await expect(result).toContainText("Enter a lookback period");
  await check.uncheck();
  await expect(result).toContainText("Confirm the notice and revision.");
});

test("fresh crops reset million units while adjustments keep the selected field", async ({ page }) => {
  const editor = await twoPages(page);
  const task = page.getByLabel("Field to read");
  await task.selectOption("millions");
  await editor.press("Shift+ArrowRight");
  await editor.press("ArrowDown");
  await expect(task).toHaveValue("millions");
  await editor.press("Escape");
  await editor.press("Enter");
  await expect(task).toHaveValue("gross");

  const drag = async (start: { x: number; y: number }) => {
    await page.mouse.down();
    await page.mouse.move(start.x + 56, start.y + 36, { steps: 5 });
    await page.mouse.up();
  };
  await task.selectOption("millions");
  await editor.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await editor.hover({ position: { x: 20, y: 20 } });
  const box = (await editor.boundingBox())!;
  await drag({ x: box.x + 20, y: box.y + 20 });
  await expect(task).toHaveValue("gross");
  await task.selectOption("millions");
  const move = editor.locator('[data-mode="move"]');
  // Reduced motion must not create an implicit transition on crop geometry.
  await expect(move).toHaveCSS("transition-duration", "0s");
  await move.hover();
  const selection = (await move.boundingBox())!;
  expect(Math.round(selection.width)).toBe(56);
  expect(Math.round(selection.height)).toBe(36);
  await drag({ x: selection.x + selection.width / 2, y: selection.y + selection.height / 2 });
  const moved = (await move.boundingBox())!;
  expect(Math.round(moved.x - selection.x)).toBe(56);
  expect(Math.round(moved.y - selection.y)).toBe(36);
  expect(moved.width).toBe(selection.width);
  expect(moved.height).toBe(selection.height);
  await expect(task).toHaveValue("millions");
  await page.getByRole("button", { name: "Rotate page clockwise" }).click();
  await editor.press("Enter");
  await expect(task).toHaveValue("gross");
  await page.getByRole("textbox", { name: /Transcribe this selection/ }).fill("400000");
  await expect(page.getByRole("button", { name: "Link ₹4,00,000", exact: true })).toBeEnabled();
});

test("switching works protects pending text and clears the old work’s linked reading", async ({
  page,
}) => {
  await twoPages(page);
  await page.getByRole("button", { name: "Add another work" }).click();
  await page.getByLabel("Field to read").selectOption("year");
  const work = page.getByLabel("Apply to");
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await entry.fill("2022");
  page.once("dialog", (d) => d.dismiss());
  await work.selectOption("2");
  await expect(work).toHaveValue("1");
  await expect(entry).toHaveValue("2022");
  await page.getByRole("button", { name: "Link 2022 · Work 1" }).click();
  await work.selectOption("2");
  await expect(entry).toHaveValue("");
  await expect(page.getByRole("button", { name: "Link transcription · Work 2" })).toBeDisabled();
  await expect(page.getByLabel("Completion date or year · Work 1")).toHaveValue("2022");
  await expect(page.getByLabel("Completion date or year · Work 2")).toHaveValue("");
  await entry.fill("2023");
  page.once("dialog", (d) => d.accept());
  await work.selectOption("1");
  await expect(entry).toHaveValue("");
  await expect(page.locator("#observation-1")).toContainText("2022");
  await expect(page.locator("#observation-2")).toHaveCount(0);
});

test("each work has distinct control names after renumbering", async ({ page }) => {
  await page.goto("review/");
  const add = page.getByRole("button", { name: "Add another work" });
  await add.click();
  await add.click();
  const name = (n: number) => page.getByLabel(`Work name or document reference · Work ${n}`);
  await name(3).fill("Third contract");
  await page.getByRole("button", { name: "Remove work 2" }).click();
  await expect(name(2)).toHaveValue("Third contract");
  for (const number of [1, 2]) {
    const section = page.getByRole("group", { name: `Work ${number}`, exact: true });
    for (const label of [
      "Completed value · ₹",
      "Completion date or year",
      "Amount unreadable · test every positive value",
      "Include this work?",
    ]) {
      await expect(section.getByLabel(`${label} · Work ${number}`, { exact: true })).toHaveCount(1);
    }
  }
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
