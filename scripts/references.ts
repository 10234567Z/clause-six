import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export function sha(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

export const frozen = {
  chart: "317291c038f7647c9a44c73926a6db8a8196fadccbeea0c4a8b484c0c24fdc2e",
  public: "c18859e47046370c4a1edf26beaf2b9930809f8e87b9ed829c8f2f9e34b9cb99",
  stress: "4f4ab804dbc1452c9d6021d0411f5d9f8b46bede5a92060c0f08c0da4813aab8",
  records: "d6a1ce1f4b1c2874e62b524310097863745791bd83da232d5c91c755b03eaeec",
  filing: "69cb2b9b466c9b07cd92702e9da8a44cc9fe0ca4d013846a2dae93ec33c13e3a",
  holdout: "3dba1a5478a1327a871a96640c55eec31808206e1286393405a7abb2eeddb664",
  dates: "e65ea72397f334c4c4f80e0d1e957da5a4b7b2bd29dc515e8f590683989c9c1d",
};

// SHA-256 of JSON.stringify(rows.map(({id, promptHash}) => [id, promptHash])).
// Added after inference and checked against archived traces, except dates:
// derived from its frozen inputs and protocol while inference was underway.
export const promptDigests = {
  stress: "0705090c314e94a5429f918331fbf77a55e2c090a21336d15b716a11e39566b7",
  records: "8d438e30e2bad3814b9516c4f0f37b5a892a6178bde79af9b07125ba913796bb",
  filing: "f1c65f18aa3cf6e39a74d65e3066d049353f4c1812efcf52eb2b978fe7db400f",
  holdout: "26744cd1009684ca2da72469a7356df2f11183877256ad6d1801d9bfcb1e22c8",
  dates: "73407daaadf79711c6dda8c60c0e7ec51a9bbbdc2d93b64535b195905f2cc791",
};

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
