/** Engine support for a WebAssembly opcode doesn't guarantee the compiler and
 * CPU executed the intended arithmetic. Test actual outputs before downloading
 * weights. The checks exercise vectorized lanes and a full vision head. */
export function checkKernel(instance: WebAssembly.Instance) {
  const { memory, __heap_base, gelu, attend, norm } = instance.exports as {
    memory: WebAssembly.Memory;
    __heap_base: WebAssembly.Global;
    gelu: (ptr: number, size: number) => void;
    attend: (...args: number[]) => void;
    norm: (...args: number[]) => void;
  };
  const p = Number(__heap_base.value);
  const d = 72,
    n = 729;
  const required = p + 4 * (2 + 2 * n) * d;
  if (memory.buffer.byteLength < required)
    memory.grow(Math.ceil((required - memory.buffer.byteLength) / 65536));
  const x = new Float32Array(memory.buffer, p);
  x.fill(1, 0, 16);
  gelu(p, 16);
  if (!x.subarray(0, 16).every((v) => Math.abs(v - 0.841192) < 1e-5)) return false;
  const weight = new Uint16Array(memory.buffer, p + 128, 16);
  weight.fill(0x3f80, 0, 8); // BF16 1
  weight.fill(0x4000, 8); // BF16 2
  x.set([1, 3, 1, 3, 1, 3, 1, 3]);
  norm(p, p, 1, 8, p + 128, p + 144);
  if (!x.subarray(0, 8).every((v, i) => Math.abs(v - (i % 2 ? 3 : 1)) < 1e-5)) return false;
  // Attention must preserve a constant value independently of score spread.
  x.fill(0, 0, (2 + n) * d);
  x[d] = Math.sqrt(d);
  x[3 * d] = x[7 * d] = -1;
  x.fill(1, (2 + n) * d, (2 + 2 * n) * d);
  attend(p, p + 4 * d, p + 8 * d, p + 4 * (2 + n) * d, 1, n, 1, d, 0);
  return x.subarray(0, d).every((v) => Math.abs(v - 1) < 1e-5);
}

export async function openKernel() {
  for (const kernel of ["fused", "simd"]) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(`./${kernel}.wasm`, { signal: controller.signal });
      if (!response.ok) continue;
      const bytes = await response.arrayBuffer();
      if (!WebAssembly.validate(bytes)) continue;
      const { instance } = await WebAssembly.instantiate(bytes);
      if (checkKernel(instance)) return { kernel, instance };
    } catch {
      // An unavailable or incompatible relaxed kernel can use standard SIMD.
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }
  throw Error(
    "The reader could not verify its calculations. Reload in a current desktop browser with WebAssembly SIMD.",
  );
}
