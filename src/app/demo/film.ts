import { readFileSync, statSync } from "node:fs";

type Chapter = { title: string; start: number; lines: string[] };

function invalid(reason: string): never {
  throw new Error(`public/film/clause-six.vtt: ${reason}`);
}

const visibleText = /[^\s\p{Cc}\p{Cf}]/u;

function seconds(time: string) {
  const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(time);
  if (!match) invalid(`Invalid timestamp: ${time}`);
  const whole = Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return (whole * 1000 + Number(match[4])) / 1000;
}

export function readFilm() {
  for (const name of ["clause-six.mp4", "poster.webp", "clause-six.vtt"]) {
    const path = `public/film/${name}`;
    const file = statSync(path, { throwIfNoEntry: false });
    if (!file?.isFile() || !file.size)
      throw new Error(`Cannot export /demo/: missing or empty ${path}`);
  }

  return parseFilmVtt(readFileSync("public/film/clause-six.vtt", "utf8"));
}

// Each NOTE Chapter: … block introduces the plain-text cues up to the next chapter.
export function parseFilmVtt(source: string, duration?: number): Chapter[] {
  const [header, ...blocks] = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trimEnd()
    .split(/\n(?:[ \t]*\n)+/);
  if (header !== "WEBVTT") invalid("Expected WEBVTT followed by a blank line.");

  const chapters: Chapter[] = [];
  let title: string | undefined;
  let previousEnd = 0;
  for (const block of blocks) {
    const marker = /^NOTE Chapter:([^\n]*)$/.exec(block);
    if (marker) {
      if (title) invalid("Each chapter needs at least one cue.");
      title = marker[1].trim();
      if (!visibleText.test(title) || title.includes("-->"))
        invalid("Expected a nonempty chapter title.");
      continue;
    }
    if (/^NOTE(?:\s|$)/.test(block)) invalid("Expected a separate NOTE Chapter: title block.");
    const lines = block.split("\n");
    if (!lines[0].includes("-->")) lines.shift(); // Optional cue identifier
    const timing = /^(\S+)[ \t]+-->[ \t]+(\S+)[ \t]*$/.exec(lines.shift() ?? "");
    if (!timing) invalid(`Expected a chapter or cue: ${block}`);
    const start = seconds(timing[1]);
    const end = seconds(timing[2]);
    if (end > 180) invalid(`Cue exceeds 180 seconds at ${timing[2]}.`);
    if (end <= start || start < previousEnd)
      invalid(`Check cue order, overlap and duration at ${timing[1]}.`);
    previousEnd = end;
    if (title) {
      chapters.push({ title, start, lines: [] });
      title = undefined;
    }
    const chapter = chapters.at(-1);
    if (!chapter) invalid("Add a NOTE Chapter: title block before the first cue.");
    const text = lines.join(" ").replaceAll("&nbsp;", "\u00a0").trim();
    if (!visibleText.test(text) || /<|-->|&(?!(?:lt|gt|amp);)/.test(text))
      invalid(`Expected plain caption text at ${timing[1]}.`);
    chapter.lines.push(text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
  }
  if (title) invalid("Each chapter needs at least one cue.");
  if (chapters.length < 2) invalid("Expected at least two chapters.");
  if (duration !== undefined) {
    if (!Number.isFinite(duration) || duration <= 0 || duration > 180)
      invalid("Expected a film of up to 180 seconds.");
    if (chapters[0].start !== 0 || Math.abs(previousEnd - duration) > 1 / 30)
      invalid("Captions must span the film to within one frame.");
  }
  return chapters;
}
