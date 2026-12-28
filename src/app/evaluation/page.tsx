import { existsSync, readFileSync } from "node:fs";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, FileCode2 } from "lucide-react";
import { replay } from "../../../scripts/analysis";
import { inputsFor, publishedLocations, subsets } from "../../../scripts/traces";
import { sha } from "../../../scripts/infer";
import { repository } from "@/site";
import { ReviewLink } from "@/ui/Header";
import { StressExample } from "./StressExample";
import { catalog, order } from "./catalog";
import { FieldExplorer, type FieldSet } from "./FieldExplorer";
import { Groups } from "./Groups";
import { Decisions } from "./Decisions";
import s from "./evaluation.module.css";

export const metadata = { title: "Evaluation and failures" };

function FirstFailure({ set, replication }: { set: FieldSet; replication: FieldSet }) {
  const manifest = inputsFor("evaluation", "stress");
  const archive = publishedLocations("stress");
  const samples = ["work-02-stress", "work-02-clean"].map((id) => {
    const line = manifest.findIndex((item) => item.id === id);
    const example = set.examples[line];
    if (example?.id !== id || sha(readFileSync(`public/stress/${id}.png`)) !== manifest[line].sha256)
      throw Error(`Stress image does not match the frozen record: ${id}`);
    return { example, line: archive[line].line };
  });
  const [direct, agree, , fixed] = set.scores;
  const followUp = replication.scores[1];
  return (
    <section className={s.failure} aria-label="Synthetic stress comparison">
      <StressExample samples={samples} />
      <p className={s.finding}>
        Across {direct.total} images of eight works, one prompt accepted{" "}
        <strong>
          {direct.accepted} amounts with {direct.errors} errors
        </strong>
        . Agreement accepted{" "}
        <strong>
          {agree.accepted} with {agree.errors} errors
        </strong>
        . Requiring a gap of 2 accepted {fixed.accepted}. We chose agreement for work values and years
        before testing {followUp.total} new works. There it accepted{" "}
        <strong>
          {followUp.accepted} with {followUp.errors} error
        </strong>{" "}
        and left {followUp.review + followUp.abstain} for a person.
      </p>
    </section>
  );
}

type Requests = ReturnType<typeof replay>["requests"];

function Method({ requests }: { requests: Requests }) {
  const { pairs, reused, firstMs, secondMs, totalMs } = requests;
  const seconds = (ms: number) =>
    (ms / 1000).toLocaleString("en-IN", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  return (
    <section className={s.method} id="reproduce" aria-labelledby="method-title">
      <div>
        <p className="kicker">Reproduce</p>
        <h2 id="method-title">Check every answer.</h2>
        <p>
          These are the first {pairs * 2} responses to {pairs} image–question pairs. The{" "}
          <Link href="/case/#readings">14 fields from the public case</Link> are separate. Each run used
          the same open 4-bit Patram 1.5 7B checkpoint, greedy decoding and a single 378 × 378 RGB
          selection.
        </p>
        <p>
          On a Ryzen 7 2700X with six Linux CPU threads, the recorded requests took{" "}
          <strong>{seconds(totalMs)} seconds</strong> in total: {seconds(firstMs)} for first prompts and{" "}
          {seconds(secondMs)} for second prompts. All second prompts and {reused} first prompts reused
          the previous image.
        </p>
        <p>
          We count each request once, excluding setup, scoring and reviewer time. Machine load affects
          timing. Browser rendering and arithmetic can change answers.
        </p>
        <p>
          <strong>Have your own document?</strong> Select a field in the{" "}
          <ReviewLink>review desk</ReviewLink> or{" "}
          <a href={`${repository}/blob/main/reader/README-native.md#read-one-tender-field`}>
            read one crop on Linux
          </a>
          . The Linux command returns a JSON decision and both raw answers without downloading a
          benchmark.
        </p>
        <div className={s.references}>
          {[
            ["Reader and checkpoint", "docs/model.md"],
            ["Original plan", "evaluation/PROTOCOL.md"],
            ["Follow-up", "evaluation/FOLLOWUP.md"],
            ["Matched budgets", "evaluation/MATCHED.md"],
          ].map(([label, url]) => (
            <a key={url} href={`${repository}/blob/main/${url}`}>
              {label} <ArrowUpRight size={15} />
            </a>
          ))}
        </div>
      </div>
      <div className={s.commands}>
        <h3>
          <FileCode2 size={21} /> From the repository root
        </h3>
        <p>
          Replay the saved responses offline with Node.js 24.14 or newer. The scorer checks the saved
          trace and recomputes results from the labels.
        </p>
        <code>npm run replay -- evidence stress</code>
        <p>
          Run the model on the original inputs. This downloads weights and data. Allow hours on x86-64
          Linux with AVX2, FMA and Python 3.14.
        </p>
        <code>npm run evaluate</code>
        <p>Revisit the handwritten amount above:</p>
        <code>npm run evaluate -- --spot work-02-stress stress</code>
        <p>
          <a
            className="textlink"
            href={`${repository}/tree/main/evaluation#compare-a-fresh-run-with-the-archive`}
          >
            Compare a fresh run with the archive <ArrowUpRight size={16} />
          </a>
        </p>
        <div className="actions">
          <a className="textlink" href={`${repository}/tree/main/evaluation`}>
            Setup and sampling <ArrowUpRight size={16} />
          </a>
          <a className="textlink" href={`${repository}/tree/main/evidence`}>
            Raw responses <ArrowUpRight size={16} />
          </a>
        </div>
      </div>
    </section>
  );
}

export default function EvaluationPage() {
  const report = replay(subsets.filter((scope) => existsSync(`evidence/${scope}/predictions.jsonl`)));
  const { tables, extra } = report;
  const sets: FieldSet[] = order.flatMap((id) => {
    const values = tables[id];
    if (!values) return [];
    const { title, description, study } = catalog[id];
    const rows = publishedLocations(study);
    const anchors = values.examples.map(({ id: key }) => {
      const first = rows.findIndex((r) => r.id === (id === "dateAcross" ? `${key}-context` : key));
      if (first < 0 || (id === "dateAcross" && rows[first + 1]?.id !== `${key}-detail`))
        throw Error(`Could not locate raw answers for ${key}`);
      return `#L${rows[first].line}${id === "dateAcross" ? `-L${rows[first + 1].line}` : ""}`;
    });
    return [{ id, title, description, anchors, ...values }];
  });
  return (
    <div className={`wrap ${s.page}`}>
      <header className="lead">
        <p className="kicker">Evaluation &nbsp;/&nbsp; Patram 1.5</p>
        <h1>
          Which errors <em>got through?</em>
        </h1>
        <p className="intro">
          A reader can avoid every error by sending everything to a person. We measured what it
          accepted, how often it was right and how much work went back to a reviewer.
        </p>
        <nav aria-label="Evaluation sections" className={s.references}>
          <a href="#fields">
            Field results <ArrowDown size={15} />
          </a>
          <a href="#samples">
            By sample <ArrowDown size={15} />
          </a>
          <a href="#decisions">
            Decision test <ArrowDown size={15} />
          </a>
          <a href="#reproduce">
            Reproduce <ArrowDown size={15} />
          </a>
        </nav>
      </header>
      <FirstFailure
        set={sets.find((item) => item.id === "rupees")!}
        replication={sets.find((item) => item.id === "holdout")!}
      />
      <section id="fields" aria-labelledby="fields-title">
        <div className={s.pair}>
          <div>
            <p className="kicker">Field results</p>
            <h2 id="fields-title">
              How much needs <em>review?</em>
            </h2>
          </div>
          <p>
            Accuracy counts correct, supported answers among automatic acceptances. A wrong or
            unsupported acceptance counts as one error. <strong>Manual share</strong> is the percentage
            flagged for review or abstention. A person still chooses whether to apply each accepted
            reading in the desk.
          </p>
        </div>
        <details className={s.rules}>
          <summary>How to read the rules and baselines</summary>
          <ol>
            <li>
              <b>Direct:</b> accept a complete, parseable answer from the first prompt. Otherwise
              abstain.
            </li>
            <li>
              <b>Agreement:</b> ask the same question a second way on the same pixels. The Goa
              comparison across crops instead uses the first prompt on each selection, with the
              paragraph alone as the direct baseline. Accept two complete answers that agree after
              normalization. Review disagreements or a single usable answer. Abstain if neither is
              usable.
            </li>
            <li>
              <b>Gap:</b> also require the difference between the two highest model scores to reach this
              minimum on every answer token, including punctuation. The gap is uncalibrated. Low scores
              go to review.
            </li>
            <li>
              <b>Same manual count:</b> keep as many valid first answers as the two-prompt rule
              accepted. Rank by minimum gap or take the expected errors under uniform sampling. The
              number kept is known retrospectively.
            </li>
          </ol>
          <p>
            The desk uses agreement for work values and completion years, and agreement plus gap 2 for
            tender terms and full dates. A person chooses whether to apply a proposal. Benchmarks also
            use gap 2. Every threshold is shown, including those with no coverage.
          </p>
        </details>
        <FieldExplorer sets={sets} />
      </section>
      <Groups report={report} />
      <Decisions rows={extra.decisions!} />
      <Method requests={report.requests} />
      <Link className="textlink" href="/case/#readings">
        Inspect the missing zero in a real tender <ArrowRight size={16} />
      </Link>
    </div>
  );
}
