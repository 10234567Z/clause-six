import { description, site, title } from "@/site";
import { readFilm } from "./film";
import { Player } from "./Player";

const filmTitle = `${title} · Demo`;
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
        alt: "Clause Six · Does this road meet the ₹48 lakh minimum?",
      },
    ],
  },
};

export default function FilmPage() {
  readFilm(); // Validate the assets during export. Captions load only in the player.
  return <Player />;
}
