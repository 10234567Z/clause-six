import { assess, fieldGap, minMargin, type Pair, type Task } from "../reading/protocol";
import { Status } from "./Status";
import s from "./Readings.module.css";

const reasons = {
  agree: `Both readings agree and every token gap reaches ${minMargin}.`,
  disagree: "The readings disagree. Check the original before entering a value.",
  incomplete: "Only one reading can be used. Verify it against the original.",
  weak: `The readings agree, but at least one token gap is missing or below ${minMargin}.`,
  unreadable: "Neither answer supplies a complete, valid value. Use a clearer source.",
  direct: "One reading used.",
};
export function Readings({
  pair,
  task,
  conflict = false,
}: {
  pair: Pair;
  task: Task;
  conflict?: boolean;
}) {
  const verdict = assess(task, pair);
  return (
    <div className={s.readings}>
      <div className={s.explanation}>
        <Status kind={conflict ? "review" : verdict.status} />
        <p>
          {conflict
            ? "Both prompts agree, but the answer conflicts with the checked source. Linking this proposal is blocked."
            : verdict.reason === "agree" && !fieldGap(task)
              ? "Both readings give the same value. For this field the gap is shown for reference only."
              : reasons[verdict.reason]}
        </p>
      </div>
      <div className={s.answers}>
        {pair.map((read, i) => (
          <div key={i}>
            <span>Reading {i + 1}</span>
            <strong dir="auto">{read.text || "Empty answer"}</strong>
            <span>
              Min. gap {read.margin === null ? "—" : read.margin.toFixed(3)}
              {read.truncated ? " · cut off" : ""}
            </span>
          </div>
        ))}
      </div>
      <details>
        <summary>What does the gap measure?</summary>
        <p>
          Patram assigns scores to possible next tokens. We keep the smallest difference between the top
          two scores across the answer. A large gap can still accompany a wrong reading. Both prompts
          use the same model and pixels.
        </p>
        {pair.map((r, i) =>
          r.margins?.length ? (
            <p key={i}>
              Reading {i + 1} · {r.margins.map((m) => m.toFixed(3)).join(" / ")}
            </p>
          ) : null,
        )}
      </details>
    </div>
  );
}
