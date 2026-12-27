import assert from "node:assert/strict";
import test from "node:test";
import { parseFilmVtt } from "../../src/app/demo/film.ts";

const first = "NOTE Chapter: A\n\n00:00.000 --> 00:01.000\nOne";
const second = "NOTE Chapter: B\n\n00:01.000 --> 00:02.000\nTwo";

function parse(...blocks: string[]) {
  return parseFilmVtt(["WEBVTT", ...blocks].join("\n\n"));
}

test("groups adjacent cues, accepts optional IDs and decodes escapes once", () => {
  const source = [
    "WEBVTT",
    first,
    "cue-2\n00:01.000 --> 00:01.250\n&lt;Two&gt;\n&amp; &amp;lt;",
    "NOTE Chapter: B",
    "00:00:01.250 --> 00:03:00.000\nThree",
  ].join("\n\n");
  assert.deepEqual(parseFilmVtt(source.replaceAll("\n", "\r\n")), [
    { title: "A", start: 0, lines: ["One", "<Two> & &lt;"] },
    { title: "B", start: 1.25, lines: ["Three"] },
  ]);
});

test("requires a header and at least two titled chapters with cues", () => {
  assert.throws(() => parseFilmVtt(first), /WEBVTT/);
  assert.throws(() => parse(first), /at least two/);
  assert.throws(() => parse(first.replace(": A", ": \t"), second), /title/);
  assert.throws(() => parse(first.split("\n\n")[1], second), /before the first cue/);
  assert.throws(() => parse(first, "NOTE Chapter: C", second), /at least one cue/);
  assert.throws(() => parse(first, second, "NOTE Chapter: C"), /at least one cue/);
  assert.throws(() => parse(first, second.replace("\n\n", "\n")), /separate/);
});

test("rejects empty, reversed, unordered and overlapping intervals", () => {
  for (const start of ["00:02.000", "00:02.001", "00:00.999", "00:00.000"]) {
    assert.throws(() => parse(first, second.replace("00:01.000", start)), /order/);
  }
  assert.throws(() => parse(second, first), /order/);
  assert.throws(() => parse(first, "00:00.500 --> 00:00.750\nA", second), /overlap/);
});

test("requires WebVTT timestamps within three minutes", () => {
  for (const end of ["0:02.000", "00:60.000", "00:02,000", "00:02.00", "-00:02.000"]) {
    assert.throws(() => parse(first, second.replace("00:02.000", end)), /timestamp/);
  }
  assert.throws(() => parse(first, second.replace("00:02.000", "03:00.001")), /180 seconds/);
});

test("chapter times keep the millisecond boundary after the first minute", () => {
  const chapters = parse(first, "NOTE Chapter: B", "01:01.029 --> 01:02.000\nTwo");
  assert.equal(chapters[1].start, 61.029);
});

test("the first and last captions match the released film", () => {
  const vtt = ["WEBVTT", first, second].join("\n\n");
  for (const duration of [1.999, 2, 2.001]) assert.equal(parseFilmVtt(vtt, duration).length, 2);
  for (const duration of [NaN, 0, 1.96, 2.04, 181]) assert.throws(() => parseFilmVtt(vtt, duration));
  assert.throws(() => parseFilmVtt(vtt.replace("00:00.000", "00:00.300"), 2), /span the film/);
});

test("requires nonempty plain caption text", () => {
  for (const text of ["", " \t", "\u200b", "&nbsp;", "<b>A</b>", "-->", "&bad;"]) {
    assert.throws(() => parse(first, second.replace("Two", text)), /plain caption/);
  }
});
