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

async function storageRoot() {
  if (!navigator.storage?.getDirectory)
    throw Error("Browser storage is unavailable. Use HTTPS or localhost, or select local files.");
  return navigator.storage.getDirectory();
}

// Access denied and I/O errors do not establish that a file is absent.
function absent(err: unknown) {
  return err instanceof DOMException && err.name === "NotFoundError";
}

async function directory(root: FileSystemDirectoryHandle) {
  try {
    return await root.getDirectoryHandle(dir);
  } catch (err) {
    if (!absent(err)) throw err;
    return null;
  }
}

export async function bytesOnDisk() {
  const root = await directory(await storageRoot());
  if (!root) return 0;
  let sum = 0;
  for (const entry of files) {
    try {
      const cached = await (await root.getFileHandle(entry.name)).getFile();
      if (cached.size > entry.size)
        throw Error("A cached Patram file is too large. Remove the cache before downloading again.");
      sum += cached.size;
    } catch (err) {
      if (!absent(err)) throw err;
    }
  }
  return sum;
}
export async function clearDisk() {
  const root = await storageRoot();
  try {
    await root.removeEntry(dir, { recursive: true });
  } catch (err) {
    if (!absent(err)) throw err;
  }
  if (await directory(root))
    throw Error("Could not confirm cache removal. Close other Clause Six readers and retry.");
}

// Resume shards by range. The small tokenizer is always fetched whole.
async function download(file: SyncFile, entry: FileSpec, before: number, notice: Notice) {
  if (file.getSize() > entry.size) file.truncate(0);
  let start = file.getSize(),
    retries = 0;
  const url = `https://huggingface.co/${repository}/resolve/${revision}/${entry.name}`;
  while (start < entry.size) {
    const end = Math.min(entry.size, start + range) - 1;
    const controller = new AbortController();
    const abort = () => controller.abort();
    // Allow slow transfers, but bound both stalls and trickling responses.
    const deadline = setTimeout(abort, 60 * 60 * 1000);
    let idle = setTimeout(abort, 90000);
    try {
      const res = await fetch(url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: entry.size > range ? { Range: `bytes=${start}-${end}` } : {},
        cache: "no-store",
        signal: controller.signal,
      });
      if (res.status === 206) {
        const expected = `bytes ${start}-${end}/${entry.size}`;
        if (res.headers.get("Content-Range") !== expected) throw Error("Checkpoint range mismatch");
      } else if (res.status !== 200) {
        throw Error(`Model server returned HTTP ${res.status} for a byte range`);
      } else if (entry.size > range) {
        throw Error("The server ignored the byte range. Retry later or select local files.");
      }
      if (!res.body) throw Error("Empty model download");
      const stream = res.body.getReader();
      const limit = res.status === 206 ? end + 1 : entry.size;
      let position = res.status === 206 ? start : 0;
      let previous = start;
      while (true) {
        const { value, done } = await stream.read();
        if (done) break;
        if (!value.length) continue;
        clearTimeout(idle);
        idle = setTimeout(abort, 90000);
        if (position + value.length > limit) throw Error("Checkpoint response too large");
        // Keep the saved tokenizer prefix even if the new response fails early.
        const bytes = value.subarray(Math.max(0, start - position));
        position += value.length;
        if (!bytes.length) continue;
        if (file.write(bytes, { at: start }) !== bytes.length)
          throw Error("Could not save the Patram weights. Check available storage.");
        start += bytes.length;
        if (start - previous >= chunk || start === entry.size) {
          notice("download", before + start, totalBytes);
          previous = start;
        }
      }
      if (position !== limit) throw Error("Checkpoint download stopped early");
      file.flush();
      retries = 0;
    } catch (err) {
      const timedOut = controller.signal.aborted;
      controller.abort();
      if (err instanceof DOMException && err.name === "QuotaExceededError") throw err;
      start = file.getSize();
      if (++retries > 2 || start === entry.size) {
        if (timedOut) throw Error("Model download timed out. Check your connection and resume.");
        if (err instanceof TypeError)
          throw Error("Model download failed. Check your connection and retry, or select local files.");
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * retries));
    } finally {
      clearTimeout(idle);
      clearTimeout(deadline);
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

async function verify(source: Source, entry: FileSpec, notice: Notice, before: number, local: boolean) {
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
  if (hash.digest("hex") !== entry.sha) {
    const fix = local
      ? "Select the four unmodified local files together."
      : "Remove the cached weights and download again, or select local files.";
    throw Error(`SHA-256 mismatch in ${entry.name}. ${fix}`);
  }
}

const incomplete =
  "The cached model is missing or incomplete. Choose a download to restore it, or select local files.";

/** File mode does not require browser storage. In download mode the OPFS handles
 * remain exclusively locked through verification and every inference. Only a
 * download action authorizes fetching weights, even if another tab removed them. */
export async function openWeights(notice: Notice, selected?: File[], allowDownload = false) {
  const sources: Source[] = [];
  try {
    if (selected && typeof FileReaderSync === "undefined")
      throw Error("This browser cannot read selected model files. Try a current desktop browser.");
    const root = selected
      ? null
      : await (await storageRoot()).getDirectoryHandle(dir, { create: allowDownload });
    if (root && allowDownload) {
      const storage = await navigator.storage.estimate?.().catch(() => null);
      const remaining = totalBytes - (await bytesOnDisk());
      if (
        remaining > 0 &&
        storage?.quota !== undefined &&
        storage.quota - (storage.usage ?? 0) < remaining
      )
        throw Error("Insufficient browser storage. Free 5 GB or select local model files.");
    }
    let before = 0;
    for (const entry of files) {
      if (root) {
        const file = (await root.getFileHandle(entry.name, { create: allowDownload })) as WorkerFile;
        if (!file.createSyncAccessHandle)
          throw Error(
            "This browser cannot store the model for synchronous access. Select local files.",
          );
        const handle = await file.createSyncAccessHandle().catch((err) => {
          if (err instanceof DOMException && err.name === "NoModificationAllowedError")
            throw Error("The model files are locked. Close other Clause Six readers and retry.");
          throw err;
        });
        sources.push(fromDisk(handle));
        if (allowDownload) await download(handle, entry, before, notice);
        else if (handle.getSize() !== entry.size) throw Error(incomplete);
      } else {
        const file = selected?.find((f) => f.name === entry.name && f.size === entry.size);
        if (!file) throw Error(`Missing or incomplete: ${entry.name}`);
        sources.push(selectedFile(file));
      }
      await verify(sources[sources.length - 1], entry, notice, before, !!selected);
      before += entry.size;
    }
    return sources;
  } catch (err) {
    for (const source of sources) source.close();
    if (!selected && !allowDownload && absent(err)) throw Error(incomplete);
    throw err;
  }
}
