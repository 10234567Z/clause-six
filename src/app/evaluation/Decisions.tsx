import type { decisionStudy } from "../../../scripts/scoring";
import { percent, rule } from "./catalog";
import s from "./evaluation.module.css";

type Rows = ReturnType<typeof decisionStudy>;
export function Decisions({ rows }: { rows: Rows }) {
  const [direct, agreement, fixed, stopped, exploratory] = rows;
  return (
    <section id="decisions" className={s.decisions} aria-labelledby="decisions-heading">
      <div className={s.pair}>
        <div>
          <p className="kicker">Decision test &nbsp;/&nbsp; Synthetic works</p>
          <h2 id="decisions-heading">
            What changed the <em>result?</em>
          </h2>
        </div>
        <p>
          Take every group of one, two or three works within each condition. Supply verified completion
          dates and the January amount rules. That gives{" "}
          <strong>{direct.total} related calculations on eight works</strong>. Each group reuses the
          original readings. All {direct.errors} direct errors include the same damaged amount.
        </p>
      </div>
      <div className={s.scroll} tabIndex={0} role="region" aria-label="Experience value outcomes">
        <table>
          <caption className="sr">
            Automatic decisions, manual work and supported decisions after simulated source checks
          </caption>
          <thead>
            <tr>
              {[
                "Field rule",
                "Inspect",
                "Automatic",
                "Errors",
                "Accuracy",
                "Manual files",
                "Field checks",
                "Correct after",
              ].map((t) => (
                <th scope="col" key={t}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.gate}-${r.targeted}`} data-exploratory={r === exploratory}>
                <th scope="row">
                  {rule(r.gate)}
                  {r === exploratory && " *"}
                </th>
                <td>{r.targeted ? "Until settled" : "All open"}</td>
                <td>{r.accepted}</td>
                <td>{r.errors}</td>
                <td>{percent(r.accuracy)}</td>
                <td>
                  {r.review + r.abstain} ({percent(r.manualShare)})
                </td>
                <td>{r.checks}</td>
                <td>
                  {r.afterSupportedCorrect} / {r.total}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={s.foot}>
        * Retrospective analysis on the same eight works. A dash means no automatic decisions. Every
        requested check reveals the correct original. The direct rule made {direct.errors} errors in{" "}
        {direct.accepted} automatic decisions. After checking the open fields,{" "}
        {direct.total - direct.afterSupportedCorrect} of all {direct.total} decisions were wrong: the
        original {direct.errors} plus {direct.total - direct.afterSupportedCorrect - direct.errors} more
        in files that also contained an incorrect accepted amount.
      </p>
      <div className={s.explain}>
        <article>
          <h3>When can a reviewer stop?</h3>
          <p>
            Leave a declined amount open across all positive rupees. Stop as soon as every possible
            value gives the same answer. With agreement, this settled{" "}
            {exploratory.accepted - agreement.accepted} extra files automatically. With gap 2, no amount
            passed the reader, so every file needed at least one check.
          </p>
        </article>
        <article>
          <h3>Order matters.</h3>
          <p>
            At gap 2, checking every open field took {fixed.checks} simulated inspections. Stopping
            early took {stopped.checks} in ID order, {stopped.reversedChecks} in reverse and{" "}
            {stopped.randomChecks} on average over all orders. With agreement those counts were{" "}
            {agreement.checks}, {exploratory.checks}, {exploratory.reversedChecks} and{" "}
            {exploratory.randomChecks}.
          </p>
          <p>
            Work 01 happened to come first. It alone cleared ₹48 lakh, settling every group that
            included it after one check. Averaged over all orders, stopping early at gap 2 saved{" "}
            {fixed.checks - stopped.randomChecks!} of {fixed.checks} checks (
            {percent(1 - stopped.randomChecks! / fixed.checks)}). We did not measure staff time.
          </p>
        </article>
      </div>
    </section>
  );
}
