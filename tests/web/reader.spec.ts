import { expect, test } from "@playwright/test";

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
