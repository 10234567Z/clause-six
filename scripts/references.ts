import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export function sha(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

// Checked against the first commit of each reference file. Only scoring
// reads labels; input verification reads the two prompt registers.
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

export function referenceFile(
  name: keyof typeof references,
  data = readFileSync(`evaluation/${name}`, "utf8"),
) {
  if (sha(data) !== references[name]) throw Error(`Frozen reference mismatch: ${name}`);
  return data;
}
