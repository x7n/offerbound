import { openDB } from "idb";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { receipt } from "./agents";
import { useLocalDate } from "./LocalDate";
import type { Plan } from "./plan";
import {
  combine, report, savedUsage, shiftDay, usageLog,
  type Grouping, type SavedReceipt, type Summary, type Unit, type UsageLog,
} from "./usage";

const resumeReceipt = receipt.extend({ task: z.string() });
const longestRange = 366;

// Read only. Opening Settings must not create, upgrade or recover the library.
async function resumeReceipts(): Promise<SavedReceipt[]> {
  const databases = await indexedDB.databases();
  if (!databases.some(db => db.name === "offerbound-resumes")) return [];
  const db = await openDB("offerbound-resumes", undefined, {
    upgrade(_db, _old, _next, tx) { tx.abort(); },
  });
  try {
    if (!db.objectStoreNames.contains("drafts")) return [];
    const drafts: { receipts?: unknown[] }[] = await db.getAll("drafts");
    return drafts.flatMap(d => d.receipts ?? []).flatMap(row => resumeReceipt.safeParse(row).data ?? []);
  } finally {
    db.close();
  }
}

async function readLog(): Promise<UsageLog | undefined> {
  if (location.hostname !== "127.0.0.1" || location.protocol !== "http:") return;
  const response = await fetch("/local-usage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    redirect: "error",
    body: "null",
  });
  if (!response.ok) return;
  return usageLog.parse(await response.json());
}

type Records = { log?: UsageLog; resumes?: SavedReceipt[] };

function useRecords(plan: Plan) {
  const [records, setRecords] = useState<Records>();
  useEffect(() => {
    let latest = 0;
    async function load() {
      if (document.hidden) return;
      const id = ++latest;
      const [log, resumes] = await Promise.all([
        readLog().catch(() => undefined), resumeReceipts().catch(() => undefined),
      ]);
      if (id === latest) setRecords({ log, resumes });
    }
    void load();
    document.addEventListener("visibilitychange", load);
    return () => {
      latest = -1;
      document.removeEventListener("visibilitychange", load);
    };
  }, [plan]);
  return records;
}

function shortDay(day: string, year = false) {
  return new Date(day + "T12:00").toLocaleDateString("en-US", {
    month: "short", day: "numeric", ...(year && { year: "numeric" }),
  });
}

function amount(value: number | undefined, unit: Unit) {
  if (value === undefined) return "Unknown";
  if (unit === "tokens") return value.toLocaleString("en-US");
  if (value > 0 && value < 0.005) return "<$0.01";
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function gaps({ unpriced, unreported }: Summary) {
  return [unpriced && unpriced + " unpriced", unreported && unreported + " unreported"].filter(Boolean);
}

const periods = { "7": "Last 7 days", "14": "Last 14 days", "30": "Last 30 days" };

export function AgentUsage({ plan }: { plan: Plan }) {
  const today = useLocalDate();
  const records = useRecords(plan);
  const [period, setPeriod] = useState("14");
  const [custom, setCustom] = useState({ first: today, last: today });
  const [unit, setUnit] = useState<Unit>("tokens");
  const [grouping, setGrouping] = useState<Grouping>("feature");
  const daily = useRef<HTMLDetailsElement>(null);
  const until = useRef<HTMLInputElement>(null);
  const monthEnd = shiftDay(today.slice(0, 8) + "01", -1);
  const { first, last } = period === "custom" ? custom :
    period === "month" ? { first: monthEnd.slice(0, 8) + "01", last: monthEnd } :
      { first: shiftDay(today, 1 - Number(period)), last: today };
  const entries = useMemo(
    () => records && combine(savedUsage(plan, records.resumes ?? []), records.log),
    [plan, records],
  );
  const data = useMemo(
    () => entries && report(entries, first, last, unit, grouping),
    [entries, first, last, unit, grouping],
  );
  const years = first.slice(0, 4) !== last.slice(0, 4);
  const peak = Math.max(...data?.days.map(d => d.total ?? 0) ?? [], 0);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = { first: String(form.get("first")), last: String(form.get("last")) };
    const problem = next.first > next.last ? "Choose an end date on or after the start date." :
      shiftDay(next.first, longestRange) <= next.last ? `Choose ${longestRange} days or fewer.` : "";
    if (problem) {
      until.current?.setCustomValidity(problem);
      until.current?.reportValidity();
    } else setCustom(next);
  }
  const clearProblem = () => until.current?.setCustomValidity("");

  return (
    <section className="panel usage" aria-labelledby="usage-title">
      <div className="setting-row agent-toolbar">
        <h2 id="usage-title">Agent Usage</h2>
        <div className="usage-tools">
          <select aria-label="Date range" value={period} onChange={e => {
            if (e.target.value === "custom") setCustom({ first, last });
            setPeriod(e.target.value);
          }}>
            {Object.entries(periods).map(([days, name]) => <option key={days} value={days}>{name}</option>)}
            <option value="month">
              {new Date(monthEnd + "T12:00").toLocaleDateString("en-US", { month: "long" })}
            </option>
            <option value="custom">Custom dates</option>
          </select>
          <select aria-label="Usage unit" value={unit} onChange={e => setUnit(e.target.value as Unit)}>
            <option value="tokens">Tokens</option>
            <option value="usd">Estimated USD</option>
          </select>
        </div>
      </div>
      {period === "custom" && (
        <form className="usage-custom" onSubmit={apply}>
          <label>From<input type="date" name="first" required max={today} defaultValue={first} onInput={clearProblem} /></label>
          <label>Through<input ref={until} type="date" name="last" required max={today} defaultValue={last} onInput={clearProblem} /></label>
          <button>Apply</button>
        </form>
      )}
      <div className="usage-summary" aria-live="polite" aria-atomic="true">
        {!data ? <span>Reading recorded usage…</span> : !data.count ? <>
          <strong>{entries?.length ? "No evaluations in these dates" : "No evaluations recorded yet"}</strong>
          <span>{entries?.length ? "Try a different date range." :
            "Usage appears here after you evaluate a resume or an interview answer with an agent."}{" "}
            Other agent requests, such as resume scans and rewrites, are not counted.</span>
        </> : <>
          <strong>{data.total === undefined
            ? unit === "usd" ? "Cost estimate unknown" : "Token total unknown"
            : amount(data.total, unit) + (unit === "usd" ? " estimated USD" : " tokens")}</strong>
          <span>{[
            `${data.included} of ${data.count} ${unit === "usd" ? "priced" : "reported"}`, ...gaps(data),
          ].join(" · ")}</span>
          {unit === "usd" && <>
            {data.sources.length > 0 && <span>
              {data.sources.length > 1 ? "Mixes " : "Uses "}
              {data.sources.map(s => `${s.name} (${s.count})`).join(" and ")}
            </span>}
            <span>Estimate only, separate from provider billing.</span>
          </>}
        </>}
        {records && !records.log && <span>
          Showing saved receipts only. The full usage log needs <code>npm run local</code>.
        </span>}
        {records && !records.resumes && <span>Could not read earlier resume evaluations.</span>}
      </div>
      <details className="usage-details" hidden={!data?.count} onToggle={e => {
        if (e.target !== e.currentTarget || e.currentTarget.open) return;
        setGrouping("feature");
        if (daily.current) daily.current.open = false;
      }}>
        <summary>Usage details</summary>
        <div className="setting-row usage-heading">
          <h3>Breakdown</h3>
          <select aria-label="Group usage by" value={grouping}
            onChange={e => setGrouping(e.target.value as Grouping)}>
            <option value="feature">Feature</option>
            <option value="agent">Agent</option>
            <option value="model">Model</option>
          </select>
        </div>
        <ul className="usage-groups" aria-label={"Usage by " + grouping}>
          {data?.groups.map(group => (
            <li key={group.name}>
              <div><strong>{group.name}</strong><strong>{amount(group.total, unit)}</strong></div>
              <small>{[
                data.total && group.total !== undefined && Math.round(100 * group.total / data.total) + "%",
                `${group.included} of ${group.count} included`, ...gaps(group),
              ].filter(Boolean).join(" · ")}</small>
            </li>
          ))}
        </ul>
        <div className="setting-row usage-heading">
          <h3>Daily usage</h3>
          <small>{shortDay(first, years || first === last)}
            {first !== last && " - " + shortDay(last, true)} · Local time</small>
        </div>
        <div aria-hidden="true">
          <div className={data && data.days.length > 31 ? "usage-bars dense" : "usage-bars"}>
            {data?.days.map(day => (
              <div key={day.day} title={`${shortDay(day.day, years)} · ${amount(day.total, unit)} · ${day.included}/${day.count} included`}>
                {day.total === undefined ? "?" :
                  day.total > 0 && <i style={{ height: 100 * day.total / peak + "%" }} />}
              </div>
            ))}
          </div>
          <div className="usage-axis">
            <span>{shortDay(first)}</span>
            {data?.days.some(d => d.total === undefined) && <span>? Unknown</span>}
            {first !== last && <span>{shortDay(last)}</span>}
          </div>
        </div>
        <details ref={daily}>
          <summary>Daily values</summary>
          <div className="usage-values" tabIndex={0} role="region" aria-label="Daily values">
            {/* Soft hyphens let headings break at 320px in wider system fonts. */}
            <table>
              <thead><tr>{["Date", unit === "usd" ? "Est. USD" : "Tokens", "In\u00adcluded", "Un\u00adpriced", "Un\u00adreported"].map(name =>
                <th key={name} scope="col">{name}</th>)}</tr></thead>
              <tbody>{data?.days.map(day => (
                <tr key={day.day}>
                  <th scope="row">{shortDay(day.day, years)}</th>
                  <td>{amount(day.total, unit)}</td>
                  <td>{day.included}/{day.count}</td>
                  <td>{day.unpriced}</td>
                  <td>{day.unreported}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
        <p className="usage-note">
          Counts resume, behavioral answer and system design evaluations recorded by Offerbound
          in this workspace. Other agent requests are not counted. Unreported requests returned no
          complete token count. Unpriced requests have no usable price. Neither is counted as zero.
        </p>
      </details>
    </section>
  );
}
