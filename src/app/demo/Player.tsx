"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, Captions, Play, Redo2, Undo2 } from "lucide-react";
import { asset } from "@/site";
import s from "./film.module.css";

type Chapter = { title: string; start: number };

function clock(start: number) {
  return `${Math.floor(start / 60)}:${String(Math.floor(start % 60)).padStart(2, "0")}`;
}

export function Player({ chapters }: { chapters: Chapter[] }) {
  const player = useRef<HTMLVideoElement>(null);
  const captions = useRef<HTMLTrackElement>(null);
  const pending = useRef<number | null>(null);
  const [active, setActive] = useState<number>();
  const [canSeek, setCanSeek] = useState(false);
  const [failed, setFailed] = useState(false);
  const [captionsFailed, setCaptionsFailed] = useState(false);
  // Leave playback to the native controls until we have read the actual
  // caption setting. Links work from the exported HTML even without scripts.
  const [showing, setShowing] = useState<boolean>();
  const film = asset("film/clause-six.mp4");

  const syncChapter = useCallback(
    (video: HTMLVideoElement) =>
      setActive(chapters.findLastIndex(({ start }) => start <= video.currentTime)),
    [chapters],
  );

  useEffect(() => {
    // The browser can finish (or fail) both requests before hydration.
    const video = player.current;
    if (video?.error) setFailed(true);
    else if (video?.readyState) {
      setCanSeek(Number.isFinite(video.duration));
      syncChapter(video);
    }
    if (captions.current?.readyState === HTMLTrackElement.ERROR) setCaptionsFailed(true);
    // Some browsers leave the default track disabled. Let viewers opt in
    // without opening the native controls, and respect changes made there.
    const syncCaptions = () => setShowing(captions.current?.track.mode === "showing");
    syncCaptions();
    video?.textTracks.addEventListener("change", syncCaptions);
    return () => video?.textTracks.removeEventListener("change", syncCaptions);
  }, [syncChapter]);

  function toggleCaptions() {
    const track = captions.current?.track;
    if (!track) return;
    track.mode = track.mode === "showing" ? "disabled" : "showing";
    setShowing(track.mode === "showing");
  }

  function skip(seconds: number) {
    const video = player.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + seconds));
  }

  function playChapter(video: HTMLVideoElement, start: number) {
    // Mobile Safari may defer metadata until play() runs inside a user gesture.
    if (video.readyState === 0) pending.current = start;
    else {
      pending.current = null;
      video.currentTime = start;
    }
    video.focus({ preventScroll: true });
    video.scrollIntoView({ block: "nearest" });
    void video.play().catch((error) => {
      if (error.name !== "AbortError") setFailed(true);
    });
  }

  return (
    <div className={`${s.screen} no-print`}>
      <div>
        <video
          ref={player}
          aria-labelledby="film-title"
          controls
          playsInline
          preload="metadata"
          poster={asset("film/poster.webp")}
          src={film}
          onError={({ target, currentTarget }) => {
            if (target !== currentTarget) return;
            pending.current = null;
            setCanSeek(false);
            setFailed(true);
          }}
          onPlaying={() => setFailed(false)}
          onEmptied={() => {
            setCanSeek(false);
            setActive(undefined);
          }}
          onDurationChange={({ currentTarget }) => setCanSeek(Number.isFinite(currentTarget.duration))}
          onLoadedMetadata={({ currentTarget }) => {
            if (pending.current !== null) currentTarget.currentTime = pending.current;
            pending.current = null;
            setCanSeek(Number.isFinite(currentTarget.duration));
            syncChapter(currentTarget);
          }}
          onSeeked={({ currentTarget }) => syncChapter(currentTarget)}
          onTimeUpdate={({ currentTarget }) => syncChapter(currentTarget)}
        >
          <track
            ref={captions}
            kind="captions"
            label="English"
            srcLang="en"
            src={asset("film/clause-six.vtt")}
            onError={() => setCaptionsFailed(true)}
            onLoad={() => setCaptionsFailed(false)}
            default
          />
        </video>
        <div className={s.controls}>
          {showing !== undefined && (
            <>
              <button type="button" disabled={!canSeek} onClick={() => skip(-10)}>
                <Undo2 size={17} /> Back 10 seconds
              </button>
              <button type="button" disabled={!canSeek} onClick={() => skip(10)}>
                Forward 10 seconds <Redo2 size={17} />
              </button>
              <button
                type="button"
                disabled={captionsFailed || failed}
                aria-pressed={showing && !captionsFailed}
                onClick={toggleCaptions}
              >
                <Captions size={18} /> Captions
                <span aria-hidden="true">{showing && !captionsFailed ? "On" : "Off"}</span>
              </button>
            </>
          )}
          <a href="#transcript" className="textlink">
            Read transcript <ArrowDown size={16} />
          </a>
        </div>
        {failed && (
          <p role="status">
            Playback failed. <a href={film}>Open the MP4</a> or{" "}
            <a href="#transcript">read the transcript</a>.
          </p>
        )}
        {!failed && captionsFailed && (
          <p role="status">
            Captions couldn’t load. <a href="#transcript">Read the transcript</a>.
          </p>
        )}
      </div>
      <nav aria-labelledby="chapters">
        <h2 id="chapters">Chapters</h2>
        <ol>
          {chapters.map(({ start, title }, index) => (
            <li key={start}>
              <a
                href={`${film}#t=${start}`}
                aria-current={index === active ? "time" : undefined}
                onClick={(event) => {
                  if (
                    event.metaKey ||
                    event.ctrlKey ||
                    event.altKey ||
                    event.shiftKey ||
                    !player.current ||
                    player.current.error
                  )
                    return;
                  event.preventDefault();
                  playChapter(player.current, start);
                }}
              >
                <span>
                  <Play size={12} fill="currentColor" />
                  {clock(start)}
                </span>
                {title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
}
