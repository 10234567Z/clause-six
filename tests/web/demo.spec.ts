import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { repository, site } from "../../src/site";

test("the film waits for a gesture and chapters play from their first caption", async ({
  page,
  baseURL,
}) => {
  await page.goto("demo/");
  await expect(page).toHaveTitle("Clause Six in practice · Narration: 11.ai");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    "content",
    "Clause Six in practice · Narration: 11.ai",
  );
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    `${site}/film/poster.webp`,
  );
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", `${site}/demo/`);
  await expect(page.locator("#film-title")).toContainText("Narration: 11.ai");
  const video = page.locator("video");
  await expect(video).toHaveJSProperty("controls", true);
  await expect(video).toHaveJSProperty("autoplay", false);
  await expect(video).toHaveJSProperty("playsInline", true);
  const film = new URL("film/clause-six.mp4", baseURL).pathname;
  await expect(video).toHaveAttribute("src", film);
  await expect(video).toHaveAttribute("poster", new URL("film/poster.webp", baseURL).pathname);
  const track = video.locator('track[kind="captions"][srclang="en"]');
  await expect(track).toHaveAttribute("src", new URL("film/clause-six.vtt", baseURL).pathname);
  await expect(track).toHaveJSProperty("default", true);
  await expect(track).toHaveJSProperty("readyState", 2);
  expect(await track.evaluate((element: HTMLTrackElement) => element.track.mode)).toBe("showing");
  await expect(video).toHaveJSProperty("paused", true);

  const cues = await track.evaluate((element: HTMLTrackElement) =>
    Array.from(element.track.cues ?? [], (cue) => ({
      start: Math.round(cue.startTime * 1000) / 1000,
      text: (cue as VTTCue).getCueAsHTML().textContent,
    })),
  );
  expect(cues.length).toBeGreaterThan(0);
  const chapters = page.getByRole("navigation", { name: "Chapters" }).locator("ol a");
  const transcript = page.getByRole("region", { name: "Transcript" });
  const starts = await chapters.evaluateAll((links) =>
    links.map((link) => Number((link as HTMLAnchorElement).hash.slice(3))),
  );
  expect(starts.length).toBeGreaterThan(1);
  expect(starts[0]).toBe(cues[0].start);
  await expect(chapters.first()).toHaveAttribute("aria-current", "time");
  await expect(transcript.getByRole("heading", { level: 3 })).toHaveCount(starts.length);
  for (const [index, start] of starts.entries()) {
    const section = transcript.locator("section").nth(index);
    await expect(chapters.nth(index)).toHaveAttribute("href", `${film}#t=${start}`);
    await expect(chapters.nth(index)).toContainText(await section.locator("h3").innerText());
    const captions = cues.filter(({ start: t }) => t >= start && t < (starts[index + 1] ?? Infinity));
    expect(captions[0].start).toBe(start);
    await expect(section.locator("p")).toHaveText(captions.map(({ text }) => text).join(" "));
  }

  const forward = page.getByRole("button", { name: "Forward 10 seconds" });
  await forward.press("Enter");
  const duration = await video.evaluate((v: HTMLVideoElement) => v.duration);
  await expect(video).toHaveJSProperty("currentTime", Math.min(duration, 10));
  await expect(forward).toBeFocused();
  await page.getByRole("button", { name: "Back 10 seconds" }).press("Space");
  await expect(video).toHaveJSProperty("currentTime", 0);
  await expect(video).toHaveJSProperty("paused", true);

  await chapters.last().press("Enter");
  await expect(video).toBeFocused();
  await expect(video).toHaveJSProperty("paused", false);
  await expect(chapters.last()).toHaveAttribute("aria-current", "time");
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(starts.at(-1)!);
  await video.evaluate((v: HTMLVideoElement) => v.pause());
  await chapters.first().click();
  await expect(chapters.first()).toHaveAttribute("aria-current", "time");
  await expect(video).toHaveJSProperty("paused", false);
});

test("caption controls follow the native track in both directions", async ({ page }) => {
  await page.goto("demo/");
  const button = page.getByRole("button", { name: "Captions", exact: true });
  const video = page.locator("video");
  const track = () => video.evaluate((v: HTMLVideoElement) => v.textTracks[0].mode);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await button.press("Space");
  await expect.poll(track).toBe("disabled");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.press("Enter");
  await expect.poll(track).toBe("showing");
  await video.evaluate((v: HTMLVideoElement) => (v.textTracks[0].mode = "disabled"));
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await video.evaluate((v: HTMLVideoElement) => (v.textTracks[0].mode = "showing"));
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(video).toHaveJSProperty("paused", true);
});

test("downloaded captions match the public WebVTT file", async ({ page, baseURL }) => {
  await page.goto("demo/");
  const link = page.getByRole("link", { name: "Download captions (VTT)" });
  await expect(link).toHaveAttribute("href", new URL("film/clause-six.vtt", baseURL).pathname);
  await expect(link).toHaveAttribute("download", "clause-six.vtt");
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toBe("clause-six.vtt");
  expect(await readFile(await download.path())).toEqual(await readFile("public/film/clause-six.vtt"));
});

test.describe("touch controls", () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });

  test("a chapter tap before metadata loads seeks when the film arrives", async ({ page }) => {
    await page.goto("demo/");
    const video = page.locator("video");
    const back = page.getByRole("button", { name: "Back 10 seconds" });
    await expect(back).toBeEnabled();
    const { promise, resolve } = Promise.withResolvers<void>();
    await page.route("**/film/clause-six.mp4?deferred", async (route) => {
      await promise;
      await route.continue();
    });
    const last = page.getByRole("navigation", { name: "Chapters" }).getByRole("link").last();
    const start = await last.evaluate((a: HTMLAnchorElement) => Number(a.hash.slice(3)));
    try {
      await video.evaluate((v: HTMLVideoElement) => {
        v.src += "?deferred";
      });
      await expect(back).toBeDisabled();
      await expect(video).toHaveJSProperty("readyState", 0);
      await last.tap();
      await expect(video).toBeInViewport();
      await expect(video).toHaveJSProperty("paused", false);
    } finally {
      resolve();
    }
    await expect(last).toHaveAttribute("aria-current", "time");
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(start);
    const pausedAt = await video.evaluate((v: HTMLVideoElement) => {
      v.pause();
      return v.currentTime;
    });
    await back.tap();
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(Math.max(0, pausedAt - 10), 2);
    await expect(video).toHaveJSProperty("paused", true);
  });
});

test("a failed film still offers the transcript and direct MP4 link", async ({ page }) => {
  await page.route("**/film/clause-six.mp4", (route) => route.abort());
  await page.goto("demo/");
  const main = page.getByRole("main");
  await expect(main.getByRole("status")).toContainText("Playback failed");
  await expect(main.getByRole("link", { name: "Open the MP4" })).toHaveAttribute(
    "href",
    /\/film\/clause-six\.mp4$/,
  );
  const chapter = main.getByRole("navigation", { name: "Chapters" }).getByRole("link").last();
  // Inspect the event after React handles it. Suppress the actual navigation
  // so we can still test the transcript when MP4 requests are blocked.
  const direct = await chapter.evaluate((link: HTMLAnchorElement) => {
    let passesThrough = false;
    window.addEventListener(
      "click",
      (e) => {
        passesThrough = !e.defaultPrevented;
        e.preventDefault();
      },
      { once: true },
    );
    link.click();
    return passesThrough;
  });
  expect(direct).toBe(true);
  await main.getByRole("status").getByRole("link", { name: "read the transcript" }).press("Enter");
  await expect(main.getByRole("heading", { name: "Transcript" })).toBeFocused();
});

test("a missing caption file leaves the transcript accessible", async ({ page }) => {
  await page.route("**/film/clause-six.vtt", (route) => route.abort());
  await page.goto("demo/");
  const main = page.getByRole("main");
  await expect(main.getByRole("status")).toContainText("Captions couldn’t load");
  await expect(main.getByRole("button", { name: "Captions", exact: true })).toBeDisabled();
  await main.getByRole("status").getByRole("link", { name: "Read the transcript" }).click();
  await expect(main.getByRole("heading", { name: "Transcript" })).toBeFocused();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("native controls, chapter links and the full transcript remain usable", async ({ page }) => {
    await page.goto("demo/");
    const main = page.getByRole("main");
    await expect(main.getByRole("button")).toHaveCount(0);
    await expect(main.locator("video[controls] track[default]")).toHaveAttribute("kind", "captions");
    const chapters = main.getByRole("navigation", { name: "Chapters" }).getByRole("link");
    const transcript = main.getByRole("region", { name: "Transcript" });
    expect(await chapters.count()).toBeGreaterThan(1);
    await expect(chapters.last()).toHaveAttribute("href", /clause-six\.mp4#t=\d+/);
    await expect(transcript.getByRole("heading", { level: 3 })).toHaveCount(await chapters.count());
    await main.getByRole("link", { name: "Read transcript" }).click();
    await expect(page.getByRole("heading", { name: "Transcript" })).toBeInViewport();
  });
});

test("the transcript and supporting records are accessible on narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("demo/");
  await page.evaluate(() => document.fonts.ready);
  const main = page.getByRole("main");
  await main.getByRole("link", { name: "Read transcript" }).click();
  await expect(page.getByRole("heading", { name: "Transcript" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await expect(main.getByRole("link", { name: "Source documents" })).toHaveAttribute(
    "href",
    /\/case\/#sources$/,
  );
  await expect(main.getByRole("link", { name: "Replay the browser run" })).toHaveAttribute(
    "href",
    /\/report\/#browser-run$/,
  );
  await expect(main.getByRole("link", { name: "Evaluation" })).toHaveAttribute(
    "href",
    /\/evaluation\/$/,
  );
  await expect(main.getByRole("link", { name: "Source code" })).toHaveAttribute("href", repository);
  const brief = main.getByRole("link", { name: "Download brief (PDF)" });
  await expect(brief).toHaveAttribute("href", /\/clause-six\.pdf$/);
  await expect(brief).toHaveAttribute("download", "clause-six.pdf");
  const film = main.getByRole("link", { name: "Download film (MP4)" });
  await expect(film).toHaveAttribute("href", /\/film\/clause-six\.mp4$/);
  await expect(film).toHaveAttribute("download", "clause-six.mp4");
  await expect(main.getByRole("link", { name: "Open review desk" })).toHaveAttribute(
    "href",
    /\/review\/$/,
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })),
  ).toEqual([]);
});
