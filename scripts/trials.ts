import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type RecordRow, lines, sha } from "./infer.ts";
import { inputsFor, publishedRows, trace, type Subset } from "./traces.ts";
import type { Trial, Label } from "./scoring.ts";
import { dateFromText } from "../src/reading/protocol.ts";

const read = (path: string) => readFileSync(path, "utf8");

// Checked against the first commit of each reference file. The model runner
// binds inputs independently and never imports these answers.
const references = {
  "stress/labels.jsonl": "44c296c185ce9eaca5186161dcd9eee548d73d4fd463284120964aac975c8748",
  "holdout/labels.jsonl": "ceddd6da6a7f584454e94229eac976552909260f55a8acf27d42ffc7bd5e4be7",
  "filing/labels.csv": "45b9eda94c4274fe7d037bc577fd7b510b37933cc8f2ceb1ea8a884d63cf3424",
  "dates/labels.csv": "65a8828adfeb0a174628830ae19ece97cc87db00558e2e76bfcbb9c297135067",
  "public/sample.json": "c21d694f02bb9124633a123bdb4f72170a6d1461d5da10687003bc352a6061b4",
  "chart/labels.jsonl": "3445d94f4c5bd4464649b7b7aa661a71e63d81a4b98038548d2c015023e7621b",
  "public/prompts.json": "7d9d9491ad159e70bb6bdb51f5c01bf9fea6bd257c453c36043812abe20cd851",
  "chart/prompts.json": "3da3966ce22e593dc54a3cdfcbf522e8ba132bd85bad57b84da13adc7438f277",
};

export function referenceFile(name: keyof typeof references, data = read(`evaluation/${name}`)) {
  if (sha(data) !== references[name]) throw Error(`Frozen reference mismatch: ${name}`);
  return data;
}

export function filingLabels(): Label[] {
  const [header, ...lines] = referenceFile("filing/labels.csv").trimEnd().split("\n");
  if (header !== "page,row,millions,year" || lines.length !== 22) throw Error("Missing filing labels");
  return lines.flatMap((line, index) => {
    const parts = line.split(",");
    const [page, row, amount, year] = parts;
    const expected = index < 3 ? index + 1 : index + 2;
    if (
      parts.length !== 4 ||
      Number(row) !== expected ||
      Number(page) !== (expected <= 10 ? 238 : expected <= 21 ? 239 : 240) ||
      !/^\d+\.\d{2}$/.test(amount) ||
      !/^20\d\d$/.test(year)
    )
      throw Error(`Invalid filing row ${row}`);
    const group = `filing-${row.padStart(2, "0")}`;
    const sourceId = `PDF p. ${page}, row ${row}`;
    return [
      { id: `${group}-value`, group, sourceId, answer: amount },
      { id: `${group}-completion`, group, sourceId, answer: year },
    ];
  });
}

export function dateLabels(): Label[] {
  const [header, ...rows] = referenceFile("dates/labels.csv").trimEnd().split("\n");
  if (header !== "page,completion" || rows.length !== 40) throw Error("Missing certificate dates");
  return rows.flatMap((row, i) => {
    const [page, answer, ...extra] = row.split(",");
    const expected = i + (i < 9 ? 1 : 2); // p. 10 continues on 11
    if (extra.length || page !== String(expected) || !answer || dateFromText(answer) !== answer)
      throw Error(`Invalid date on page ${page}`);
    const group = `goa-${page.padStart(2, "0")}`;
    return ["context", "detail"].map((variant) => ({
      id: `${group}-${variant}`,
      group,
      variant,
      sourceId: `PDF p. ${page}`,
      answer,
    }));
  });
}

/** Only the scorer loads labels. A local run is additionally checked against
 * its own reconstructed input manifest. Public replay needs no document bytes. */
export function trials(root: string, name: Subset): Trial[] {
  const rows =
    root === "evidence"
      ? publishedRows(name)
      : lines<RecordRow>(read(join(root, name, "predictions.jsonl")));
  const labels: Label[] =
    name === "public"
      ? JSON.parse(referenceFile("public/sample.json")).labels
      : name === "filing"
        ? filingLabels()
        : name === "dates"
          ? dateLabels()
          : lines<Label>(referenceFile(`${name}/labels.jsonl`));
  const hidden = name === "public" || name === "chart";
  const manifest = hidden ? null : inputsFor("evaluation", name);
  const hashes: Record<string, string> = hidden
    ? JSON.parse(referenceFile(`${name}/prompts.json`))
    : {};
  const source = root === "evidence" ? null : inputsFor(root, name);
  if (
    rows.length !== labels.length ||
    (source && source.length !== labels.length) ||
    (manifest && manifest.length !== labels.length) ||
    new Set(labels.map((l) => l.id)).size !== labels.length
  )
    throw Error(`Trace incomplete for ${name}`);
  return rows.map((r, i): Trial => {
    const label = labels[i];
    const task =
      name === "public"
        ? label.id.startsWith("fact-")
          ? "fact"
          : "number"
        : name === "chart"
          ? "chart"
          : name === "filing"
            ? i % 2 === 0
              ? "decimal"
              : "year"
            : name === "dates"
              ? "date"
              : "rupees";
    const previous = rows[i - 1]?.sha256;
    trace(
      r,
      manifest?.[i] ?? { id: label.id, task, sha256: label.group, promptHash: hashes[label.id] },
      previous,
    );
    if (r.id !== label.id || r.task !== task) throw Error("Label mismatch: " + r.id);
    if (source) trace(r, source[i], previous);
    return { ...r, label };
  });
}
