// Separable, half-pixel centred bilinear reduction. Widen the filter on downsampling
// and round the intermediate channels to match Pillow's 8-bit bilinear resize.
const edge = 378;
const precision = 2 ** 22;
function filters(input: number) {
  const scale = input / edge,
    radius = Math.max(1, scale);
  return Array.from({ length: edge }, (_, x) => {
    const center = (x + 0.5) * scale;
    const start = Math.max(0, Math.floor(center - radius + 0.5));
    const end = Math.min(input, Math.floor(center + radius + 0.5));
    const f = Array.from({ length: end - start }, (_, i) =>
      Math.max(0, 1 - Math.abs(i + start + 0.5 - center) / radius),
    );
    const total = f.reduce((a, b) => a + b);
    return { start, weights: f.map((w) => Math.round((w / total) * precision)) };
  });
}

export function resize(rgba: Uint8ClampedArray, width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width * height * 4 !== rgba.length ||
    width > 8192 ||
    height > 8192 ||
    width * height > 20_000_000
  )
    throw Error("Select a smaller section of the page");
  const horizontal = filters(width),
    vertical = filters(height);
  const mid = new Uint8ClampedArray(height * edge * 3);
  const out = new Uint8Array(edge * edge * 3);
  for (let row = 0; row < height; row++)
    for (let x = 0; x < edge; x++) {
      const { start, weights } = horizontal[x];
      for (let c = 0; c < 3; c++) {
        let v = precision / 2;
        for (let i = 0; i < weights.length; i++)
          v += weights[i] * rgba[(row * width + start + i) * 4 + c];
        mid[(row * edge + x) * 3 + c] = v >>> 22;
      }
    }
  for (let row = 0; row < edge; row++) {
    const { start, weights } = vertical[row];
    for (let x = 0; x < edge * 3; x++) {
      let v = precision / 2;
      for (let i = 0; i < weights.length; i++) v += weights[i] * mid[(i + start) * edge * 3 + x];
      out[row * edge * 3 + x] = Math.min(255, v >>> 22);
    }
  }
  return out;
}

export function patchify(rgb: Uint8Array, target: Float32Array) {
  if (rgb.length !== 378 * 378 * 3 || target.length !== rgb.length)
    throw Error("Expected one RGB tile");
  let cursor = 0;
  for (let i = 0; i < 27; i++)
    for (let j = 0; j < 27; j++)
      for (let y = 0; y < 14; y++) {
        const start = ((i * 14 + y) * 378 + j * 14) * 3;
        for (let k = 0; k < 42; k++) target[cursor++] = Math.fround(rgb[start + k] / 127.5) - 1;
      }
}
