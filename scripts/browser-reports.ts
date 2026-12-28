import { readFileSync } from "node:fs";
import { notices } from "../src/records/case.ts";
import { sha } from "./infer.ts";
import { replayReport } from "./check-report.ts";

// Only these two reviewed, public-record exports may enter the static site.
// A valid report can still contain a personal filename or private work history.
const approved = {
  november: "ea56a43f473482f648008b03d9575c8407e92a3825e81752ace6ebb236c8f6dc",
  january: "01d7a342fd82eb5c8e1982460e9a312ce457541f15f951b807522cdc29fe99c8",
};

export function browserReports() {
  return notices.map((notice) => {
    const bytes = readFileSync(`evidence/browser/${notice}.json`);
    if (sha(bytes) !== approved[notice]) throw Error("Unexpected browser report");
    const text = bytes.toString("utf8");
    const { draft, observations } = replayReport(text);
    if (draft.notice !== notice) throw Error("Unexpected browser notice");
    const first = observations[0];
    if (
      observations.length !== 2 ||
      !("rgbSha256" in first) ||
      !observations.every(
        (row) =>
          row.source.citation?.record === "molvan" &&
          row.source.citation.region === 0 &&
          "rgbSha256" in row &&
          row.rgbSha256 === first.rgbSha256,
      )
    )
      throw Error("Expected one shared Molvan input");
    const seconds = observations.reduce((total, r) => total + ("seconds" in r ? r.seconds : 0), 0);
    return { notice, text, seconds, rgbSha256: first.rgbSha256 };
  });
}
