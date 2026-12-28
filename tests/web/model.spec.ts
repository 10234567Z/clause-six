import { test, expect } from "@playwright/test";

test("reader setup is opt-in and recovers from a rejected file without a download", async ({
  page,
}) => {
  const downloads: string[] = [];
  await page.route("https://huggingface.co/**", (route) => {
    downloads.push(route.request().url());
    return route.abort();
  });
  await page.goto("review/");
  const setup = page.locator("#model");
  await setup.getByRole("button", { name: /Patram 1.5/ }).click();
  await expect(setup).toContainText("816 MiB");
  await expect(setup).toContainText("23 min 30 s from a PDF with selected files");
  await expect(setup).toContainText(
    "8 minutes with browser storage and 17 minutes with selected files",
  );
  await expect(setup.getByRole("link", { name: "three Chromium tests" })).toHaveAttribute(
    "href",
    /\/evidence\/browser$/,
  );
  await expect(setup).toContainText("5 GB");
  await expect(setup).toContainText("Private windows may run out of space");
  await expect(setup.getByRole("button", { name: "Download 4.56 GB" })).toBeVisible();
  const choose = setup.locator("input[type=file]");
  await choose.setInputFiles({
    name: "tokenizer.json",
    mimeType: "application/json",
    buffer: Buffer.alloc(0),
  });
  await expect(setup.getByRole("alert")).toContainText("Missing or incomplete: tokenizer.json");
  await expect(setup.getByRole("button", { name: "Select local files" })).toBeEnabled();
  await expect(setup.getByRole("button", { name: "Remove cache" })).toHaveCount(0);
  await page.locator("#notice").selectOption("january");
  await expect(page.locator("#rule-one")).toHaveValue("4800000");
  await expect(page.locator("#result")).toHaveAttribute("data-status", "abstain");
  expect(downloads).toEqual([]);
});
