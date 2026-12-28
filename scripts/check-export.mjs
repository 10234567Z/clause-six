import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Script } from "node:vm";
import { checkFilm, checkPoster } from "./check-film.mjs";
import { replay } from "./analysis.ts";
import { parseFilmVtt } from "../src/app/demo/film.ts";

const root = join(import.meta.dirname, "..");
const out = join(root, "out");
const base = new URL("https://10234567z.github.io/clause-six/");
const errors = new Set();
const files = new Set();
const ids = new Map();
const links = [];
const read = (file) => readFileSync(join(out, file));
const wasmModules = (text) => text.match(/AGFzbQE[A-Za-z0-9+/=]+/g) ?? [];
const [sha256, ...others] = wasmModules(
  readFileSync(join(root, "node_modules/hash-wasm/dist/sha256.umd.min.js"), "utf8"),
);
if (!sha256 || others.length || !WebAssembly.validate(Buffer.from(sha256, "base64")))
  throw Error("Check the installed hash-wasm SHA-256 module");

// Only ship known public files, Next output and the installed PDF.js runtime.
// In particular, copying a private directory into public/ must fail this check.
const required = new Set([
  "index.html",
  "case/index.html",
  "review/index.html",
  "report/index.html",
  "evaluation/index.html",
  "mark.svg",
  "works.svg",
  "stress/work-02-clean.png",
  "stress/work-02-stress.png",
  "licenses/notices.txt",
  "licenses/polyfills.txt",
  "licenses/liberation-sans-1.07.4-source.tar.gz",
  "cpu/read.js",
  "cpu/simd.wasm",
  "cpu/fused.wasm",
]);
if (existsSync(join(root, "src/app/demo/page.tsx"))) {
  required.add("demo/index.html").add("clause-six.pdf");
  required.add("film/clause-six.mp4").add("film/clause-six.vtt").add("film/poster.webp");
}
const pdf = join(root, "node_modules/pdfjs-dist");
const runtime = new Map([["pdf/pdf.worker.min.mjs", join(pdf, "build/pdf.worker.min.mjs")]]);
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  for (const name of readdirSync(join(pdf, dir))) {
    runtime.set(`pdf/${dir}/${name}`, join(pdf, dir, name));
  }
}

const nextPage =
  /^(?:(?:case|review|report|evaluation|demo|404|_not-found)\/)?(?:index\.html|index\.txt|__next\.[\w.-]+\.txt)$|^404\.html$/;
const bundle = /^_next\/static\/[\w./-]+\.(?:js|css|woff2)$/;
const sensitive =
  /(?:^|[./_-])(?:private|credentials?|secrets?|records|tokenizer|safetensors|gguf|onnx|pdf)(?:[./_-]|$)/i;
for (const entry of readdirSync(out, { recursive: true, withFileTypes: true })) {
  if (entry.isDirectory()) continue;
  const path = join(entry.parentPath, entry.name);
  const file = path.slice(out.length + 1);
  if (file === ".nojekyll" && entry.isFile() && !statSync(path).size) continue;
  if (!entry.isFile() || !statSync(path).size) {
    errors.add(`Empty or non-regular file: ${file}`);
    continue;
  }
  if (
    !required.has(file) &&
    !runtime.has(file) &&
    (sensitive.test(file) || (!nextPage.test(file) && !bundle.test(file)))
  ) {
    errors.add(`Unexpected export (check for private data): ${file}`);
    continue;
  }
  files.add(file);
  if (runtime.has(file) && !read(file).equals(readFileSync(runtime.get(file)))) {
    errors.add(`Does not match installed PDF.js: ${file}`);
  }
  if (file.endsWith(".wasm") && !WebAssembly.validate(read(file))) {
    errors.add(`Invalid WebAssembly: ${file}`);
  }
  if (file === "cpu/read.js") {
    const js = read(file).toString();
    try {
      if (!js.trim()) throw Error("blank");
      new Script(js); // Parse the worker without executing it.
    } catch {
      errors.add(`Invalid JavaScript worker: ${file}`);
    }
  }
  if (/\.(?:js|html|txt|css)$/.test(file)) {
    const text = read(file).toString();
    if (file.endsWith(".js") && wasmModules(text).some((module) => module !== sha256)) {
      errors.add(`Review additional embedded Wasm and its notices in ${file}`);
    }
    if (file === "licenses/notices.txt") {
      for (const [component, credit] of [
        ["PDF.js Brotli decoder", "Copyright 2017 Google Inc."],
        ["base64-js", "Copyright (c) 2014 Jameson Little"],
        ["ieee754", "Copyright 2008 Fair Oaks Labs, Inc."],
      ]) {
        if (!text.includes(credit)) errors.add(`Missing the ${component} notice`);
      }
    }
    if (
      /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|(?:github_pat_|gh[pousr]_|hf_)[\w-]{30,}|AKIA[A-Z0-9]{16}/.test(
        text,
      )
    ) {
      errors.add(`Possible embedded credential: ${file}`);
    }
    if (file.endsWith(".html")) {
      // Drop serialized React data but keep the opening script tag's src.
      const html = text.replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, "<script$1>");
      ids.set(file, new Set(Array.from(html.matchAll(/\sid=["']([^"']+)["']/gi), (m) => m[1])));
      for (const [, url] of html.matchAll(/\s(?:href|src|poster)=["']([^"']*)["']/gi))
        links.push([file, url]);
    } else if (file.endsWith(".css")) {
      for (const [, url] of text.matchAll(/url\(["']?([^"')]+)["']?\)/gi)) {
        if (!url.startsWith("#")) links.push([file, url]);
      }
    }
  }
}
for (const file of [...required, ...runtime.keys()]) {
  if (!files.has(file)) errors.add(`Missing required file: ${file}`);
}
// The explorer mounts one answer at a time. Check every linked fragment
// against the recomputed fields and rules for that exact table.
const { tables } = replay();
const answers = new Set();
for (const [id, { examples, scores }] of Object.entries(tables))
  for (const { gate } of scores)
    for (const field of examples) answers.add(`#answer/${id}/${gate}/${encodeURIComponent(field.id)}`);
if (required.has("demo/index.html") && !errors.size) {
  for (const file of [
    "film/clause-six.mp4",
    "film/clause-six.vtt",
    "film/poster.webp",
    "clause-six.pdf",
  ]) {
    if (!read(file).equals(readFileSync(join(root, "public", file)))) {
      errors.add(`Export differs from the reviewed file: ${file}`);
    }
  }
  const { duration } = checkFilm(read("film/clause-six.mp4"));
  checkPoster(read("film/poster.webp"));
  const captions = new TextDecoder("utf8", { fatal: true }).decode(read("film/clause-six.vtt"));
  parseFilmVtt(captions, duration);
}

function checkLink(from, raw) {
  try {
    const url = new URL(raw.replaceAll("&amp;", "&"), new URL(from.replace(/index\.html$/, ""), base));
    if (url.origin !== base.origin) return;
    const path = decodeURIComponent(url.pathname);
    if (!path.startsWith(base.pathname)) return errors.add(`${from}: outside ${base.pathname}: ${raw}`);
    const file = path.slice(base.pathname.length) + (path.endsWith("/") ? "index.html" : "");
    if (!files.has(file)) {
      if (!required.has(file)) errors.add(`${from}: missing target ${raw}`);
    } else if (file === "evaluation/index.html" && url.hash.startsWith("#answer/")) {
      if (!answers.has(url.hash)) errors.add(`${from}: missing answer ${raw}`);
    } else if (url.hash && ids.has(file) && !ids.get(file).has(decodeURIComponent(url.hash.slice(1)))) {
      errors.add(`${from}: missing anchor ${raw}`);
    }
  } catch {
    errors.add(`${from}: invalid URL ${raw}`);
  }
}

for (const [file, url] of links) checkLink(file, url);
for (const anchor of ["november", "january", "calendar", "readings", "sources"]) {
  checkLink("index.html", `case/#${anchor}`);
}

if (errors.size) {
  console.error([...errors].join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Checked ${ids.size} HTML pages and ${files.size} files under ${base.pathname}`);
}
