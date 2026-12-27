type Size = { width: number; height: number };

// Bound work even for files filled with tiny metadata segments. The browser
// still validates the compressed pixels; we only inspect the container headers.
const maxSegments = 4096;

function fourCC(data: DataView, at: number) {
  return String.fromCharCode(
    data.getUint8(at),
    data.getUint8(at + 1),
    data.getUint8(at + 2),
    data.getUint8(at + 3),
  );
}

function png(data: DataView): Size | undefined {
  if (data.getUint32(8) !== 13 || fourCC(data, 12) !== "IHDR") return;
  const width = data.getUint32(16);
  const height = data.getUint32(20);
  let offset = 33;
  for (let i = 0; i < maxSegments; i++) {
    const length = data.getUint32(offset);
    const tag = fourCC(data, offset + 4);
    offset += length + 12;
    if (offset > data.byteLength) return;
    if (tag === "IDAT") return { width, height };
    if (tag === "acTL" || tag === "IHDR" || tag === "IEND") return;
  }
}

function jpeg(data: DataView): Size | undefined {
  let offset = 2;
  for (let i = 0; i < maxSegments; i++) {
    if (data.getUint8(offset++) !== 0xff) return;
    const marker = data.getUint8(offset);
    if (marker === 0xff) continue; // Fill byte
    offset++;
    const length = data.getUint16(offset);
    if (length < 2 || offset + length > data.byteLength) return;
    // Baseline, extended sequential and progressive 8-bit frames.
    if (marker >= 0xc0 && marker <= 0xc2) {
      const components = data.getUint8(offset + 7);
      if (
        data.getUint8(offset + 2) !== 8 ||
        ![1, 3, 4].includes(components) ||
        length !== 8 + 3 * components
      )
        return;
      return { width: data.getUint16(offset + 5), height: data.getUint16(offset + 3) };
    }
    // Skip only length-prefixed tables, comments and APP metadata. Never
    // search entropy-coded data or an embedded thumbnail for a frame marker.
    if (!(marker >= 0xe0 && marker <= 0xef) && ![0xc4, 0xdb, 0xdd, 0xfe].includes(marker)) return;
    offset += length;
  }
}

function webp(data: DataView): Size | undefined {
  if (data.getUint32(4, true) + 8 !== data.byteLength) return;
  let canvas: Size | undefined;
  let offset = 12;
  for (let i = 0; i < maxSegments; i++) {
    const tag = fourCC(data, offset);
    const length = data.getUint32(offset + 4, true);
    const start = offset + 8;
    offset = start + length + (length & 1);
    if (offset > data.byteLength) return;
    if (tag === "VP8X") {
      if (i !== 0 || length !== 10 || data.getUint8(start) & 2) return; // Animation
      const uint24 = (at: number) => data.getUint16(at, true) + data.getUint8(at + 2) * 65536;
      canvas = { width: uint24(start + 4) + 1, height: uint24(start + 7) + 1 };
      continue;
    }
    let size: Size;
    if (tag === "VP8 ") {
      // VP8 key frame
      if (
        length < 10 ||
        data.getUint8(start) & 1 ||
        (data.getUint32(start + 2) & 0xffffff) !== 0x9d012a
      )
        return;
      size = {
        width: data.getUint16(start + 6, true) & 0x3fff,
        height: data.getUint16(start + 8, true) & 0x3fff,
      };
    } else if (tag === "VP8L") {
      if (length < 5 || data.getUint8(start) !== 0x2f) return;
      const bits = data.getUint32(start + 1, true);
      if (bits >>> 29) return;
      size = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    } else {
      if (!canvas || tag === "ANIM" || tag === "ANMF") return;
      continue;
    }
    if (canvas && (canvas.width !== size.width || canvas.height !== size.height)) return;
    return size;
  }
}

function parser(data: DataView) {
  if (data.byteLength >= 8 && data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a)
    return png;
  if (data.byteLength >= 3 && data.getUint16(0) === 0xffd8 && data.getUint8(2) === 0xff) return jpeg;
  if (data.byteLength >= 12 && fourCC(data, 0) === "RIFF" && fourCC(data, 8) === "WEBP") return webp;
}

// Keep damaged images distinct from files that may be PDFs.
export function imageSize(bytes: Uint8Array): Size | "invalid" | undefined {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read = parser(data);
  if (!read) return;
  try {
    const size = read(data);
    if (size?.width && size.height) return size;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error; // Truncated header
  }
  return "invalid";
}
