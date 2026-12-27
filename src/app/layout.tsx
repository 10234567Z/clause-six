import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/newsreader/standard.css";
import "@fontsource-variable/newsreader/standard-italic.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./site.css";
import { Brand, Header, ReviewLink } from "@/ui/Header";
import { asset, description, repository, site, title } from "@/site";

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
        <a href="#content" className="skip">
          Skip to content
        </a>
        <Header />
        <main id="content">{children}</main>
        <footer className="end">
          <div className="wrap">
            <div className="end-top">
              <Brand />
              <nav aria-label="Footer">
                <Link href="/case/#sources">Source documents</Link>
                <Link href="/evaluation/">Evaluation</Link>
                <ReviewLink>Review desk</ReviewLink>
                <a href={repository} target="_blank" rel="noopener noreferrer">
                  GitHub <ArrowUpRight size={15} />
                </a>
              </nav>
            </div>
            <div className="end-fine">
              <p>
                Document reading by BharatGen’s Patram 1.5. This tool checks the value of past work. The
                issuing authority decides eligibility.
              </p>
              <a href={asset("licenses/notices.txt")}>Software licences</a>
              <a href={`${repository}/blob/main/THIRD_PARTY.md`}>Credits</a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
