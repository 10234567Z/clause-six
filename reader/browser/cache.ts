import { createSHA256 } from "hash-wasm";
import { files, repository, revision, totalBytes, type Source } from "./weights.ts";

type FileSpec = (typeof files)[number];
type Notice = (phase: "download" | "verify", done: number, total: number) => void;
type SyncFile = {
  getSize(): number;
  read(buffer: Uint8Array, where: { at: number }): number;
  write(buffer: Uint8Array, where: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
};
type WorkerFile = FileSystemFileHandle & { createSyncAccessHandle(): Promise<SyncFile> };
declare const FileReaderSync: { new (): { readAsArrayBuffer(blob: Blob): ArrayBuffer } };

const dir = `clause-six-${revision.slice(0, 12)}`;
const chunk = 4 * 1024 * 1024;
const range = 64 * 1024 * 1024;
export async function bytesOnDisk() {
  try {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(dir);
    let sum = 0;
    for (const entry of files) {
      try {
        const cached = await (await root.getFileHandle(entry.name)).getFile();
        sum += Math.min(entry.size, cached.size);
      } catch {
        /* No partial copy of this shard. */
      }
    }
    return sum;
  } catch {
    return 0;
  }
}
export async function clearDisk() {
  try {
    await (await navigator.storage.getDirectory()).removeEntry(dir, { recursive: true });
  } catch (err) {
    if (!(err instanceof Error && err.name === "NotFoundError")) throw err;
  }
}

// A stopped download can be resumed. Accept 200 only when the whole file is being sent from byte 0.
async function download(file: SyncFile, entry: FileSpec, before: number, notice: Notice) {
  if (file.getSize() > entry.size) file.truncate(0);
  let start = file.getSize(),
    retries = 0;
  const url = `https://huggingface.co/${repository}/resolve/${revision}/${entry.name}`;
  while (start < entry.size) {
    const initial = start;
    const end = Math.min(entry.size, start + range) - 1;
    try {
      const res = await fetch(url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: entry.size > range ? { Range: `bytes=${start}-${end}` } : {},
        cache: "no-store",
        signal: AbortSignal.timeout(240000),
      });
      if (res.status === 206) {
        const expected = `bytes ${start}-${end}/${entry.size}`;
        if (res.headers.get("Content-Range") !== expected) throw Error("Checkpoint range mismatch");
      } else if (res.status !== 200 || (start > 0 && entry.size > range)) {
        await res.body?.cancel();
        throw Error(`Model server returned HTTP ${res.status} for a byte range`);
      } else if (start > 0) {
        file.truncate(0);
        start = 0;
      }
      if (!res.body) throw Error("Empty model download");
      const stream = res.body.getReader();
      let previous = start;
      while (true) {
        const { value, done } = await stream.read();
        if (done) break;
        if (start + value.length > entry.size || file.write(value, { at: start }) !== value.length)
          throw Error("Could not save the Patram weights. Check available storage.");
        start += value.length;
        if (start - previous >= chunk || start === entry.size) {
          notice("download", before + start, totalBytes);
          previous = start;
        }
      }
      if (start === initial) throw Error("Checkpoint download stopped");
      file.flush();
      retries = 0;
    } catch (err) {
      if (++retries > 2 || (err instanceof DOMException && err.name === "QuotaExceededError"))
        throw err;
      start = file.getSize();
    }
  }
}

function fromDisk(handle: SyncFile): Source {
  return {
    read(target, at) {
      if (handle.read(target, { at }) !== target.length) throw Error("Local model read was incomplete");
    },
    close: () => handle.close(),
  };
}
function selectedFile(file: File): Source {
  const reader = new FileReaderSync();
  return {
    read(target, at) {
      const buffer = reader.readAsArrayBuffer(file.slice(at, at + target.length));
      if (buffer.byteLength !== target.length) throw Error("Selected weight file changed");
      target.set(new Uint8Array(buffer));
    },
    close() {
      /* File objects are released when the worker exits. */
    },
  };
}

async function verify(source: Source, entry: FileSpec, notice: Notice, before: number) {
  const hash = await createSHA256();
  hash.init();
  const buf = new Uint8Array(chunk);
  for (let offset = 0; offset < entry.size; offset += chunk) {
    const bytes = buf.subarray(0, Math.min(chunk, entry.size - offset));
    source.read(bytes, offset);
    hash.update(bytes);
    if (offset % (chunk * 8) === 0 || offset + bytes.length === entry.size)
      notice("verify", before + offset + bytes.length, totalBytes);
  }
  if (hash.digest("hex") !== entry.sha)
    throw Error(
      `SHA-256 mismatch in ${entry.name}. Remove the cached weights or select unmodified files.`,
    );
}

/** File mode does not require browser storage. In download mode the OPFS handles
 * remain exclusively locked through verification and every inference. */
export async function openWeights(notice: Notice, selected?: File[]) {
  const sources: Source[] = [];
  try {
    const root = selected
      ? null
      : await (await navigator.storage.getDirectory()).getDirectoryHandle(dir, { create: true });
    if (root) {
      const storage = await navigator.storage.estimate();
      const remaining = totalBytes - (await bytesOnDisk());
      if (storage.quota && storage.quota - (storage.usage ?? 0) < remaining)
        throw Error("Insufficient browser storage. Free 5 GB or select local model files.");
    }
    let before = 0;
    for (const entry of files) {
      if (root) {
        const handle = await (
          (await root.getFileHandle(entry.name, { create: true })) as WorkerFile
        ).createSyncAccessHandle();
        sources.push(fromDisk(handle));
        await download(handle, entry, before, notice);
      } else {
        const file = selected?.find((f) => f.name === entry.name && f.size === entry.size);
        if (!file) throw Error(`Missing or incomplete: ${entry.name}`);
        sources.push(selectedFile(file));
      }
      await verify(sources[sources.length - 1], entry, notice, before);
      before += entry.size;
    }
    return sources;
  } catch (err) {
    for (const source of sources) source.close();
    throw err;
  }
}
