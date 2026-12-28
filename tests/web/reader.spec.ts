import { expect, test } from "@playwright/test";

test("blocked storage stays distinct from an empty cache and permits selected files", async ({
  page,
  request,
}) => {
  // A rejected file starts another worker to refresh the cache size. Read
  // the script once, before any handler can race browser context teardown.
  const response = await request.get("cpu/read.js");
  expect(response.ok()).toBe(true);
  const deny = `Object.defineProperty(navigator.storage, "getDirectory", {
      value: async () => { throw new DOMException("Storage blocked", "NotAllowedError"); }
    });\n`;
  const body = deny + (await response.text());
  await page.route("**/cpu/read.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body }),
  );
  await page.goto("review/");
  const model = page.locator("#model");
  await model.locator(":scope > button").click();
  await expect(model).toContainText("Couldn’t check browser storage");
  page.once("dialog", (dialog) => dialog.accept());
  await model.getByRole("button", { name: "Remove cache" }).click();
  await expect(model.getByRole("alert")).toContainText("Storage blocked");
  await expect(model).toContainText("Couldn’t check browser storage");
  await model.locator('input[type="file"]').setInputFiles({
    name: "tokenizer.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(model.getByRole("alert")).toContainText("Missing or incomplete: tokenizer.json");
  await expect(model.getByRole("button", { name: "Select local files" })).toBeEnabled();
  await page.unrouteAll({ behavior: "wait" });
});

test("an unresponsive reader script times out once and can be retried", async ({ page }) => {
  await page.clock.install();
  let attempts = 0;
  await page.route("**/cpu/read.js", (route) => {
    attempts++;
    return route.fulfill({ contentType: "text/javascript", body: "/* No worker response. */" });
  });
  await page.goto("review/");
  const model = page.locator("#model");
  await model.locator(":scope > button").click();
  await model.getByRole("button", { name: /^Download / }).click();
  await expect.poll(() => attempts).toBe(1);
  await page.clock.fastForward(31_000);
  await expect(model.getByRole("alert")).toContainText("local reader didn’t start");
  await expect(model.getByRole("button", { name: /^Download / })).toBeEnabled();
  await page.clock.fastForward(31_000);
  expect(attempts).toBe(1);

  await page.unroute("**/cpu/read.js");
  await model.locator('input[type="file"]').setInputFiles({
    name: "tokenizer.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(model.getByRole("alert")).toContainText("Missing or incomplete: tokenizer.json");
});

test("test the browser's SIMD arithmetic before reading files; use standard SIMD if needed", async ({
  page,
}) => {
  const kernels: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith(".wasm"))
      kernels.push(new URL(request.url()).pathname.split("/").pop()!);
  });
  await page.context().route("**/cpu/fused.wasm", (route) => route.abort());
  await page.goto("review/");
  await page.locator("#model > button").click();
  const picker = page.locator('#model input[type="file"]');
  await picker.setInputFiles({
    name: "tokenizer.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(page.locator("#model").getByRole("alert")).toContainText(
    "Missing or incomplete: tokenizer.json",
  );
  expect(kernels).toEqual(["fused.wasm", "simd.wasm"]);
  await page.context().route("**/cpu/simd.wasm", (route) => route.abort());
  await picker.setInputFiles({
    name: "tokenizer.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(page.locator("#model").getByRole("alert")).toContainText(
    "could not verify its calculations",
  );
  await expect(page.getByRole("button", { name: "Select local files" })).toBeEnabled();
});
