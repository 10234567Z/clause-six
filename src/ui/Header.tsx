"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import type { Notice } from "../records/case";
import { ArrowUpRight, CirclePlay, Menu, X } from "lucide-react";
import { asset, repository } from "../site";

const nav = [
  ["/case/", "Case study"],
  ["/review/", "Review desk"],
  ["/evaluation/", "Evaluation"],
  ["/demo/", "Watch demo"],
] as const;

// Pages can serve the same export at /demo/ and /demo/index.html. Render
// the same frame on first load and after hydration for both addresses.
function usePagePath() {
  return usePathname().replace(/\/(?:index\.html)?$/, "");
}

function useOnDesk() {
  return usePagePath() === "/review";
}

/** Leave the desk as a separate document even when clean. After Back, a
 * reviewer can make edits that Forward must protect with beforeunload. */
export function SiteLink({ href, ...props }: ComponentPropsWithoutRef<"a"> & { href: `/${string}` }) {
  return useOnDesk() ? <a href={asset(href.slice(1))} {...props} /> : <Link href={href} {...props} />;
}

/** Enter the desk as a new document so browser Back can fire beforeunload. */
export function ReviewLink({
  children,
  className,
  file,
}: {
  children: ReactNode;
  className?: string;
  file?: Notice;
}) {
  const current = useOnDesk() && !file;
  return (
    <a
      href={current ? "#content" : asset(`review/${file ? `?file=${file}` : ""}`)}
      className={className}
      aria-current={current ? "page" : undefined}
    >
      {children}
    </a>
  );
}

export function Brand() {
  return (
    <SiteLink className="brand" href="/" aria-label="Clause Six home">
      <img src={asset("mark.svg")} alt="" width="36" height="36" />
      Clause Six
    </SiteLink>
  );
}

export function SiteFrame({ children }: { children: ReactNode }) {
  const content = <main id="content">{children}</main>;
  if (usePagePath() === "/demo") return content;
  return (
    <>
      <a href="#content" className="skip">
        Skip to content
      </a>
      <Header />
      {content}
      <footer className="end">
        <div className="wrap">
          <div className="end-top">
            <Brand />
            <nav aria-label="Footer" id="footer-links" tabIndex={-1}>
              <SiteLink href="/demo/">Watch demo</SiteLink>
              <a href={asset("clause-six.pdf")} download="clause-six.pdf">
                Brief (PDF)
              </a>
              <SiteLink href="/case/#sources">Source documents</SiteLink>
              <SiteLink href="/evaluation/">Evaluation</SiteLink>
              <ReviewLink>Review desk</ReviewLink>
              <a href={repository} target="_blank" rel="noopener noreferrer">
                GitHub <ArrowUpRight size={15} />
              </a>
            </nav>
          </div>
          <div className="end-fine">
            <p>This tool checks the value of past work. The issuing authority decides eligibility.</p>
            <a href={asset("licenses/notices.txt")}>Software licences</a>
            <a href={`${repository}/blob/main/THIRD_PARTY.md`}>Credits</a>
          </div>
        </div>
      </footer>
    </>
  );
}

function Header() {
  const path = usePagePath();
  const [ready, setReady] = useState(false);
  const [open, show] = useState(false);
  const mast = useRef<HTMLElement>(null);
  useEffect(() => setReady(true), []);
  useEffect(() => {
    if (!open) return;
    // The mobile menu overlays the page. Release it when a keyboard user
    // leaves the header or someone taps elsewhere, including plain text.
    function outside(event: Event) {
      if (event.target instanceof Node && !mast.current?.contains(event.target)) show(false);
    }
    document.addEventListener("focusin", outside);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("focusin", outside);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);
  return (
    <header
      ref={mast}
      className="mast"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          show(false);
          document.querySelector<HTMLButtonElement>(".menu")?.focus();
        }
      }}
    >
      <div className="wrap mast-inner">
        <div onClick={() => show(false)}>
          <Brand />
        </div>
        {ready ? (
          <button
            type="button"
            className="menu"
            aria-controls="site-navigation"
            aria-expanded={open}
            onClick={() => show(!open)}
          >
            {open ? <X size={20} /> : <Menu size={20} />} Menu
          </button>
        ) : (
          // A plain link also works when scripts are allowed but fail to load.
          <a className="menu" href="#footer-links">
            <Menu size={20} /> Menu
          </a>
        )}
        <nav id="site-navigation" data-open={open} aria-label="Primary" onClick={() => show(false)}>
          {nav.map(([href, label]) =>
            href === "/review/" ? (
              <ReviewLink key={href}>{label}</ReviewLink>
            ) : (
              <SiteLink
                key={href}
                href={href}
                className={href === "/demo/" ? "film-link" : undefined}
                aria-current={path === href.slice(0, -1) ? "page" : undefined}
              >
                {href === "/demo/" && <CirclePlay size={18} />}
                {label}
              </SiteLink>
            ),
          )}
          <a href={asset("clause-six.pdf")} download="clause-six.pdf">
            Brief (PDF)
          </a>
          <a className="repo-link" href={repository} target="_blank" rel="noopener noreferrer">
            GitHub <ArrowUpRight size={16} />
          </a>
        </nav>
      </div>
    </header>
  );
}
