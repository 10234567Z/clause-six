"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, RotateCcw } from "lucide-react";
import { calendarDays, evaluate, type Convention } from "../domain/index.ts";
import { day, money, paise } from "../ui/format";
import { baseAmount, comparison, deadlines, filingYear, notices, valuation } from "./case.ts";
import s from "./Calendar.module.css";

const days = calendarDays(filingYear);
function cutoff(mode: Convention, gross: number) {
  const result = evaluate(comparison("november", mode, gross));
  if (result.status !== "review") throw Error("The marked amount must cross within 2022");
  return result.check.outcomes.findLastIndex((o) => o.meets === true);
}
const original = cutoff("prorated", baseAmount);
const steps = [0, 5000, -5000];
function amountLabel(value: number) {
  const change = value - baseAmount;
  const note = change === 0 ? "as printed" : `${change < 0 ? "−" : "+"}${money(Math.abs(change))}`;
  return `${money(value)} · ${note}`;
}

export function Calendar() {
  const [selected, select] = useState(original);
  const [mode, setMode] = useState<Convention>("prorated");
  const [gross, setGross] = useState(baseAmount);
  const last = useMemo(() => cutoff(mode, gross), [mode, gross]);
  const date = days[selected];
  const reset = () => {
    select(original);
    setGross(baseAmount);
    setMode("prorated");
  };
  return (
    <section aria-labelledby="day-heading" className={s.panel} id="calendar">
      <div className={s.header}>
        <div>
          <p className="eyeline">Sensitivity test</p>
          <h2 id="day-heading">What changes in one day?</h2>
          <p>
            Move the completion day. The row gives only the year. We test all 365 days, including dates
            before the likely April start of the reporting period.
          </p>
        </div>
        <button type="button" className={s.reset} onClick={reset}>
          <RotateCcw size={15} /> Reset
        </button>
      </div>
      <div className={s.body}>
        <div className={s.main}>
          <div className={s.assumptions}>
            <p id="calendar-basis">
              {mode === "prorated" ? "Prorated" : "Full years only"} · <span>{amountLabel(gross)}</span>
            </p>
            <a href="#calendar-settings">Change assumptions</a>
          </div>
          <div className={s.navigation}>
            <button
              type="button"
              disabled={selected === 0}
              onClick={() => select(selected - 1)}
              aria-label="Previous day"
            >
              <ArrowLeft size={18} />
            </button>
            <strong>
              <CalendarDays size={19} /> {day(date)}
            </strong>
            <button
              type="button"
              disabled={selected === days.length - 1}
              onClick={() => select(selected + 1)}
              aria-label="Next day"
            >
              <ArrowRight size={18} />
            </button>
          </div>
          <div className={s.timeline}>
            <input
              type="range"
              min={0}
              max={days.length - 1}
              value={selected}
              style={{
                background: `linear-gradient(to right, #28705a 0 ${((last + 0.5) / (days.length - 1)) * 100}%, #c55c30 ${((last + 0.5) / (days.length - 1)) * 100}% 100%)`,
              }}
              aria-label="Possible completion date in 2022"
              aria-describedby="calendar-basis"
              aria-valuetext={day(date)}
              onChange={(e) => select(Number(e.target.value))}
            />
            <div>
              <span>1 Jan</span>
              <span>1 Apr</span>
              <span>1 Jul</span>
              <span>1 Oct</span>
              <span>31 Dec</span>
            </div>
          </div>
          <div className={s.shortcuts}>
            <span>November cutoff</span>
            <button type="button" aria-pressed={selected === last} onClick={() => select(last)}>
              Last day above · {day(days[last], false)}
            </button>
            <button type="button" aria-pressed={selected === last + 1} onClick={() => select(last + 1)}>
              First day below · {day(days[last + 1], false)}
            </button>
          </div>
          <div className={s.vals} aria-live="polite" aria-atomic="true">
            <span className="sr">If finished {day(date)}</span>
            {notices.map((which) => {
              const v = valuation(which, date, mode, gross);
              return (
                <section key={which} data-meets={v.meets}>
                  <h3>{day(deadlines[which])} deadline</h3>
                  <strong>{paise(v.paise)}</strong>
                  <p>
                    {paise(Math.abs(v.delta))} {v.meets ? "above" : "below"} ₹48 lakh
                  </p>
                  <small>
                    {v.years} full {v.years === 1 ? "year" : "years"}
                    {mode === "prorated" && ` + ${v.elapsed}/${v.days} year`}
                  </small>
                </section>
              );
            })}
          </div>
        </div>
        <aside
          className={s.settings}
          id="calendar-settings"
          aria-label="Calculation assumptions"
          tabIndex={-1}
        >
          <fieldset>
            <legend>Partial years</legend>
            {(["prorated", "completed"] as const).map((choice) => (
              <label key={choice}>
                <input
                  type="radio"
                  name="basis"
                  value={choice}
                  checked={mode === choice}
                  onChange={() => setMode(choice)}
                />
                {choice === "prorated" ? "Prorate by days" : "Count only full years"}
              </label>
            ))}
          </fieldset>
          <label className={s.money}>
            <span>Value before uplift</span>
            <select value={gross} onChange={(e) => setGross(Number(e.target.value))}>
              {steps.map((n) => (
                <option key={n} value={baseAmount + n}>
                  {amountLabel(baseAmount + n)}
                </option>
              ))}
            </select>
          </label>
          <p>
            The filing rounds to two decimals. Testing ₹5,000 either side of ₹3.98 million moves
            November’s prorated cutoff from 1 to 17 December.
          </p>
        </aside>
      </div>
    </section>
  );
}
