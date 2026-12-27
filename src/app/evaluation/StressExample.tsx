"use client";

import { useState } from "react";
import { ArrowUpRight, Download } from "lucide-react";
import { asset, repository } from "@/site";
import { money } from "@/ui/format";
import { Status } from "@/ui/Status";
import { rupees } from "@/reading/protocol";
import type { Summary } from "../../../scripts/analysis";
import s from "./evaluation.module.css";

type Sample = { example: Summary["examples"][number]; line: number };
export function StressExample({ samples }: { samples: Sample[] }) {
  const [selected, show] = useState(0);
  const { example: item, line } = samples[selected];
  const url = asset(`stress/${item.id}.png`);
  return (
    <>
      <div className={s.story}>
        <p className="eyeline">Stress test &nbsp;/&nbsp; Synthetic work 02</p>
        <div aria-live="polite" aria-atomic="true">
          <h2>{selected ? "Both readings were right." : "Both readings were wrong."}</h2>
          <p>
            {selected
              ? "With the same row unobscured, Patram read the printed gross amount twice. It ignored the estimate and agreement value. Both answers match after removing currency formatting."
              : "Blue handwriting crossed the gross value. The first reading had eight digits. The second matched the handwriting. Neither matched the printed value. A person still needed to check the original."}
          </p>
          <dl>
            <div>
              <dt>Original amount</dt>
              <dd>{money(item.expected)}</dd>
            </div>
            {item.raw.map((value, i) => (
              <div key={i}>
                <dt>Reading {i + 1}</dt>
                <dd>{money(rupees(value)!)}</dd>
              </div>
            ))}
            <div>
              <dt>Field decision · agreement</dt>
              <dd>
                <Status kind={item.status} />
              </dd>
            </div>
          </dl>
        </div>
        <a
          className="textlink"
          href={`${repository}/blob/main/evidence/stress/predictions.jsonl#L${line}`}
        >
          See both raw answers <ArrowUpRight size={16} />
        </a>
      </div>
      <figure className={s.sample}>
        <div role="group" aria-label="Choose a test image">
          {["Handwriting", "Clean print"].map((label, i) => (
            <button key={label} type="button" aria-pressed={selected === i} onClick={() => show(i)}>
              {label}
            </button>
          ))}
        </div>
        <img
          src={url}
          width={480}
          height={420}
          alt={
            selected
              ? "Synthetic completion register showing the gross value ₹24,90,141."
              : "The same synthetic register with 24,98,741 handwritten in blue over the gross value."
          }
        />
        <figcaption>
          <a href={url} download className="textlink">
            <Download size={15} /> Download test input · PNG
          </a>
          <details>
            <summary>Try this image with Patram</summary>
            <p>
              Save the PNG. In a blank{" "}
              <a href={asset("review/")} target="_blank" rel="noreferrer">
                review desk
              </a>
              , choose the file, select <strong>Use whole image</strong> and keep{" "}
              <strong>Gross completed value · ₹</strong>.
            </p>
            <p>
              Choose <strong>Set up Patram to read</strong>, open the four model files or download 4.56
              GB, then choose <strong>Read with Patram</strong>. Allow minutes on a desktop CPU. Compare
              the new answers with this Linux run. Browser results can differ.
            </p>
            <p>This is a synthetic test. Keep it separate from real work records.</p>
          </details>
        </figcaption>
      </figure>
    </>
  );
}
