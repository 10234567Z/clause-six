import { build } from "esbuild";
import { mkdir, cp, copyFile } from "node:fs/promises";

await import("./notices.mjs");
await mkdir("public/cpu", { recursive: true });
await build({
  entryPoints: ["reader/browser/worker.ts"],
  outfile: "public/cpu/read.js",
  platform: "browser",
  bundle: true,
  format: "iife",
  target: "es2022",
  minify: true,
  legalComments: "inline",
});
const pdf = "node_modules/pdfjs-dist";
await mkdir("public/pdf", { recursive: true });
await copyFile(`${pdf}/build/pdf.worker.min.mjs`, "public/pdf/pdf.worker.min.mjs");
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  await cp(`${pdf}/${dir}`, `public/pdf/${dir}`, { recursive: true });
}
