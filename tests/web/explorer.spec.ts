import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { inputsFor, publishedRows, subsets } from "../../scripts/traces.ts";

test("reproduction counts the recorded requests once and separates both prompt times", async ({
  page,
}) => {
  const rows = subsets.flatMap((scope) => publishedRows(scope));
  expect(rows).toHaveLength(288);
  const first = rows.reduce((sum, row) => sum + row.reads[0].seconds, 0);
  const second = rows.reduce((sum, row) => sum + row.reads[1].seconds, 0);
  const cached = rows.filter((row) => row.reads[0].prefixCached).length;
  const time = (value: number) => value.toLocaleString("en-IN", { minimumFractionDigits: 3 });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("evaluation/#reproduce");
  const method = page.locator("#reproduce");
  await expect(method.locator("code").first()).toHaveText("npm run replay");
  await expect(method).toContainText(
    `${rows.length * 2} responses to ${rows.length} image–question pairs`,
  );
  await expect(method).toContainText(`${time(first + second)} seconds in total`);
  await expect(method).toContainText(
    `${time(first)} for first prompts and ${time(second)} for second prompts`,
  );
  await expect(method).toContainText(`${cached} first prompts reused the previous image`);
  await expect(method.getByRole("link", { name: /Compare a fresh run/ })).toHaveAttribute(
    "href",
    /evaluation#compare-a-fresh-run-with-the-archive$/,
  );
  await expect(method.getByRole("link", { name: "read one crop on Linux" })).toHaveAttribute(
    "href",
    /reader\/README-native\.md#read-one-tender-field$/,
  );
  await expect(method.getByRole("link", { name: "review desk" })).toHaveAttribute(
    "href",
    /\/review\/$/,
  );
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("the stress comparison shows the two actual test images and their first responses", async ({
  page,
}) => {
  await page.goto("evaluation/");
  const region = page.getByRole("region", { name: "Synthetic stress comparison" });
  const samples = inputsFor("evaluation", "stress");
  for (const [variant, control, amount, line] of [
    ["stress", "Handwriting", "₹2,49,98,741", 8],
    ["clean", "Clean print", "₹24,90,141", 5],
  ] as const) {
    await region.getByRole("button", { name: control }).click();
    await expect(region.locator("dd").nth(1)).toHaveText(amount);
    await expect(region.getByRole("link", { name: /raw answers/ })).toHaveAttribute(
      "href",
      new RegExp(`#L${line}$`),
    );
    const image = region.getByRole("img");
    const href = await image.getAttribute("src");
    expect(href).toContain(`work-02-${variant}.png`);
    const bytes = await (await page.request.get(href!)).body();
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(samples[line - 1].sha256);
    await expect(region.getByRole("link", { name: /Download test input/ })).toHaveAttribute(
      "href",
      href!,
    );
  }
});

test("the downloaded synthetic input opens intact for a separate local test", async ({ page }) => {
  await page.goto("evaluation/");
  const region = page.getByRole("region", { name: "Synthetic stress comparison" });
  await region.getByText("Try this image with Patram").click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    region.getByRole("link", { name: /Download test input/ }).click(),
  ]);
  const name = download.suggestedFilename();
  expect(name).toBe("work-02-stress.png");
  const buffer = await readFile(await download.path());
  const item = inputsFor("evaluation", "stress").find((i) => i.id === "work-02-stress")!;
  expect(createHash("sha256").update(buffer).digest("hex")).toBe(item.sha256);
  const [desk] = await Promise.all([
    page.waitForEvent("popup"),
    region.getByRole("link", { name: "review desk" }).click(),
  ]);
  await expect(desk.locator("#result")).toHaveAttribute("data-status", "blank");
  await desk.locator('input[accept*="pdf"]').setInputFiles({ name, mimeType: "image/png", buffer });
  await desk.getByRole("button", { name: "Use whole image" }).click();
  await expect(desk.getByLabel("Field to read")).toHaveValue("gross");
  await expect(desk.getByText("480 × 420 px", { exact: true })).toBeVisible();
  await desk.getByRole("button", { name: "Set up Patram to read" }).click();
  await expect(desk.getByRole("button", { name: "Select local files" })).toBeVisible();
  await desk.close();
  await download.delete();
});

async function stress(page: Page) {
  await page.goto("evaluation/");
  const explorer = page.getByRole("region", { name: "Field explorer" });
  await explorer.getByRole("combobox", { name: "Field set" }).selectOption("rupees");
  return explorer;
}

test("answer links restore the exact field and rule on load, hash changes and back", async ({
  page,
}) => {
  await page.goto("evaluation/#answer/holdout/0/holdout-02");
  const explorer = page.getByRole("region", { name: "Field explorer" });
  const link = explorer.getByRole("link", { name: "Link to this answer" });
  const field = explorer.getByLabel("Field ID");
  await expect(link).toHaveAttribute("href", "#answer/holdout/0/holdout-02");
  await expect(explorer.getByRole("heading", { name: "Raw answers" })).toBeInViewport();
  await expect(explorer.getByRole("heading", { name: "Raw answers" })).toBeFocused();
  await expect(explorer.getByText(/holdout-02 · Rupees · new works/)).toBeVisible();
  await expect(explorer.getByRole("radio", { name: "Agreement" })).toBeChecked();
  await expect(explorer.locator("code")).toHaveText([
    '"3472456"',
    '"₹ 34,72,456"',
    "3472156",
    "3472456",
  ]);
  const length = await page.evaluate(() => history.length);
  await explorer.getByLabel("Field set").selectOption("rupees");
  await explorer.getByRole("radio", { name: "Direct" }).check();
  await explorer.getByLabel("Show fields").selectOption({ label: "All fields (32)" });
  await field.selectOption({ label: "work-02-stress" });
  await expect(link).toHaveAttribute("href", "#answer/rupees/direct/work-02-stress");
  expect(await page.evaluate(() => history.length)).toBe(length);
  await link.click();
  await expect(page).toHaveURL(/#answer\/rupees\/direct\/work-02-stress$/);

  for (let gap = 1; gap <= 5; gap++) {
    await page.evaluate((gap) => {
      location.hash = `answer/rupees/${gap}/work-01-clean`;
    }, gap);
    await expect(explorer.getByRole("radio", { name: `Gap ≥ ${gap}` })).toBeChecked();
    await expect(field.locator("option:checked")).toHaveText("work-01-clean");
    await expect(explorer.getByText(`Gap ≥ ${gap} · review`)).toBeVisible();
    await page.goBack();
    await expect(explorer.getByText("Direct · accept")).toBeVisible();
    await expect(field.locator("option:checked")).toHaveText("work-02-stress");
    await expect(explorer.locator("code").last()).toHaveText("24998741");
  }
  await page.goBack();
  await expect(link).toHaveAttribute("href", "#answer/holdout/0/holdout-02");
  await explorer.getByRole("radio", { name: "Direct" }).check();
  await page.getByRole("button", { name: "Rupees · new works" }).click();
  await expect(explorer.getByRole("radio", { name: "Agreement" })).toBeChecked();
  await expect(explorer.getByLabel("Field set")).toBeFocused();
});

for (const tab of ["before", "after"]) {
  test(`answer links keep keyboard focus when pressing Tab ${tab} a late image loads`, async ({
    page,
  }) => {
    // Firefox can apply a URL fragment again when the last image loads.
    const image = Promise.withResolvers<void>();
    await page.route("**/stress/work-02-stress.png", async (route) => {
      await image.promise;
      await route.continue();
    });
    const heading = page.getByRole("heading", { name: "Raw answers" });
    const controls = page.getByLabel("Show fields");
    try {
      await page.goto("evaluation/#answer/holdout/0/holdout-02", { waitUntil: "domcontentloaded" });
      await expect(heading).toBeFocused();
      expect(await page.evaluate(() => document.readyState)).toBe("interactive");
      if (tab === "before") {
        await page.keyboard.press("Tab");
        await expect(controls).toBeFocused();
      }
    } finally {
      image.resolve();
    }
    await page.waitForLoadState("load");
    await expect(heading).toBeInViewport();
    if (tab === "after") {
      await expect(heading).toBeFocused();
      await page.keyboard.press("Tab");
    }
    await expect(controls).toBeFocused();
    await expect(page.getByLabel("Field ID").locator("option:checked")).toHaveText("holdout-02");
  });
}

test("returning to the current answer link restores the field and focus without adding history", async ({
  page,
}) => {
  await page.goto("evaluation/#answer/dateDetail/2/goa-30-detail");
  const heading = page.getByRole("heading", { name: "Raw answers" });
  const field = page.getByLabel("Field ID");
  await expect(heading).toBeFocused();
  const length = await page.evaluate(() => history.length);
  const samples = page.locator("#samples");
  await samples.getByText("How much does the crop matter? · Goa").click();
  const link = samples.getByRole("link", { name: "close-up", exact: true });
  await link.click();
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await field.selectOption({ label: "goa-41-detail" });
  await link.press("Enter");
  await expect(field.locator("option:checked")).toHaveText("goa-30-detail");
  await expect(heading).toBeFocused();
  expect(await page.evaluate(() => history.length)).toBe(length);
});

test("unrelated and invalid fragments leave the selected answer intact", async ({ page }) => {
  await page.goto("evaluation/#answer/rupees/2/work-01-clean");
  const explorer = page.getByRole("region", { name: "Field explorer" });
  const link = explorer.getByRole("link", { name: "Link to this answer" });
  await expect(link).toHaveAttribute("href", "#answer/rupees/2/work-01-clean");
  for (const hash of [
    "answer/missing/0/holdout-02",
    "answer/holdout/6/holdout-02",
    "answer/holdout/0/work-01-clean",
    "answer/holdout/0/holdout-02/extra",
    "answer/holdout/0/%ZZ",
    "explore",
  ]) {
    await page.evaluate(
      (hash) =>
        new Promise<void>((resolve) => {
          window.addEventListener("hashchange", () => resolve(), { once: true });
          location.hash = hash;
        }),
      hash,
    );
    await expect(link).toHaveAttribute("href", "#answer/rupees/2/work-01-clean");
  }
  await expect(explorer.getByLabel("Field set")).toBeInViewport();
});

test("the paired table comparison shows label order and the untested class", async ({ page }) => {
  await page.goto("evaluation/");
  const groups = page.locator("#samples");
  await groups.getByText(/Two claims about the same table/).click();
  await expect(groups).toContainText("41 of 52");
  const coverage = groups.getByRole("region", { name: "Claim coverage by reference label" });
  await expect(coverage.getByRole("row", { name: /False Gap/ })).toContainText("0 / 29");
  await expect(coverage.getByRole("row", { name: /False Gap/ })).toContainText("—");
});

// Regression checks against the serialized stress sweep and its equal-budget comparison.
test("stress sweep separates accepted accuracy, manual load and matched errors", async ({ page }) => {
  const explorer = await stress(page);
  const agreement = explorer.getByRole("radio", { name: "Agreement" });
  await expect(agreement).toBeChecked();
  await expect(explorer.getByRole("row", { name: /Agreement/ }).getByRole("cell")).toHaveText([
    "26",
    "0",
    "100%",
    "5",
    "1",
    "18.8%",
    "1",
    "3.47",
  ]);
  const summary = explorer.getByRole("status");
  await expect(summary).toContainText("6 manual (5 review + 1 abstain)");
  await agreement.focus();
  await page.keyboard.press("ArrowDown");
  await expect(summary).toContainText("3 of 32 accepted");
  await page.keyboard.press("ArrowDown");
  await expect(summary).toContainText("No accepted answers to assess");
  await expect(explorer.getByRole("row", { name: /Gap ≥ 2/ }).getByRole("cell")).toHaveText([
    "0",
    "0",
    "—",
    "31",
    "1",
    "100%",
    "0",
    "0.00",
  ]);
});

test("the retrospective ranking comparison preserves the original control", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("evaluation/#samples");
  await page.getByText("Does the choice of ranking score matter?").click();
  const table = page.getByRole("region", { name: "First-answer ranking" });
  for (const [name, cells] of [
    ["Rupees · original stress", ["26", "0", "1", "0"]],
    ["Rupees · new works", ["24", "1", "1", "1"]],
    ["ChartQA · integers", ["22", "7", "8", "7"]],
    ["VTabFact · claims", ["46", "14", "10", "10"]],
  ] as const) {
    await expect(table.getByRole("row", { name: new RegExp(name) }).getByRole("cell")).toHaveText([
      ...cells,
    ]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("the new works expose distinct errors for agreement and first-answer ranking", async ({
  page,
}) => {
  await page.goto("evaluation/");
  await page.getByRole("button", { name: "Rupees · new works" }).click();
  const explorer = page.getByRole("region", { name: "Field explorer" });
  await expect(explorer.getByRole("status")).toContainText("8 manual (7 review + 1 abstain)");
  await expect(explorer.getByRole("row", { name: /Agreement/ }).getByRole("cell")).toHaveText([
    "24",
    "1",
    "95.8%",
    "7",
    "1",
    "25%",
    "1",
    "4.00",
  ]);
  await expect(explorer.locator("code")).toHaveText([
    '"3472456"',
    '"₹ 34,72,456"',
    "3472156",
    "3472456",
  ]);
  const trace = explorer.getByRole("link", { name: "Token scores" });
  await expect(trace).toHaveAttribute("href", /holdout\/predictions.jsonl#L2$/);
  await explorer.getByLabel("Show fields").selectOption({ label: "Rank errors (1)" });
  await expect(trace).toHaveAttribute("href", /holdout\/predictions.jsonl#L5$/);
  await expect(explorer.getByText("Agreement · review")).toBeVisible();
  await page
    .locator("#samples")
    .getByText(/Clean, copied, blurred/)
    .click();
  const rows = page.getByRole("region", { name: "New synthetic works by condition and visibility" });
  await expect(rows.getByRole("row", { name: /Erased Agreement/ }).getByRole("cell")).toHaveText([
    "Agreement",
    "0 / 2",
    "0",
    "—",
    "1",
    "1",
    "100%",
  ]);
});

test("filing results preserve trailing zeros, the matching year and joint coverage", async ({
  page,
}) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).hostname === "www.sebi.gov.in") external.push(request.url());
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("evaluation/");
  const explorer = page.getByRole("region", { name: "Field explorer" });
  const pdf = "https://www.sebi.gov.in/sebi_data/attachdocs/jan-2026/1767353409824_1050.pdf";
  const source = explorer.getByRole("link", { name: /Krishna Buildspace filing \(SEBI\)/ });
  for (const [id, field, print, line] of [
    ["millions", "filing-07-value", "624.20", 11],
    ["years", "filing-07-completion", "2023", 12],
  ] as const) {
    await explorer.getByLabel("Field set").selectOption(id);
    await explorer.getByLabel("Show fields").selectOption({ label: "All fields (22)" });
    await explorer.getByLabel("Field ID").selectOption({ label: field });
    await expect(explorer.locator("code")).toHaveText([`"${print}"`, `"${print}"`, print, print]);
    await expect(explorer.getByRole("link", { name: "Token scores" })).toHaveAttribute(
      "href",
      new RegExp(`/filing/predictions.jsonl#L${line}$`),
    );
    await expect(source).toHaveAttribute("href", `${pdf}#page=238`);
    await expect(source).toHaveAccessibleName(/Original PDF page 238, row 7 .*opens in a new tab/);
    await expect(source).toHaveAttribute("rel", /noreferrer/);
    await expect(source).toHaveAttribute("target", "_blank");
  }
  await explorer.getByLabel("Field ID").selectOption({ label: "filing-23-completion" });
  await expect(source).toHaveAttribute("href", `${pdf}#page=240`);
  await expect(source).toContainText("page 240, row 23");
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await explorer.getByLabel("Field set").selectOption("holdout");
  await expect(source).toHaveCount(0);
  expect(external).toEqual([]);
  await page
    .locator("#samples")
    .getByText(/Does the reader get both cells right/)
    .click();
  const joint = page.getByRole("region", { name: "Joint filing row results" });
  await expect(joint.getByRole("row", { name: /Both fields Agreement/ }).getByRole("cell")).toHaveText([
    "Agreement",
    "22 / 22",
    "0",
    "100%",
    "0",
    "0",
    "0%",
  ]);
  await expect(joint.getByRole("row", { name: /Both fields Gap ≥ 5/ })).toContainText("19 / 22");
});

test("raw answer queues and verdicts follow the selected stress gate", async ({ page }) => {
  const explorer = await stress(page);
  const filter = explorer.getByRole("combobox", { name: "Show fields" });
  const field = explorer.getByRole("combobox", { name: "Field ID" });
  await filter.selectOption({ label: "Agreement reviews (5)" });
  await expect(field.locator("option")).toHaveCount(5);
  await filter.selectOption({ label: "All fields (32)" });
  await field.selectOption({ label: "work-01-clean" });
  await expect(explorer.getByText("Agreement · accept")).toBeVisible();
  await expect(explorer.locator("code").last()).toHaveText("4014050");

  await explorer.getByRole("radio", { name: "Gap ≥ 2", exact: true }).check();
  await filter.selectOption({ label: "Gap ≥ 2 reviews (31)" });
  await expect(field.locator("option")).toHaveCount(31);
  await field.selectOption({ label: "work-01-clean" });
  await expect(explorer.getByText("Gap ≥ 2 · review")).toBeVisible();
  await expect(explorer.locator("code").last()).toHaveText("—");
  await expect(explorer.getByText(/falls below the chosen minimum gap/)).toBeVisible();
  await filter.selectOption({ label: "Gap ≥ 2 abstentions (1)" });
  await expect(field.locator("option")).toHaveCount(1);
  await expect(explorer.getByText("Gap ≥ 2 · abstain")).toBeVisible();
  await expect(explorer.getByText("No complete, parseable reading.")).toBeVisible();
});

test("direct failures show the first answer and cross-prompt disagreements on narrow screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const explorer = await stress(page);
  await explorer.getByRole("radio", { name: "Direct" }).check();
  await expect(explorer.getByRole("status")).toContainText("4 errors (4 wrong, 1 unsupported");
  const filter = explorer.getByRole("combobox", { name: "Show fields" });
  await expect(filter.locator("option:checked")).toHaveText("Direct errors (4)");
  await expect(explorer.locator("strong").filter({ hasText: "work-01-copy" })).toBeVisible();
  await expect(explorer.locator("code")).toHaveText([
    '"40140450"',
    '"₹ 40,14,050"',
    "4014050",
    "40140450",
  ]);
  await expect(explorer.getByText("Direct · accept")).toBeVisible();
  await expect(explorer.getByText("Using the first reading alone.")).toBeVisible();
  await expect(explorer.getByText("Wrong answer", { exact: true })).toBeVisible();
  await filter.selectOption({ label: "Prompt disagreements (3)" });
  await explorer.getByRole("combobox", { name: "Field ID" }).selectOption({ label: "work-02-stress" });
  await expect(explorer.locator("strong").filter({ hasText: "work-02-stress" })).toBeVisible();
  await expect(explorer.getByRole("link", { name: "Token scores" })).toHaveAttribute(
    "href",
    /stress\/predictions.jsonl#L8$/,
  );
  await expect(explorer.locator("code").last()).toHaveText("24998741");
  await expect(explorer.getByText("Wrong answer", { exact: true })).toBeVisible();
  await explorer.getByRole("radio", { name: "Agreement" }).check();
  await filter.selectOption({ label: "Rank errors (1)" });
  await expect(explorer.getByText(/· Rank error/)).toBeVisible();
  await filter.selectOption({ label: "Agreement errors (0)" });
  await expect(explorer.getByText("No fields match this filter.")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
