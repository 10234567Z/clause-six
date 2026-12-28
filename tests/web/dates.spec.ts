import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { replay } from "../../scripts/analysis.ts";
import { publishedLocations } from "../../scripts/traces.ts";
import { prettySeconds } from "../../src/ui/format.ts";
import { repository } from "../../src/site.ts";

test.describe("with JavaScript disabled", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 720 } });

  test("the page 30 example links to all four raw responses", async ({ page }) => {
    await page.goto("evaluation/");
    const samples = page.locator("#samples");
    await samples.getByText("How much does the crop matter? · Goa").click();
    const link = samples.getByRole("link", { name: "four page 30 responses" });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute(
      "href",
      `${repository}/blob/main/evidence/dates/predictions.jsonl#L57-L58`,
    );
    await expect(samples.getByRole("table")).toHaveCount(7);
  });
});

test("the page 30 example opens the relevant answers without fetching the issuer PDF", async ({
  page,
}) => {
  const visits: string[] = [];
  await page.route("https://static.goavidhansabha.gov.in/**", (route) => {
    visits.push(route.request().url());
    return route.abort();
  });
  await page.goto("evaluation/");
  const samples = page.locator("#samples");
  await samples.getByText("How much does the crop matter? · Goa").click();
  await expect(samples.getByRole("link", { name: "four page 30 responses" })).toHaveCount(0);
  const explorer = page.getByRole("region", { name: "Field explorer" });
  for (const [name, answer, raw, trace] of [
    ["first paragraph answer", "dateContext/direct/goa-30-context", ["25-07-2024", "2005/2024"], "L57"],
    ["close-up", "dateDetail/2/goa-30-detail", ["20-05-2024", "20/05/2024"], "L58"],
    ["two first answers", "dateAcross/2/goa-30", ["25-07-2024", "20-05-2024"], "L57-L58"],
  ] as const) {
    await samples.getByRole("link", { name, exact: true }).click();
    await expect(explorer.getByRole("link", { name: "Link to this answer" })).toHaveAttribute(
      "href",
      `#answer/${answer}`,
    );
    await expect(explorer.getByRole("link", { name: "Token scores" })).toHaveAttribute(
      "href",
      new RegExp(`/dates/predictions\\.jsonl#${trace}$`),
    );
    for (const [i, text] of raw.entries())
      await expect(explorer.locator("code").nth(i)).toHaveText(JSON.stringify(text));
    await expect(explorer.locator("code").nth(2)).toHaveText("2024-05-20");
    await expect(explorer.getByRole("link", { name: /Goa Legislative Assembly/ })).toHaveAttribute(
      "href",
      /pdf#page=30$/,
    );
  }
  expect(visits).toEqual([]);
});

test("Goa views keep the right prompts, page numbers and physical evidence lines", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("evaluation/");
  const explorer = page.getByRole("region", { name: "Field explorer" });
  const rows = publishedLocations("dates");
  expect(rows).toHaveLength(80);
  for (const [view, suffix] of [
    ["dateContext", "-context"],
    ["dateDetail", "-detail"],
    ["dateAcross", ""],
  ] as const) {
    await explorer.getByLabel("Field set").selectOption(view);
    await expect(explorer.getByRole("radio", { name: "Gap ≥ 2" })).toBeChecked();
    await expect(explorer.getByRole("radio")).toHaveCount(7);
    if (view === "dateContext")
      await expect(
        explorer
          .getByRole("row", { name: /Gap ≥ 2/ })
          .getByRole("cell")
          .last(),
      ).toHaveText("0.58");
    await explorer.getByLabel("Show fields").selectOption({ label: "All fields (40)" });
    for (const [id, i] of [
      ["goa-11", 18],
      ["goa-41", 78],
    ] as const) {
      const [a, b] = rows.slice(i, i + 2);
      expect([a.id, b.id]).toEqual([`${id}-context`, `${id}-detail`]);
      await explorer.getByLabel("Field ID").selectOption({ label: id + suffix });
      const both = [a.reads[0], b.reads[0]];
      const reads = view === "dateAcross" ? both : (view === "dateDetail" ? b : a).reads;
      const line =
        view === "dateAcross" ? `L${a.line}-L${b.line}` : `L${view === "dateDetail" ? b.line : a.line}`;
      await expect(explorer.getByRole("link", { name: "Link to this answer" })).toHaveAttribute(
        "href",
        `#answer/${view}/2/${id}${suffix}`,
      );
      await expect(explorer.getByRole("link", { name: "Token scores" })).toHaveAttribute(
        "href",
        new RegExp(`/dates/predictions\\.jsonl#${line}$`),
      );
      const number = id.slice(-2);
      const source = explorer.getByRole("link", { name: /Goa Legislative Assembly/ });
      await expect(source).toHaveAttribute(
        "href",
        `https://static.goavidhansabha.gov.in/goalpub/docs/question_docs/file_42e82ea6-6080-468e-b5b6-50e177bbe0fd.pdf#page=${number}`,
      );
      await expect(source).toContainText(`Original PDF page ${number}`);
      await expect(source).toHaveAttribute("rel", /noreferrer/);
      for (const j of [0, 1]) {
        await expect(explorer.locator("code").nth(j)).toHaveText(JSON.stringify(reads[j].text));
      }
      if (id === "goa-11") await expect(explorer.locator("code").nth(2)).toHaveText("2024-04-30");
    }
    if (view === "dateAcross") {
      await expect(explorer).toContainText("Context crop");
      await expect(explorer).toContainText("Detail crop");
      await expect(explorer).toContainText("Direct, rank and random use the context crop");
      await explorer.getByRole("radio", { name: "Direct" }).check();
      await expect(explorer.getByRole("status")).toContainText("Direct");
    }
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});

test("each paired crop change reconciles with correct automatic answers at its own rule", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("evaluation/");
  const samples = page.locator("#samples");
  const title = samples.getByText("How much does the crop matter? · Goa");
  await title.click();
  const section = title.locator("..");
  const { tables, extra } = replay(["dates"]);
  const locations = new Map(publishedLocations("dates").map((row) => [row.id, row.line]));
  const changes = extra.dateChanges!;
  expect(changes.map(({ gate }) => gate)).toEqual(["direct", 0, 1, 2, 3, 4, 5]);
  await expect(section.getByRole("table")).toHaveCount(7);
  for (const [index, { gate, gained, lost }] of changes.entries()) {
    const label = gate === "direct" ? "Direct" : gate === 0 ? "Agreement" : `Gap ≥ ${gate}`;
    const table = section.getByRole("table", { name: `${label} on the same 40 records` });
    const card = table.locator("..");
    const before = tables.dateContext!.scores[index];
    const after = tables.dateDetail!.scores[index];
    const correct = [before.accepted - before.errors, after.accepted - after.errors];
    await expect(table.getByRole("row", { name: /^Correct / }).getByRole("cell")).toHaveText(
      correct.map(String),
    );
    await expect(table.getByRole("row", { name: /^Model time / }).getByRole("cell")).toHaveText(
      [before, after].map((view) => prettySeconds(view.seconds)),
    );
    const net = correct[1] - correct[0];
    expect(net).toBe(gained.length - lost.length);
    await expect(card.locator(":scope > strong")).toHaveText(
      `Gained ${gained.length} · Lost ${lost.length} · Net ${net > 0 ? "+" : ""}${net}`,
    );
    const count = gained.length + lost.length;
    await expect(card.locator("summary")).toHaveCount(count ? 1 : 0);
    if (!count) continue;
    await card.locator("summary").click();
    const labels = await card.locator("li b").allTextContents();
    expect(labels.sort()).toEqual(
      [...gained.map((id) => `${id} · Gain`), ...lost.map((id) => `${id} · Loss`)].sort(),
    );
    const lines = await card
      .getByRole("link")
      .evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).hash));
    const expected = [...gained, ...lost]
      .sort()
      .flatMap((id) => ["context", "detail"].map((view) => `#L${locations.get(`${id}-${view}`)}`));
    expect(lines).toEqual(expected);
  }
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const { violations } = await new AxeBuilder({ page })
    .include("#samples")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map((n) => n.target)])).toEqual([]);
});
