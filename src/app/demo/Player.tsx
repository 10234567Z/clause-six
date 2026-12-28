"use client";

import { useEffect, useRef, useState } from "react";
import { asset } from "@/site";
import s from "./film.module.css";

export function Player() {
  const player = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const film = asset("film/clause-six.mp4");

  useEffect(() => {
    // A media request can fail before the exported page hydrates.
    if (player.current?.error) setFailed(true);
  }, []);

  return (
    <div className={s.screen}>
      {failed ? (
        <a href={film}>Open the MP4</a>
      ) : (
        <video
          ref={player}
          aria-label="Clause Six demo"
          controls
          playsInline
          preload="metadata"
          poster={asset("film/poster.webp")}
          src={film}
          onError={({ target, currentTarget }) => {
            if (target === currentTarget) setFailed(true);
          }}
        >
          <track kind="captions" label="English" srcLang="en" src={asset("film/clause-six.vtt")} />
        </video>
      )}
    </div>
  );
}
