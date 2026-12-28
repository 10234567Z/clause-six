import assert from "node:assert/strict";
import test from "node:test";
import { checkFilm, checkPoster } from "../../scripts/check-film.mjs";

const hex = (s: string) => Buffer.from(s, "hex");
const text = (s: string) => Buffer.from(s, "latin1");
const zeros = (size: number) => Buffer.alloc(size);
function u32(value: number) {
  const bytes = zeros(4);
  bytes.writeUInt32BE(value);
  return bytes;
}
function box(type: string, ...parts: Buffer[]) {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(8 + body.length), text(type), body]);
}

// Synthetic container headers only; no encoded media or filesystem fixtures.
function track(video: boolean, ticks: number) {
  const tkhd = zeros(84);
  tkhd.writeUInt32BE(ticks, 20);
  const entry = zeros(video ? 78 : 28);
  entry[7] = 1;
  if (video) {
    tkhd.writeUInt16BE(1920, 76);
    tkhd.writeUInt16BE(1080, 80);
    entry.writeUInt16BE(1920, 24);
    entry.writeUInt16BE(1080, 26);
    entry[42] = entry.write("Lavc61.3.100 libx264", 43);
  }
  const sample = video
    ? box("avc1", entry, box("avcC", hex("01640028ffe10002676401000268ee")))
    : box(
        "mp4a",
        entry,
        box(
          "esds",
          zeros(4),
          hex("038080802500020004808080174015"),
          zeros(11),
          hex("0580808005119056e500068080800102"),
        ),
      );
  const stbl = box(
    "stbl",
    box("stsd", zeros(4), u32(1), sample),
    box("stts", zeros(4), u32(1), u32(1), u32(ticks)),
    box("stsc", zeros(4), u32(1), u32(1), u32(1), u32(1)),
    box("stsz", zeros(4), u32(1), u32(1)),
    box("stco", zeros(4), u32(1), u32(1)),
  );
  const dinf = box("dinf", box("dref", zeros(4), u32(1), box("url ", u32(1))));
  const minf = box("minf", video ? box("vmhd", zeros(12)) : box("smhd", zeros(8)), dinf, stbl);
  const mdhd = box("mdhd", zeros(12), u32(1000), u32(ticks), zeros(4));
  const handler = box(
    "hdlr",
    zeros(8),
    text(video ? "vide" : "soun"),
    zeros(12),
    text(video ? "VideoHandler\0" : "SoundHandler\0"),
  );
  return box("trak", box("tkhd", tkhd), box("mdia", mdhd, handler, minf));
}

function film(ticks = 12345, streams = [true, false], fast = true) {
  const ftyp = box("ftyp", text("isom"), u32(512), text("isomiso2avc1mp41"));
  const mvhd = box("mvhd", zeros(12), u32(1000), u32(ticks), zeros(80));
  const encoder = box("©too", box("data", u32(1), zeros(4), text("Lavf61.1.100")));
  const title = box(
    "©nam",
    box("data", u32(1), zeros(4), Buffer.from("Clause Six in practice · Narration: 11.ai")),
  );
  const meta = box(
    "meta",
    zeros(4),
    box("hdlr", zeros(8), text("mdirappl"), zeros(9)),
    box("ilst", title, encoder),
  );
  const moov = box("moov", mvhd, ...streams.map((v) => track(v, ticks)), box("udta", meta));
  const mdat = box("mdat", zeros(streams.length));
  const bytes = Buffer.concat(fast ? [ftyp, moov, box("free"), mdat] : [ftyp, mdat, moov]);
  let offset = bytes.indexOf("mdat") + 4;
  for (let i = bytes.indexOf("stco"); i >= 0; i = bytes.indexOf("stco", i + 4))
    bytes.writeUInt32BE(offset++, i + 12);
  return bytes;
}

test("FFmpeg fast start, encoder tags and duration in seconds", () => {
  assert.deepEqual(checkFilm(film()), { width: 1920, height: 1080, duration: 12.345 });
  assert.equal(checkFilm(film(180000, [false, true])).duration, 180);
  for (const ticks of [0, 180001]) assert.throws(() => checkFilm(film(ticks)), /duration/);
  assert.throws(() => checkFilm(film(1000, undefined, false)), /fast start/);
  for (const streams of [[true], [false, false], [true, false, true]])
    assert.throws(() => checkFilm(film(1000, streams)), /track/);
});

test("both tracks must span the film, including the narration in the final chapter", () => {
  for (const at of ["indexOf", "lastIndexOf"] as const) {
    const bytes = film();
    bytes.writeUInt32BE(5000, bytes[at]("tkhd") + 24);
    assert.throws(() => checkFilm(bytes), /duration/);
    const short = film();
    short.writeUInt32BE(5000, short[at]("stts") + 16);
    assert.throws(() => checkFilm(short), /timing/);
    short.writeUInt32BE(5000, short[at]("mdhd") + 20);
    assert.throws(() => checkFilm(short), /duration/);
  }
});

test("reject metadata, external references, incorrect coding and broken fields", () => {
  for (const [key, offset, replacement] of [
    ["©too", 0, "©nam"],
    ["©nam", 0, "©cmt"],
    ["11.ai", 0, "other"],
    ["udta", 0, "free"],
    ["Lavf", 0, "/home/"],
    ["VideoHandler", 0, "C:\\work\\"],
    ["Lavc", 0, "../"],
    ["url ", 7, "\0"],
    ["vide", 0, "text"],
    ["stsd", 8, "\0\0\0\x02"],
    ["stco", 12, "\0\0\0\0"],
    ["stts", 8, "\0\0\0\0"],
    ["avc1", 0, "hvc1"],
    ["mp4a", 0, "ac-3"],
    ["esds", 21, "\x6b"],
    ["esds", 39, "\x28"],
    ["avcC", 4, "\0"],
    ["avc1", 28, "\0"],
    ["tkhd", 80, "\0"],
    ["mvhd", 16, "\0\0\0\0"],
    ["moov", -4, "\0\0\0\x07"],
    ["stbl", -4, "\xff\xff\xff\xff"],
    ["mdhd", 0, "free"],
  ] as const) {
    const bytes = film();
    const index = bytes.indexOf(text(key), 32);
    assert.ok(index >= 0, key);
    bytes.write(replacement, index + offset, "latin1");
    assert.throws(() => checkFilm(bytes), Error, `${key}+${offset}`);
  }
  assert.throws(() => checkFilm(film().subarray(0, -1)), /size/);
  assert.throws(() => checkFilm(Buffer.concat([film(), box("uuid", text("/tmp/name"))])), /unexpected/);
});

test("single 1920 × 1080 lossy and lossless WebP posters, no extra metadata", () => {
  const lossy = Buffer.concat([
    text("RIFF"),
    hex("18000000"),
    text("WEBPVP8 "),
    hex("0b0000001000009d012a0002" + "20010000"),
  ]);
  const lossless = Buffer.concat([
    text("RIFF"),
    hex("12000000"),
    text("WEBPVP8L"),
    hex("060000002f0000000000"),
  ]);
  lossy.writeUInt16LE(1920, 26);
  lossy.writeUInt16LE(1080, 28);
  lossless.writeUInt32LE(1919 + (1079 << 14), 21);
  for (const poster of [lossy, lossless]) {
    assert.deepEqual(checkPoster(poster), { width: 1920, height: 1080 });
    assert.throws(() => checkPoster(poster.subarray(0, -1)), /WebP/);
    const extra = Buffer.concat([poster, text("EXIF"), zeros(4)]);
    extra.writeUInt32LE(extra.length - 8, 4);
    assert.throws(() => checkPoster(extra), /chunks/);
  }
  lossy.writeUInt16LE(1280, 26);
  lossy.writeUInt16LE(720, 28);
  assert.throws(() => checkPoster(lossy), /1920x1080/);
  lossless[20] = 0;
  assert.throws(() => checkPoster(lossless), /VP8L/);
});
