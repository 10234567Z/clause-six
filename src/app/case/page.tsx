import { ReviewLink } from "@/ui/Header";
import { ArrowDown, ArrowRight, ArrowUpRight, FileText, MapPin } from "lucide-react";
import { evaluate } from "@/domain/index";
import {
  baseAmount,
  comparison,
  dateGap,
  deadlines,
  notices,
  requirement,
  type Notice,
} from "@/records/case";
import sources from "@/records/sources.json";
import { Calendar } from "@/records/Calendar";
import { Recorded } from "@/records/Recorded";
import { sourceTraces } from "../../../scripts/source-traces";
import { day, money } from "@/ui/format";
import { Status } from "@/ui/Status";
import { repository } from "@/site";
import s from "./case.module.css";

export const metadata = { title: "One road, two deadlines" };

function Deadline({ which }: { which: Notice }) {
  const result = evaluate(comparison(which));
  if (result.status === "abstain") throw Error(result.reason);
  const check = result.status === "review";
  const weakest = !check ? result.proof[0].valuations[0].adjustedRupees : null;
  return (
    <section id={which} className={s.deadline}>
      <div className={s.line}>
        <p className="eyeline">Bid deadline</p>
        <Status kind={result.status} />
      </div>
      <h3>{day(deadlines[which])}</h3>
      <p className={s.scope}>
        {which === "november" ? "Watch tower and civil works" : "Nisargruna plant civil works"} · BARC
        Tarapur
      </p>
      <div className={s.finding}>
        <strong>
          {check ? "Check the completion date." : "The year is enough for the amount test."}
        </strong>
        <p>
          {check
            ? "Some dates in 2022 clear ₹48 lakh. Others fall short. For some, it also depends on how the authority counts part of a year."
            : `Even the lowest adjusted value is ${money(weakest!)}. Every possible completion day clears ₹48 lakh under both conventions.`}
        </p>
      </div>
      <div className={s.links}>
        <ReviewLink file={which} className="textlink">
          Open in desk <ArrowRight size={16} />
        </ReviewLink>
        <a href={`${sources[which].url}#page=3`} rel="noreferrer" target="_blank">
          Clauses 4–6 <ArrowUpRight size={15} />
        </a>
      </div>
    </section>
  );
}

function Sources() {
  return (
    <section id="sources" className={s.sources}>
      <div>
        <p className="kicker">Original records</p>
        <h2>Check the sources.</h2>
        <p>
          These are the original submission dates. The comparison does not track later amendments. Match
          the file fingerprint if an issuer reuses a link.
        </p>
        <a className="textlink" href={`${repository}/blob/main/src/records/sources.json`}>
          Page coordinates <ArrowUpRight size={16} />
        </a>
      </div>
      <div className={s.register}>
        {Object.entries(sources).map(([id, source]) => (
          <article key={id} id={`source-${id}`}>
            <h3>
              <FileText size={19} />
              {source.title}
            </h3>
            <p>{source.reference}</p>
            <div className={s.pdfLinks}>
              {("alternate" in source
                ? [
                    [238, "Completed projects · p. 238"],
                    [27, "Fiscal years · p. 27"],
                    [28, "Rounding · pp. 28–29"],
                  ]
                : [
                    [2, "Deadline · p. 2"],
                    [3, "Criteria · p. 3"],
                  ]
              ).map(([page, name]) => (
                <a key={page} href={`${source.url}#page=${page}`} target="_blank" rel="noreferrer">
                  {name}
                  <ArrowUpRight size={15} />
                </a>
              ))}
              {"alternate" in source && (
                <a href={`${source.alternate}#page=238`} target="_blank" rel="noreferrer">
                  NSE copy
                  <ArrowUpRight size={15} />
                </a>
              )}
            </div>
            <details>
              <summary>SHA-256 fingerprint</summary>
              <code>{source.sha256}</code>
            </details>
          </article>
        ))}
      </div>
    </section>
  );
}
export default function PublicCase() {
  return (
    <div className={`wrap ${s.page}`}>
      <header className="lead">
        <p className="kicker">Public case study &nbsp;/&nbsp; Civil works</p>
        <h1>
          One road. <em>Two deadlines.</em>
        </h1>
        <p className="intro">
          A contractor reported the year a road was finished, but left out the day. Two BARC tenders
          closed {dateGap} days apart. Only one needs a closer date to settle the value test.
        </p>
        <div className={s.anchor}>
          <a href="#calendar">
            Try the dates <ArrowDown size={15} />
          </a>
          <a href="#readings">
            See Patram’s missed zero <ArrowDown size={15} />
          </a>
          <a href="#sources">
            View sources <ArrowDown size={15} />
          </a>
        </div>
      </header>
      <section className={s.record}>
        <div>
          <h2>Molvan Approach Road</h2>
          <p>
            <MapPin size={16} /> Resurfacing · Surat, Gujarat
          </p>
        </div>
        <dl>
          <div>
            <dt>Reported value</dt>
            <dd>{money(baseAmount)}</dd>
          </div>
          <div>
            <dt>Finished</dt>
            <dd>2022</dd>
          </div>
          <div>
            <dt>One-work minimum</dt>
            <dd>{money(requirement)}</dd>
          </div>
          <div>
            <dt>Simple uplift</dt>
            <dd>7% per year</dd>
          </div>
        </dl>
      </section>
      <div className={s.comparison}>
        {notices.map((which) => (
          <Deadline key={which} which={which} />
        ))}
      </div>
      <p className={s.condition}>
        This retrospective calculation uses the value in Krishna Buildspace’s 30 December 2025 filing,
        published after the November deadline. A filing alone cannot certify the gross value, scope or
        eligibility. There is no claim that the company bid.
      </p>
      <Calendar />
      <section className={s.reason}>
        <div>
          <p className="kicker">Reading clause 6</p>
          <h2>Where the date matters.</h2>
          <p>
            Both notices adjust completed work at 7% simple annual uplift up to submission. Neither
            specifies how to count a partial year. We test completed anniversaries and proration by days
            between anniversaries.
          </p>
          <details>
            <summary>Calculation and limits</summary>
            <p>
              Adjusted value = gross rupees × (1 + 0.07 × years). Proration adds elapsed days since the
              last anniversary divided by the days to the next, measured from that same anniversary.
              Whole-year treatment drops the fraction. Comparisons precede display rounding.
            </p>
            <p>
              Both notices use seven years ending the day before submission. They allow one qualifying
              work of at least ₹48 lakh, two of at least ₹36 lakh each or three of at least ₹24 lakh
              each. Clause 5 includes government or client materials charged to the contractor and
              excludes free supplies. Verify the gross figure with the client.
            </p>
            <p>
              The November notice calls for miscellaneous civil works and January for any civil work.
              Both require work in India and exclude joint ventures. This calculation assumes one
              countable work. It cannot verify similarity, certification or bidding capacity.
            </p>
            <p>
              The table covers three fiscal years and the six months to September 2025. The filing’s
              March year-end suggests an April 2022 start. We test the full calendar year as a
              conservative range. Removing January to March leaves both conclusions unchanged.
            </p>
          </details>
        </div>
        <div className={s.bands}>
          <h3>November test at the printed value</h3>
          <p>Completion dates tested in 2022</p>
          <div>
            <span>1 Jan – 19 Nov</span>
            <strong>Clears both ways</strong>
          </div>
          <div>
            <span>20 Nov – 9 Dec</span>
            <strong>Only with proration</strong>
          </div>
          <div>
            <span>10 Dec – 31 Dec</span>
            <strong>Short both ways</strong>
          </div>
          <p>
            For January, even reducing the printed amount by ₹5,000 and using only three whole years
            gives ₹48,09,750.
          </p>
        </div>
      </section>
      <Recorded rows={sourceTraces()} />
      <Sources />
    </div>
  );
}
