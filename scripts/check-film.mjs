// Structural checks for the short, non-fragmented FFmpeg export. Never decode
// samples or include untrusted metadata values in release logs.
function check(ok, reason) {
  if (!ok) throw Error(`Film: ${reason}`);
}

// Ordinary 32-bit boxes only. Require each listed box once unless marked ?.
function boxes(bytes, schema) {
  const allowed = schema.split(" ");
  const result = Object.create(null);
  for (let i = 0; i < bytes.length;) {
    check(i + 8 <= bytes.length, "truncated MP4 box");
    const size = bytes.readUInt32BE(i);
    const type = bytes.toString("latin1", i + 4, i + 8);
    check(size >= 8 && i + size <= bytes.length, "invalid MP4 box size");
    check(allowed.includes(type) || allowed.includes(type + "?"), "unexpected MP4 box or metadata");
    const payload = bytes.subarray(i + 8, i + size);
    if (type === "trak") {
      result.trak ??= [];
      check(result.trak.length < 2, "extra track");
      result.trak.push(payload);
    } else {
      check(!result[type], "duplicate MP4 box");
      result[type] = payload;
    }
    i += size;
  }
  for (const name of allowed) if (!name.endsWith("?")) check(result[name], `missing ${name}`);
  return result;
}

function metadata(udta) {
  const { meta } = boxes(udta, "meta");
  const { hdlr, ilst } = boxes(meta.subarray(4), "hdlr ilst");
  check(hdlr.toString("latin1", 8) === "mdirappl" + "\0".repeat(9), "invalid metadata handler");
  const tags = boxes(ilst, "©too ©nam");
  const title = boxes(tags["©nam"], "data").data;
  check(
    title.readBigUInt64BE() === 0x100000000n &&
      title.subarray(8).equals(Buffer.from("Clause Six in practice · Narration: 11.ai")),
    "unexpected film title or missing narration credit",
  );
  const { data } = boxes(tags["©too"], "data");
  check(
    data.readBigUInt64BE() === 0x100000000n && /^Lavf\d+\.\d+\.\d+$/.test(data.toString("latin1", 8)),
    "unexpected encoder metadata",
  );
}

// mp4a alone can also designate non-AAC audio. Check the ES descriptor,
// DecoderConfig's MPEG-4 Audio object type and the AudioSpecificConfig.
function aac(esds) {
  let i = 4;
  function descriptor(tag) {
    check(esds[i++] === tag, "invalid AAC descriptor");
    let size = 0;
    for (let n = 0; n < 4; n++) {
      const byte = esds[i++];
      size = size * 128 + (byte & 127);
      if (!(byte & 128)) {
        check(size && i + size <= esds.length, "invalid AAC descriptor size");
        return size;
      }
    }
    check(false, "invalid AAC descriptor length");
  }
  check(descriptor(3) + i === esds.length, "invalid ES size");
  check(esds[i + 2] === 0, "unexpected AAC stream flags");
  i += 3;
  const configEnd = descriptor(4) + i;
  check(esds[i] === 0x40 && esds[i + 1] === 0x15, "expected MPEG-4 audio");
  i += 13;
  const size = descriptor(5);
  check(size >= 2 && size <= 5 && i + size === configEnd && esds[i] >> 3 === 2, "expected AAC-LC");
  i += size;
  check(descriptor(6) === 1 && esds[i] === 2 && i + 1 === esds.length, "unexpected AAC data");
}

function track(bytes, ticks, seconds, mediaStart, mediaEnd) {
  const { tkhd, mdia, edts } = boxes(bytes, "tkhd edts? mdia");
  check(tkhd.length === 84 && !tkhd[0] && tkhd.readUInt32BE(20) === ticks, "invalid track duration");
  let skip = 0;
  if (edts) {
    const { elst } = boxes(edts, "elst");
    check(
      elst.length === 20 &&
        !elst[0] &&
        elst.readUInt32BE(4) === 1 &&
        elst.readUInt32BE(8) === ticks &&
        elst.readInt32BE(12) >= 0 &&
        elst.readUInt32BE(16) === 65536,
      "unexpected edit list",
    );
    skip = elst.readInt32BE(12);
  }
  const { mdhd, hdlr, minf } = boxes(mdia, "mdhd hdlr minf");
  check(
    mdhd.length === 24 && !mdhd[0] && mdhd.readUInt32BE(12) && mdhd.readUInt32BE(16),
    "invalid media timing",
  );
  const kind = hdlr.toString("latin1", 8, 12);
  const video = kind === "vide";
  check(video || kind === "soun", "unexpected track");
  check(
    hdlr.toString("latin1", 12) === "\0".repeat(12) + (video ? "VideoHandler\0" : "SoundHandler\0"),
    "unexpected track metadata",
  );
  check(
    tkhd.readUInt32BE(76) === (video ? 1920 * 65536 : 0) &&
      tkhd.readUInt32BE(80) === (video ? 1080 * 65536 : 0),
    "invalid display dimensions",
  );

  const { dinf, stbl } = boxes(minf, `${video ? "vmhd" : "smhd"} dinf stbl`);
  const { dref } = boxes(dinf, "dref");
  check(
    dref.toString("hex") === "00000000000000010000000c75726c2000000001",
    "expected one local media reference",
  );
  const { stsd, stsz, stco, stts, stsc } = boxes(
    stbl,
    "stsd stts stss? ctts? stsc stsz stco sgpd? sbgp?",
  );
  for (const [table, stride] of [
    [stco, 4],
    [stts, 8],
    [stsc, 12],
  ]) {
    check(
      table.length > 8 && table.length === 8 + table.readUInt32BE(4) * stride,
      "invalid sample table",
    );
  }
  const count = stsz.readUInt32BE(8);
  check(count && stsz.length === 12 + (stsz.readUInt32BE(4) ? 0 : count * 4), "invalid sample sizes");
  // An intact movie header alone can conceal a shortened narration track.
  // Count the actual declared samples, allowing for FFmpeg's decoder priming.
  let samples = 0;
  let elapsed = 0;
  for (let i = 8; i < stts.length; i += 8) {
    const run = stts.readUInt32BE(i);
    const delta = stts.readUInt32BE(i + 4);
    check(run && delta, "invalid sample timing");
    samples += run;
    elapsed += run * delta;
  }
  check(samples === count && elapsed === mdhd.readUInt32BE(16), "inconsistent sample timing");
  // H.264 reorder delay is a presentation offset; AAC priming is trimmed.
  const presented = video ? elapsed : elapsed - skip;
  check(Math.abs(presented / mdhd.readUInt32BE(12) - seconds) <= 0.0011, "invalid media duration");
  for (let i = 8; i < stco.length; i += 4) {
    const offset = stco.readUInt32BE(i);
    check(offset >= mediaStart && offset < mediaEnd, "chunk outside media");
  }
  check(stsd.readBigUInt64BE() === 1n, "expected one sample description");
  const codec = video ? "avc1" : "mp4a";
  const entry = boxes(stsd.subarray(8), codec)[codec];
  check(entry.readUInt16BE(6) === 1, "invalid media reference");
  if (video) {
    check(entry.readUInt16BE(24) === 1920 && entry.readUInt16BE(26) === 1080, "expected 1920x1080");
    const name = entry.toString("latin1", 43, 43 + entry[42]);
    check(
      (!name || /^Lavc(?:\d+\.\d+\.\d+)? libx264$/.test(name)) &&
        entry.subarray(43 + entry[42], 74).every((b) => !b),
      "unexpected video encoder",
    );
    const { avcC, pasp, colr } = boxes(entry.subarray(78), "avcC pasp? btrt? colr? fiel?");
    if (colr)
      check(
        colr.length === 11 && colr.toString("latin1", 0, 4) === "nclx",
        "unexpected color metadata",
      );
    check(
      avcC.length >= 13 && avcC[0] === 1 && avcC[5] === 0xe1 && (avcC[8] & 31) === 7,
      "invalid H.264 configuration",
    );
    if (pasp)
      check(
        pasp.length === 8 && pasp.readUInt32BE() && pasp.readUInt32BE() === pasp.readUInt32BE(4),
        "expected square pixels",
      );
  } else {
    aac(boxes(entry.subarray(28), "esds btrt?").esds);
  }
  return kind;
}

export function checkFilm(mp4) {
  const { ftyp, moov, free, mdat } = boxes(mp4, "ftyp moov free? mdat");
  check(
    ftyp.byteOffset === mp4.byteOffset + 8 &&
      /^isom....(?:isom|iso2|avc1|mp41)+$/s.test(ftyp.toString("latin1")),
    "invalid MP4 brands",
  );
  check(
    !free?.length && mdat.length && moov.byteOffset < mdat.byteOffset,
    "expected fast start and nonempty media",
  );
  const { mvhd, trak, udta } = boxes(moov, "mvhd trak udta");
  metadata(udta);
  check(mvhd.length === 100 && !mvhd[0], "invalid movie header");
  const ticks = mvhd.readUInt32BE(16);
  const duration = ticks / mvhd.readUInt32BE(12);
  check(duration > 0 && duration <= 180, "expected duration in (0, 180] seconds");
  const start = mdat.byteOffset - mp4.byteOffset;
  const tracks = trak.map((t) => track(t, ticks, duration, start, start + mdat.length));
  check(new Set(tracks).size === 2, "expected one video and one audio track");
  return { duration, width: 1920, height: 1080 };
}

// Single-image, metadata-free WebP. Validate RIFF padding and coded dimensions.
export function checkPoster(webp) {
  check(
    webp.length >= 26 &&
      webp.toString("latin1", 0, 4) === "RIFF" &&
      webp.readUInt32LE(4) === webp.length - 8 &&
      webp.toString("latin1", 8, 12) === "WEBP",
    "invalid WebP",
  );
  const size = webp.readUInt32LE(16);
  check(
    20 + size + (size % 2) === webp.length && (!(size % 2) || !webp.at(-1)),
    "unexpected WebP chunks",
  );
  const type = webp.toString("latin1", 12, 16);
  let width, height;
  if (type === "VP8L") {
    check(size > 5 && webp[20] === 0x2f && webp[24] < 32, "invalid VP8L header");
    const bits = webp.readUInt32LE(21);
    width = (bits & 16383) + 1;
    height = ((bits >>> 14) & 16383) + 1;
  } else {
    check(
      type === "VP8 " && size > 10 && !(webp[20] & 1) && webp.readUIntBE(23, 3) === 0x9d012a,
      "invalid VP8 header",
    );
    width = webp.readUInt16LE(26) & 16383;
    height = webp.readUInt16LE(28) & 16383;
  }
  check(width === 1920 && height === 1080, "expected 1920x1080 poster");
  return { width, height };
}
