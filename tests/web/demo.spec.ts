import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFilm } from "../../src/app/demo/film";
import { site, title } from "../../src/site";

async function expectOnlyPlayer(page: Page) {
  const video = page.getByRole("main").locator("video");
  await expect(video).toBeVisible();
  await expect(video).toHaveAccessibleName("Clause Six demo");
  await expect(video).toHaveJSProperty("controls", true);
  await expect(video).toHaveJSProperty("playsInline", true);
  await expect(video).toHaveJSProperty("autoplay", false);
  await expect(video).toHaveJSProperty("paused", true);
  await expect(page.locator("body")).toHaveText("", { useInnerText: true });
  await expect(
    page
      .locator("header, footer, nav, a, button, details, img, svg, iframe, audio")
      .filter({ visible: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Transcript" })).toHaveCount(0);
  return video;
}

async function checkPlayback(video: Locator) {
  await video.evaluate((v: HTMLVideoElement) => v.play());
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0);
  await video.evaluate((v: HTMLVideoElement) => v.pause());
  await expect(video).toHaveJSProperty("paused", true);
}

test("demo metadata and native player point to the published film", async ({ page, baseURL }) => {
  await page.goto("demo/");
  const filmTitle = `${title} · Demo`;
  await expect(page).toHaveTitle(filmTitle);
  for (const [key, value] of Object.entries({
    title: filmTitle,
    type: "video.other",
    url: `${site}/demo/`,
    image: `${site}/film/poster.webp`,
  })) {
    await expect(page.locator(`meta[property="og:${key}"]`)).toHaveAttribute("content", value);
  }
  const video = await expectOnlyPlayer(page);
  await expect(video).toHaveAttribute("preload", "metadata");
  await expect(video).toHaveAttribute("src", new URL("film/clause-six.mp4", baseURL).pathname);
  await expect(video).toHaveAttribute("poster", new URL("film/poster.webp", baseURL).pathname);
  await expect(video).toHaveJSProperty("currentTime", 0);
  await checkPlayback(video);
});

test("opening the exported HTML directly keeps the player alone after hydration", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.goto("demo/index.html");
  const video = await expectOnlyPlayer(page);
  await checkPlayback(video);
  await expectOnlyPlayer(page);
  expect(errors).toEqual([]);
});

test("optional English captions match the film and follow a seek", async ({ page, baseURL }) => {
  await page.goto("demo/");
  const video = page.locator("video");
  const track = video.locator('track[kind="captions"][srclang="en"]');
  await expect(track).toHaveAttribute("src", new URL("film/clause-six.vtt", baseURL).pathname);
  await expect(track).toHaveAttribute("label", "English");
  await expect(track).toHaveJSProperty("default", false);
  const mode = () => track.evaluate((t: HTMLTrackElement) => t.track.mode);
  await expect.poll(mode).toBe("disabled");
  await track.evaluate((t: HTMLTrackElement) => (t.track.mode = "showing"));
  await expect(track).toHaveJSProperty("readyState", 2);
  const cues = await track.evaluate((t: HTMLTrackElement) =>
    Array.from(t.track.cues ?? [], (cue) => ({
      start: cue.startTime,
      end: cue.endTime,
      text: (cue as VTTCue).getCueAsHTML().textContent?.replace(/\s+/g, " ").trim(),
    })),
  );
  expect(cues.map((c) => c.text)).toEqual(
    readFilm().flatMap((chapter) => chapter.lines.map((line) => line.replace(/\s+/g, " "))),
  );
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(0);
  const duration = await video.evaluate((v: HTMLVideoElement) => v.duration);
  expect(Math.abs(cues.at(-1)!.end - duration)).toBeLessThanOrEqual(1 / 30);
  const cue = cues[Math.floor(cues.length / 2)];
  await video.evaluate(
    (v: HTMLVideoElement, time) => (v.currentTime = time),
    (cue.start + cue.end) / 2,
  );
  await expect
    .poll(() => track.evaluate((t: HTMLTrackElement) => t.track.activeCues?.[0]?.startTime))
    .toBe(cue.start);
  await track.evaluate((t: HTMLTrackElement) => (t.track.mode = "disabled"));
  await expect.poll(mode).toBe("disabled");
  await expectOnlyPlayer(page);
});

test("the uncropped video fills the available space without scrolling", async ({ page }) => {
  await page.goto("demo/");
  for (const [width, height] of [
    [1440, 720],
    [320, 568],
    [740, 360],
  ]) {
    await page.setViewportSize({ width, height });
    const video = await expectOnlyPlayer(page);
    await expect(video).toHaveCSS("object-fit", "contain");
    const box = (await video.boundingBox())!;
    expect(Math.abs(box.width - Math.min(width, (height * 16) / 9))).toBeLessThan(1);
    expect(Math.abs(box.height - (box.width * 9) / 16)).toBeLessThan(1);
    expect(Math.abs(box.x * 2 + box.width - width)).toBeLessThan(1);
    expect(Math.abs(box.y * 2 + box.height - height)).toBeLessThan(1);
    expect(
      await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
      ]),
    ).toEqual([width, height]);
  }
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })),
  ).toEqual([]);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });
  test("a tap reaches the inline player", async ({ page }) => {
    await page.goto("demo/");
    const video = await expectOnlyPlayer(page);
    await video.evaluate((v) =>
      v.addEventListener(
        "pointerdown",
        (e) => v.setAttribute("data-input", (e as PointerEvent).pointerType),
        { once: true },
      ),
    );
    await video.tap();
    await expect(video).toHaveAttribute("data-input", "touch");
    await checkPlayback(video);
    await expect(video).toBeInViewport({ ratio: 1 });
  });
});

test("a failed film leaves only a direct MP4 link", async ({ page, baseURL }) => {
  await page.route("**/film/clause-six.mp4", (route) => route.abort());
  await page.goto("demo/");
  const link = page.getByRole("link", { name: "Open the MP4" });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", new URL("film/clause-six.mp4", baseURL).pathname);
  await expect(page.locator("video")).toHaveCount(0);
  await expect(page.locator("body")).toHaveText("Open the MP4", { useInnerText: true });
});

test("a failed caption request leaves playback available", async ({ page }) => {
  await page.route("**/film/clause-six.vtt", (route) => route.abort());
  await page.goto("demo/");
  const track = page.locator("video track");
  await track.evaluate((t: HTMLTrackElement) => (t.track.mode = "showing"));
  await expect(track).toHaveJSProperty("readyState", 3);
  await checkPlayback(await expectOnlyPlayer(page));
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the exported player supports native playback and captions", async ({ page }) => {
    await page.goto("demo/");
    const video = await expectOnlyPlayer(page);
    await expect(video.locator('track[kind="captions"][srclang="en"]:not([default])')).toHaveCount(1);
    await checkPlayback(video);
  });
});
