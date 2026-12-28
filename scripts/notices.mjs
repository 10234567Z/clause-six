// Run from the project root after npm ci. All inputs are local.
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";

const text = async (path) => (await readFile(path, "utf8")).replace(/[ \t]+$/gm, "").trimEnd();
const modules = (path) => text(`node_modules/${path}`);
const sections = new Map();
function include(label, body) {
  if (!body.trim()) throw new Error(`Missing notice for ${label}`);
  if (!sections.has(body)) sections.set(body, []);
  sections.get(body).push(label);
}

include("Clause Six", await text("LICENSE"));
const { dependencies } = JSON.parse(await text("package.json"));
for (const name of [...Object.keys(dependencies), "@swc/helpers", "scheduler", "styled-jsx"].sort()) {
  const { version } = JSON.parse(await modules(`${name}/package.json`));
  const license = ["next", "styled-jsx"].includes(name) ? "license.md" : "LICENSE";
  const credit = name === "pdfjs-dist" ? " — Copyright 2024 Mozilla Foundation" : "";
  include(`${name} ${version}${credit}`, await modules(`${name}/${license}`));
}

const sha = await modules("hash-wasm/src/sha256.c");
const header = sha.match(/^\/\*[\s\S]*?\*\//)?.[0];
if (!header?.includes("Copyright")) throw new Error("Review hash-wasm SHA-256 attribution");
include("hash-wasm: embedded SHA-256 implementation", header);

const workerMap = JSON.parse(await modules("pdfjs-dist/build/pdf.worker.mjs.map"));
const decoder = workerMap.sources.findIndex((name) => name.endsWith("/external/brotli/decode.js"));
const brotli = workerMap.sourcesContent[decoder];
if (!brotli?.startsWith("/* Copyright 2017 Google Inc.") || !brotli.includes("Distributed under MIT"))
  throw new Error("Review the PDF.js Brotli decoder and license");
const mit = (await text("LICENSE")).split("\n\n").slice(2).join("\n\n");
include(
  "PDF.js: Brotli decoder — https://github.com/google/brotli/blob/master/LICENSE",
  `Copyright 2017 Google Inc. All Rights Reserved.
Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors.

${mit}`,
);

// Next also ships private copies of packages, including the App Router runtime.
for (const name of [
  "@babel/runtime",
  "buffer",
  "events",
  "path-browserify",
  "path-to-regexp",
  "process",
  "react",
  "react-dom",
  "react-is",
  "react-server-dom-webpack",
  "scheduler",
  "web-vitals",
  "web-vitals-attribution",
  "webpack",
]) {
  include(`Next.js: ${name}`, await modules(`next/dist/compiled/${name}/LICENSE`));
}
// The precompiled Buffer shim embeds two modules whose licenses are absent
// from next/dist/compiled/buffer/LICENSE. Keep both with the browser bundle.
include(
  "Next.js: buffer / base64-js — https://github.com/beatgammit/base64-js/blob/v1.5.1/LICENSE",
  `The MIT License (MIT)

Copyright (c) 2014 Jameson Little

${mit}`,
);
include(
  "Next.js: buffer / ieee754 — https://github.com/feross/ieee754/blob/v1.2.1/LICENSE",
  `Copyright 2008 Fair Oaks Labs, Inc.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`,
);
const polyfills = await modules("next/dist/build/polyfills/polyfill-nomodule.js");
if (!polyfills.includes("core-js/blob/v3.38.1/LICENSE")) {
  throw new Error("Review Next.js polyfill licenses");
}
include("Next.js: browser polyfills", await text("public/licenses/polyfills.txt"));

for (const dir of ["cmaps", "iccs", "standard_fonts", "wasm"]) {
  const path = `pdfjs-dist/${dir}`;
  const files = await readdir(`node_modules/${path}`);
  const licenses = files.filter((file) => file.startsWith("LICENSE")).sort();
  if (!licenses.length) throw new Error(`No licenses in ${path}`);
  for (const file of licenses) include(`${path}/${file}`, await modules(`${path}/${file}`));
}

const source = "liberation-sans-1.07.4-source.tar.gz";
const fonts = "node_modules/pdfjs-dist/standard_fonts";
for (const face of ["Regular", "Bold", "Italic", "BoldItalic"]) {
  const font = await readFile(`${fonts}/LiberationSans-${face}.ttf`);
  if (!font.includes("Version 1.07.4")) throw new Error("Review Liberation Sans version");
}
const digest = createHash("sha256")
  .update(await readFile(`public/licenses/${source}`))
  .digest("hex");
if (digest !== "771d8b86522c3a78e32db0b77152e10826e9e980365fa90ddf5abdd7175867bd") {
  throw new Error("Review Liberation Sans source archive");
}

const intro = `Clause Six | Browser software and font notices

PDF.js Liberation Sans 1.07.4 font source (in this directory):
${source}
With FontForge installed, unpack and run in the extracted directory:
fontforge -script scripts/fontexport.pe -ttf src/LiberationSans-*.sfd

Separately downloaded model and tokenizer (Apache License 2.0):
https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/tree/9e18547c423aee9832f3c183c054848e1b052dc0

Patram1.5-7B
Copyright 2026 BharatGen Technology Foundation

Built by BharatGen, backed by the Department of Science and Technology and the
IndiaAI Mission (MeitY), Government of India.

BharatGen is a trademark of BharatGen Technology Foundation.
Naming what you build: https://bharatgen.com/licence/#names`;

const blocks = Array.from(sections, ([body, labels]) => `${labels.join("\n")}\n\n${body}`);
await writeFile("public/licenses/notices.txt", [intro, ...blocks].join("\n\n--------\n\n") + "\n");
