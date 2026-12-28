import { test, expect, type Page } from "@playwright/test";
import { totalBytes } from "../../reader/browser/weights.ts";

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

// Exercise the UI/worker contract without opening weights or running inference.
async function openSetup(
  page: Page,
  {
    removalError = "",
    staleBytes,
  }: {
    removalError?: string;
    staleBytes?: number;
  } = {},
) {
  const authorizations: string[] = [];
  page.on("console", (message) => {
    if (message.text().startsWith("init:")) authorizations.push(message.text());
  });
  let first = true;
  await page.route("**/cpu/read.js*", (route) => {
    expect(new URL(route.request().url()).search).toBe("?v=2");
    // A failed init starts a fresh worker to measure the remaining cache.
    const stale = first && staleBytes !== undefined;
    const bytes = first ? totalBytes : (staleBytes ?? totalBytes);
    first = false;
    return route.fulfill({
      contentType: "text/javascript",
      body: `
        let selected = false;
        const error = ${JSON.stringify(removalError)};
        onmessage = ({ data }) => {
          if (data.kind === "size") postMessage({ kind: "size", bytes: ${bytes} });
          if (data.kind === "init") {
            selected = !!data.files?.length;
            console.log("init: download=" + data.download);
            postMessage(${stale}
              ? { kind: "failure", reason: "Cached files missing" }
              : { kind: "ready", kernel: "simd" });
          }
          if (data.kind === "remove") {
            postMessage({ kind: "removal", ready: selected, bytes: error ? ${bytes} : 0, error });
          }
        };`,
    });
  });
  await page.goto("review/");
  const model = page.locator("#model");
  await model.getByRole("button", { name: /Patram 1.5.*Cached/ }).click();
  const remove = model.getByRole("button", { name: "Remove cache" });
  async function clear(expected: string) {
    const dialog = page.waitForEvent("dialog");
    const click = remove.click();
    const confirmation = await dialog;
    await confirmation.accept();
    await click;
    expect(confirmation.message()).toBe(`${expected} Your own files stay on disk.`);
  }
  return { model, remove, clear, authorizations };
}

for (const removalError of ["", "Cache locked"]) {
  test(`${removalError ? "failed" : "successful"} cache removal keeps selected files open`, async ({
    page,
  }) => {
    const { model, remove, clear, authorizations } = await openSetup(page, { removalError });
    await model.locator("input[type=file]").setInputFiles({
      name: "tokenizer.json",
      mimeType: "application/json",
      buffer: Buffer.alloc(0),
    });
    const close = model.getByRole("button", { name: "Close reader" });
    await expect(close).toBeEnabled();
    await clear("Remove the downloaded Patram files from this browser?");
    await expect(model.getByRole("button", { name: /Patram 1.5.*Ready/ })).toBeVisible();
    await expect(model).toContainText("Running locally from your selected files");
    await expect(close).toBeEnabled();
    expect(authorizations).toEqual(["init: download=false"]);
    const cached = model.getByText(/Model files in browser storage/);
    if (removalError) {
      await expect(model.getByRole("alert")).toHaveText(removalError);
      await expect(cached).toBeVisible();
      await expect(remove).toBeEnabled();
    } else {
      await expect(model.getByRole("alert")).toHaveCount(0);
      await expect(cached).toHaveCount(0);
      await expect(remove).toHaveCount(0);
    }
  });
}

test("removing verified browser files closes the reader", async ({ page }) => {
  const { model, remove, clear, authorizations } = await openSetup(page);
  await model.getByRole("button", { name: "Verify & open" }).click();
  await expect(model).toContainText("Running locally from verified browser storage");
  expect(authorizations).toEqual(["init: download=false"]);
  await clear("Close the reader and remove the downloaded Patram files from this browser?");
  await expect(model.getByRole("button", { name: "Download 4.56 GB" })).toBeEnabled();
  await expect(model.getByRole("button", { name: "Close reader" })).toHaveCount(0);
  await expect(remove).toHaveCount(0);
  await expect(model.getByRole("alert")).toHaveCount(0);
});

for (const [staleBytes, action] of [
  [0, "Download 4.56 GB"],
  [1, "Resume download"],
] as const) {
  test(`stale cache requires explicit ${action} authorization`, async ({ page }) => {
    const { model, authorizations } = await openSetup(page, { staleBytes });
    await model.getByRole("button", { name: "Verify & open" }).click();
    await expect(model.getByRole("alert")).toHaveText("Cached files missing");
    const retry = model.getByRole("button", { name: action });
    await expect(retry).toBeEnabled();
    expect(authorizations).toEqual(["init: download=false"]);
    await retry.click();
    await expect(model).toContainText("Running locally from verified browser storage");
    await expect(model.getByRole("alert")).toHaveCount(0);
    expect(authorizations).toEqual(["init: download=false", "init: download=true"]);
  });
}
