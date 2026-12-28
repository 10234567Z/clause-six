import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpenText,
  CirclePlay,
  FileCheck2,
  FileText,
  Fingerprint,
  ScanText,
} from "lucide-react";
import { asset } from "@/site";
import { evaluate } from "@/domain/index";
import { comparison, deadlines, dateGap, notices } from "@/records/case";
import { day, money } from "@/ui/format";
import { Status } from "@/ui/Status";
import { ReviewLink } from "@/ui/Header";
import s from "./home.module.css";

export default function Home() {
  return (
    <>
      <section className={s.hero}>
        <div className={s.copy}>
          <p className="kicker">Tender review &nbsp;/&nbsp; India</p>
          <h1>
            What needs
            <br />
            <em>a second look?</em>
          </h1>
          <p className="intro">
            Check a contractor’s past work against a tender’s value thresholds. Find the amount or date
            that could change the result.
          </p>
          <div className="actions">
            <ReviewLink className="btn">
              Open review desk <ArrowRight size={19} />
            </ReviewLink>
            <Link className="textlink" href="/case/">
              <BookOpenText size={20} /> See a real case
            </Link>
          </div>
          <div className={s.resources}>
            <Link href="/demo/" className="textlink" prefetch={false}>
              <CirclePlay size={20} /> Watch demo
            </Link>
            <a className="textlink" href={asset("clause-six.pdf")} download="clause-six.pdf">
              <FileText size={18} /> Two-page brief (PDF)
            </a>
          </div>
        </div>
        <div className={s.art}>
          <img
            src={asset("works.svg")}
            alt="An illustrated road roller resurfacing a road at the foot of green hills."
            width={800}
            height={614}
            fetchPriority="high"
          />
        </div>
      </section>

      <section className={`wrap ${s.case}`}>
        <div className={s.story}>
          <p className="kicker">Public case study</p>
          <h2>
            One road.
            <br />
            <em>Two deadlines.</em>
          </h2>
          <p>
            A filing lists ₹39.80 lakh for a road in Surat, finished in 2022. Two BARC notices add 7%
            per year up to the bid deadline. Does the road clear ₹48 lakh at both deadlines, {dateGap}{" "}
            days apart?
          </p>
          <div className="actions">
            <Link href="/case/#calendar" className="textlink">
              Compare all 365 dates <ArrowRight size={18} />
            </Link>
            <Link href="/case/#readings" className="textlink">
              See Patram’s missed zero <ArrowRight size={18} />
            </Link>
          </div>
        </div>
        <div className={s.notices}>
          <div className={s.file}>
            <FileCheck2 size={18} /> Molvan Approach Road <span>Surat, Gujarat</span>
          </div>
          {notices.map((which) => {
            const r = evaluate(comparison(which));
            return (
              <Link className={s.row} key={which} href={`/case/#${which}`}>
                <span className={s.deadline}>
                  <small>Bid deadline</small>
                  <strong>{day(deadlines[which])}</strong>
                </span>
                <div>
                  <Status kind={r.status} />
                  <p>
                    {r.status === "review"
                      ? "Check the completion date."
                      : r.status === "accept" && r.meets
                        ? `Every 2022 date clears ${money(4800000)}.`
                        : "Confirm the source."}
                  </p>
                </div>
                <ArrowUpRight className={s.out} size={19} />
              </Link>
            );
          })}
          <p className={s.note}>
            Historical value comparison only. The filing doesn’t establish a bid or prove eligibility.
          </p>
        </div>
      </section>

      <section className={s.field}>
        <div className={`wrap ${s.how}`}>
          <p className="kicker">How the desk works</p>
          <h2>From a page to a decision.</h2>
          <div className={s.steps}>
            <article>
              <ScanText size={27} />
              <h3>Read the original</h3>
              <p>
                Select a field on a PDF or image. Enter it by hand or let BharatGen’s Patram 1.5 read
                the same pixels twice on your device.
              </p>
            </article>
            <article>
              <Fingerprint size={27} />
              <h3>Keep uncertainty visible</h3>
              <p>
                Compare both readings with the original. A disagreement goes to review. If neither
                answer can be parsed, the reader abstains.
              </p>
            </article>
            <article>
              <FileCheck2 size={27} />
              <h3>Check what matters</h3>
              <p>
                Test each possible reading against the tender. If the result can change, see the field
                to verify and the two calculations that explain why.
              </p>
            </article>
          </div>
          <div className="actions">
            <Link className="textlink" href="/report/#browser-run">
              Replay a browser run <ArrowRight size={18} />
            </Link>
            <Link className="textlink" href="/evaluation/">
              See the tests and failures <ArrowRight size={18} />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
