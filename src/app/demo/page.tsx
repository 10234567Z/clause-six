import Link from "next/link";
import { ArrowRight, ArrowUpRight, Download, FileText } from "lucide-react";
import { asset, description, repository, site, title } from "@/site";
import { ReviewLink } from "@/ui/Header";
import { readFilm } from "./film";
import { Player } from "./Player";
import s from "./film.module.css";

const filmTitle = `${title} in practice · Narration: 11.ai`;
export const metadata = {
  title: { absolute: filmTitle },
  openGraph: {
    title: filmTitle,
    description,
    type: "video.other",
    url: `${site}/demo/`,
    images: [
      {
        url: `${site}/film/poster.webp`,
        width: 1920,
        height: 1080,
        alt: "Clause Six · Can one day change the answer?",
      },
    ],
  },
};

export default function FilmPage() {
  const chapters = readFilm();
  return (
    <div className="wrap">
      <header className={`lead ${s.head}`}>
        <div>
          <p className="kicker">Film · 2 min 52 s</p>
          <h1 id="film-title">
            {title} in practice <small>· Narration: 11.ai</small>
          </h1>
        </div>
        <div className={`actions no-print ${s.try}`}>
          <Link className="btn" href="/report/#browser-run">
            <span>
              Replay the browser run <small>No model download</small>
            </span>
            <ArrowRight size={18} />
          </Link>
          <ReviewLink className="textlink">
            Open review desk <ArrowRight size={17} />
          </ReviewLink>
        </div>
      </header>
      <Player chapters={chapters.map(({ title, start }) => ({ title, start }))} />
      <div className={`actions no-print ${s.links}`}>
        <a className="textlink" href={asset("film/clause-six.mp4")} download="clause-six.mp4">
          <Download size={17} /> Download film (MP4)
        </a>
        <a className="textlink" href={asset("film/clause-six.vtt")} download="clause-six.vtt">
          <Download size={17} /> Download captions (VTT)
        </a>
        <a className="textlink" href={asset("clause-six.pdf")} download="clause-six.pdf">
          <FileText size={17} /> Download brief (PDF)
        </a>
        <Link className="textlink" href="/case/#sources">
          Source documents <ArrowRight size={16} />
        </Link>
        <Link className="textlink" href="/evaluation/">
          Evaluation <ArrowRight size={16} />
        </Link>
        <a className="textlink" href={repository}>
          Source code <ArrowUpRight size={16} />
        </a>
      </div>
      <section className={s.transcript} aria-labelledby="transcript">
        <h2 id="transcript" tabIndex={-1}>
          Transcript
        </h2>
        <div>
          {chapters.map(({ start, title, lines }) => (
            <section key={start}>
              <h3>{title}</h3>
              <p>{lines.join(" ")}</p>
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
