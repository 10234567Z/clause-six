import { questions, type Field } from "../desk/draft.ts";
import records from "./sources.json" with { type: "json" };

export type RecordId = keyof typeof records;
export type Selection = { record: RecordId; region: number };
export const recordIds = Object.keys(records) as RecordId[];
export const identify = (sha256: string) => recordIds.find((id) => records[id].sha256 === sha256);
export const registeredArea = ({ record, region }: Selection) => records[record].regions[region];
export const citationScale = 1.6;
export function fieldFor(task: string, question: string): Field {
  const match = (Object.keys(questions) as Field[]).find(
    (id) => questions[id].task === task && questions[id].question === question,
  );
  if (!match) throw Error("Unregistered field question");
  return match;
}
export function fieldsFor(region: Selection) {
  return registeredArea(region).questions.map(([, task, question]) => fieldFor(task, question));
}
