// Source: BharatGen Patram 1.5 7B at 02bef1fe7f87ee19288aacca852a7314567e3d96.
// MLX affine 4-bit checkpoint; same hashes as the release manifest pinned in reader/native/fetch.py.
export const revision = "9e18547c423aee9832f3c183c054848e1b052dc0";
export const repository = "marutichintan/Patram1.5-7B-mlx-4bit";
export const files = [
  {
    name: "tokenizer.json",
    size: 7139097,
    sha: "66a2ca893023286be67ffec59c9c565e16a8479253822efbd1838cf29795885a",
  },
  {
    name: "model-00001-of-00003.safetensors",
    size: 1504522537,
    sha: "a9ba235f49cd8a09f671c5629e1bb68cfbc75a8763ef7da4870039945c898265",
  },
  {
    name: "model-00002-of-00003.safetensors",
    size: 1508633195,
    sha: "80ae7a37f07772c67b8e4d32d69e586fca37661446fb18ca3f2958a4ad367fd3",
  },
  {
    name: "model-00003-of-00003.safetensors",
    size: 1534851715,
    sha: "d3dcd4fbefcfdc9910cc716dadeba83b8eb68bbd7279de6ce4be1693fdf0fb5e",
  },
] as const;
export const totalBytes = files.reduce((n, f) => n + f.size, 0);

/** Synchronous positioned reads from a worker-owned file handle or a local Node descriptor.
 * Weights stay on disk. Only a single projection (at most 51 MB) is resident at a time. */
export interface Source {
  read(buf: Uint8Array, position: number): void;
  close(): void;
}

type Tensor = {
  source: Source;
  position: number;
  type: "U32" | "BF16";
  rows: number;
  width: number;
};
export class Weights {
  private tensors = new Map<string, Tensor>();
  constructor(sources: Source[]) {
    if (sources.length !== 3) throw Error("All three weight files are required");
    for (const [index, source] of sources.entries()) {
      const len = new Uint8Array(8);
      source.read(len, 0);
      const count = Number(new DataView(len.buffer).getBigUint64(0, true));
      if (count < 1 || count > 1024 * 1024) throw Error("Invalid tensor header");
      const data = new Uint8Array(count);
      source.read(data, 8);
      const header = JSON.parse(new TextDecoder().decode(data));
      delete header.__metadata__;
      for (const name of Object.keys(header)) {
        const {
          dtype,
          shape,
          data_offsets: [start, end],
        } = header[name];
        const [rows, width = 1] = shape;
        if (
          this.tensors.has(name) ||
          !["U32", "BF16"].includes(dtype) ||
          shape.length > 2 ||
          !Number.isSafeInteger(rows) ||
          !Number.isSafeInteger(width) ||
          start < 0 ||
          end + count + 8 > files[index + 1].size ||
          end - start !== rows * width * (dtype === "U32" ? 4 : 2)
        )
          throw Error(`Unexpected weight layout: ${name}`);
        this.tensors.set(name, { source, position: 8 + count + start, type: dtype, rows, width });
      }
    }
    if (this.tensors.size !== 1198) throw Error("Incomplete Patram checkpoint");
  }

  has(key: string) {
    return this.tensors.has(key);
  }
  load(
    heap: Uint8Array,
    ptr: number,
    key: string,
    type: Tensor["type"],
    width: number,
    rows: number,
    offset = 0,
  ) {
    const t = this.tensors.get(key);
    const stride = width * (type === "U32" ? 4 : 2);
    if (
      !t ||
      t.type !== type ||
      t.width !== width ||
      offset < 0 ||
      offset + rows > t.rows ||
      ptr < 0 ||
      ptr + stride * rows > heap.length
    )
      throw Error(`Unexpected dimensions for ${key}`);
    t.source.read(heap.subarray(ptr, ptr + stride * rows), t.position + offset * stride);
    return ptr;
  }
}
