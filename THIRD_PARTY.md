# Clause Six: sources and licenses

The [MIT license](LICENSE) covers Clause Six’s original code, including the
freestanding [CPU kernels](reader/browser/kernels.c) compiled to `simd.wasm`
and `fused.wasm`. Third-party materials retain their own terms.

## Browser distribution

Publish [the notices](public/licenses/notices.txt) and the rest of
`public/licenses/` alongside the app. Run `node scripts/notices.mjs` from the
repository root after `npm ci` to regenerate the text offline. The script
groups identical notices and reads installed versions and license files.
Review the selected Next.js runtime components and [polyfill notices](public/licenses/polyfills.txt)
when updating dependencies.

- Next.js, React, React DOM, Scheduler and styled-jsx use MIT terms. The
  notices include Next’s bundled React runtime, webpack, browser shims,
  Web Vitals and SWC helpers. The Buffer shim bundles base64-js (MIT)
  and ieee754 (BSD-3-Clause). Lucide includes ISC icons and MIT-licensed
  Feather derivatives. The reader worker and document fingerprint fallback
  use hash-wasm (MIT); the notices include the separate permission statement
  for its SHA-256 implementation.
- Fontsource supplies Hanken Grotesk, Newsreader and IBM Plex Mono under
  SIL OFL 1.1. Keep each family’s copyright and license with the fonts.
  “Plex” is a reserved font name.
- PDF.js (Mozilla Foundation, Apache 2.0) includes a separate worker.
  Preserve the license files copied with `pdf/{cmaps,iccs,standard_fonts,wasm}`
  for Adobe CMaps, ICC profiles, Foxit and Liberation fonts, JBIG2, OpenJPEG,
  qcms, QuickJS and the PDF.js wrappers. The notices include Google’s
  [MIT-licensed Brotli decoder](https://github.com/google/brotli/blob/master/LICENSE)
  bundled in the worker.
- The four PDF.js **Liberation Sans 1.07.4** fonts carry GPLv2 with the
  exceptions in `LICENSE_LIBERATION`. The exception for embedding in documents
  does not replace the terms for distributing the font files. Keep the
  [font source and build scripts](public/licenses/liberation-sans-1.07.4-source.tar.gz)
  available with the binaries. This archive contains the unmodified files from
  [the 1.07.4 upstream source tarball mirrored by Debian](https://deb.debian.org/debian/pool/main/f/fonts-liberation/fonts-liberation_1.07.4.orig.tar.gz)
  (original SHA-256 `ad98b7498dc2992f7f0868f79b65ce4a720a3acdb63ab3f1f1cb6881117a5406`),
  omitting unrelated `.sfd` faces. With FontForge installed, run
  `fontforge -script scripts/fontexport.pe -ttf src/LiberationSans-*.sfd`
  in the extracted directory.

## Track 3 reader

Both the [native](reader/native/fetch.py) and [browser](reader/browser/weights.ts)
implementations use the same open-weight checkpoint:
[marutichintan’s MLX 4-bit quantization](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/tree/9e18547c423aee9832f3c183c054848e1b052dc0)
of [BharatGen’s Patram1.5-7B](https://huggingface.co/bharatgenai/Patram1.5-7B/tree/02bef1fe7f87ee19288aacca852a7314567e3d96).
The original repository gates access. The readers fetch the tokenizer and
weights directly from the public quantized release. Neither the site nor this
repository distributes those files. The release preserves the
[Apache 2.0 license](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/blob/9e18547c423aee9832f3c183c054848e1b052dc0/LICENSE)
and [NOTICE](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/blob/9e18547c423aee9832f3c183c054848e1b052dc0/NOTICE):

> Patram1.5-7B
>
> Copyright 2026 BharatGen Technology Foundation
>
> Built by BharatGen, backed by the Department of Science and Technology and the
> IndiaAI Mission (MeitY), Government of India.
>
> BharatGen is a trademark of BharatGen Technology Foundation.
>
> Naming what you build: https://bharatgen.com/licence/#names

Clause Six is independent. See the [native reader notes](reader/README-native.md)
for implementation references, including Transformers’ YaRN conventions, and
separately installed dependencies. Evaluation also installs DuckDB and
pypdfium2 with PDFium; their wheels carry separate licenses and notices.

## Records and evaluation

- **Public case.** The [source register](src/records/sources.json) cites the
  Krishna Buildspace draft red herring prospectus dated 30 December 2025
  and two BARC Tarapur tenders. The case publishes factual values, calculations
  and references. The original PDFs and page images remain with their
  publishers. Public access does not establish a redistribution license.
- **Goa electricity works.** The [completion date study](evaluation/dates/README.md)
  uses factual dates and page coordinates from the Goa Legislative Assembly’s
  scanned record bundle. The builder downloads the original from the issuer
  for local preparation. The repository and site exclude scans and crops.
- **TableVQA-Bench.** Yoonsik Kim, Moonbin Yim and Ka Yeon Song (2024),
  [TableVQA-Bench](https://arxiv.org/abs/2404.19205). The
  [pinned dataset card](https://huggingface.co/datasets/terryoo/TableVQA-Bench/blob/17e291af2b1cbc9340509a0412a6f1c05b0a76b5/README.md)
  declares [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  The [72-item manifest](evaluation/public/sample.json) selects and reorders
  VTabFact and VWTQ_SYN labels, retaining source IDs and adding IDs and checksums.
  Questions, table contents and images are prepared privately. See the
  [sampling notes](evaluation/public/README.md).
- **Underlying sources.** The [TabFact repository](https://github.com/wenhuchen/Table-Fact-Checking/blob/master/LICENSE)
  carries MIT terms (Copyright © 2019 wenhu chen).
  [WikiTableQuestions](https://github.com/ppasupat/WikiTableQuestions/blob/master/LICENSE)
  by Panupong Pasupat and Percy Liang uses
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Respect ShareAlike for adaptations of covered material and check the
  underlying Wikipedia content before republishing tables or examples.
  The benchmark card alone cannot clear those rights. The VWTQ_SYN portion of
  the selected label manifest is shared under CC BY-SA 4.0 to the extent
  it adapts covered material. The original [TabFact site](https://tabfact.github.io/about.html)
  states CC BY 4.0 for the dataset; its repository licence covers code.
- **ChartQA.** Masry et al. (2022), [ChartQA](https://doi.org/10.18653/v1/2022.findings-acl.177).
  The pinned test split declares GPL-3.0. See the [selection and credits](evaluation/chart/README.md).
  No chart images or questions are included.
- **Synthetic stress set.** The [fictional examples](evaluation/stress/README.md)
  use separately downloaded fonts from Google Fonts:
  [Lato](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/lato/OFL.txt),
  [Bitter](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/bitter/OFL.txt)
  and [Kalam](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/kalam/OFL.txt)
  (SIL OFL 1.1). The generator pins the font files; the repository omits them.

## Film and brief

[Clause Six in practice · Narration: 11.ai](https://10234567z.github.io/clause-six/demo/)
uses the desk’s own controls, original illustrations, factual transcriptions
and labelled synthetic stress examples. The wait for inference is shortened;
the film shows the measured time. The linked [brief](public/clause-six.pdf)
uses the same sources and fonts. The code license does not grant rights to
reuse the narration, the issuer documents or other third-party materials.
