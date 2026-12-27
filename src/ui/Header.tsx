"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ArrowUpRight, Menu, Play, X } from "lucide-react";
import { asset, repository } from "../site";

const nav = [
  ["/case/", "Case study"],
  ["/review/", "Review desk"],
  ["/evaluation/", "Evaluation"],
  ["/demo/", "Watch demo"],
] as const;

export function Brand() {
  return (
    <Link className="brand" href="/" aria-label="Clause Six home">
      <img src={asset("mark.svg")} alt="" width="36" height="36" />
      Clause Six
    </Link>
  );
}

export function Header() {
  const path = usePathname();
  const [open, show] = useState(false);
  return (
    <header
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
        <button
          type="button"
          className="menu"
          aria-controls="site-navigation"
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          {open ? <X size={20} /> : <Menu size={20} />} Menu
        </button>
        <nav id="site-navigation" data-open={open} aria-label="Primary" onClick={() => show(false)}>
          {nav.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className={href === "/demo/" ? "film-link" : undefined}
              aria-current={path.replace(/\/$/, "") === href.slice(0, -1) ? "page" : undefined}
            >
              {href === "/demo/" && <Play fill="currentColor" size={13} />}
              {label}
            </Link>
          ))}
          <a className="repo-link" href={repository} target="_blank" rel="noopener noreferrer">
            GitHub <ArrowUpRight size={16} />
          </a>
        </nav>
      </div>
    </header>
  );
}
