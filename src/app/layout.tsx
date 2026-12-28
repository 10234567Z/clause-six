import type { Metadata } from "next";
import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/newsreader/standard.css";
import "@fontsource-variable/newsreader/standard-italic.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./site.css";
import { SiteFrame } from "@/ui/Header";
import { asset, description, site, title } from "@/site";

export const metadata: Metadata = {
  title: { default: `${title} · Tender experience review`, template: `%s · ${title}` },
  description,
  metadataBase: new URL(site + "/"),
  icons: { icon: asset("mark.svg") },
  referrer: "no-referrer",
  openGraph: {
    title: `${title} · Tender experience review`,
    description,
    siteName: title,
    type: "website",
    locale: "en_IN",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <SiteFrame>{children}</SiteFrame>
      </body>
    </html>
  );
}
