import { openDB } from "idb";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { z } from "zod";
import { receipt } from "./agents";
import { useLocalDate } from "./LocalDate";
import type { Plan } from "./plan";
import { targetUrl } from "./readiness";
import {
  combine, localDay, report, savedUsage, shiftDay, usageLog,
  type Grouping, type SavedReceipt, type UsageLog, type UsageReport,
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

async function readLog(method = "POST"): Promise<UsageLog | undefined> {
  if (location.hostname !== "127.0.0.1" || location.protocol !== "http:") return;
  const response = await fetch("/local-usage", {
    method,
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    redirect: "error",
    body: "null",
  });
  if (!response.ok) return;
  return usageLog.parse(await response.json());
}

type Records = { log?: UsageLog; resumes?: SavedReceipt[] };

const receiptCutoffKey = "offerbound.usage-cleared";

function useRecords(plan: Plan, clearing: boolean, showLocal: boolean) {
  const [records, setRecords] = useState<Records>();
  useEffect(() => {
    if (clearing || !showLocal) return;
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
  }, [plan, clearing, showLocal]);
  return [records, setRecords] as const;
}


function shortDay(day: string, year = false) {
  return new Date(day + "T12:00").toLocaleDateString("en-US", {
    month: "short", day: "numeric", ...(year && { year: "numeric" }),
  });
}

const number = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function money(value: number | undefined) {
  if (value === undefined) return "Unknown";
  if (value > 0 && value < 0.005) return "<$0.01";
  return currency.format(value);
}

function TokenCount({ value }: { value: number | undefined }) {
  return value === undefined ? "Unknown" :
    <span title={number.format(value)} aria-label={number.format(value)}>{compact.format(value)}</span>;
}

type FloatingUsage = UsageReport["floating"];
const chatColumns = [
  ["count", "AI calls"], ["input", "Input tokens"], ["cached", "Cached input"], ["output", "Output tokens"],
] as const;

type ChatMeasureKey = typeof chatColumns[number][0];

function ChatMeasure({ row, measure }: { row: Pick<FloatingUsage, ChatMeasureKey>; measure: ChatMeasureKey }) {
  return measure === "count" ? number.format(row.count) : <TokenCount value={row[measure]} />;
}

function ChatBreakdown({ label, dimension, rows, name }: {
  label: string;
  dimension: string;
  rows: FloatingUsage["companies"];
  name: (key?: string) => ReactNode;
}) {
  return <div className="usage-values usage-chat-values" role="region" aria-label={label} tabIndex={0}>
    <table>
      <caption>{label}</caption>
      <thead><tr>
        <th scope="col">{dimension}</th>
        {chatColumns.map(([key, title]) => <th key={key} scope="col">{title}</th>)}
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.key ?? ""}>
        <th scope="row">{name(row.key)}</th>
        {chatColumns.map(([measure]) => <td key={measure}><ChatMeasure row={row} measure={measure} /></td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

function FloatingUsageReport({ data, companies }: { data: FloatingUsage; companies: Plan["companies"] }) {
  return <section className="usage-chat" aria-labelledby="usage-chat-title">
    <h3 id="usage-chat-title">Floating Bot usage</h3>
    <dl className="usage-summary">
      {chatColumns.map(([measure, label]) => <div key={measure}>
        <dt>{label}</dt><dd><ChatMeasure row={data} measure={measure} /></dd>
      </div>)}
    </dl>
    <p className="usage-muted">Input includes prior messages read by the model. Cached input is part of input.
      Input shows as unknown when a call is missing input counts. Cached input and output show reported counts.</p>
    <ChatBreakdown label="By company" dimension="Company" rows={data.companies} name={id => {
      const company = companies.find(company => company.id === id);
      return company ? <Link href={targetUrl(company)} prefetch={false}>{company.name}</Link> :
        id ? "Company unavailable" : "No company";
    }} />
    <ChatBreakdown label="By interview question type" dimension="Question type"
      rows={data.questions} name={type => type ?? "No question type"} />
  </section>;
}

const periods = { "7": "Last 7 days", "14": "Last 14 days", "30": "Last 30 days" };
const dimensions = { feature: "Workflow", agent: "Agent", model: "Model" };

function UsageRanking({ data, grouping }: { data: UsageReport; grouping: Grouping }) {
  return <div className="usage-ranking">
    <div className="usage-rank-grid usage-rank-head" aria-hidden="true">
      <span>{dimensions[grouping]}</span><span />
      <span>Spend</span><span>Share</span><span>Runs</span><span>Cost / run</span>
    </div>
    {data.groups.map((group, index) => <WorkflowRow key={group.name} {...{ group, index }}
      total={data.spend} peak={data.groups[0].spend} />)}
  </div>;
}

function WorkflowRow({ group, index, total, peak }: {
  group: UsageReport["groups"][number]; index: number; total?: number; peak?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = "usage-workflow-" + index;
  const spend = money(group.spend);
  const percent = total && group.spend !== undefined ? 100 * group.spend / total : undefined;
  const share = percent === undefined ? "—" : percent > 0 && percent < 0.1 ? "<0.1%" :
    new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(percent) + "%";
  return <div className="usage-rank-row">
    <button type="button" className="usage-rank-grid usage-rank-button" aria-expanded={expanded}
      aria-controls={id} onClick={() => setExpanded(!expanded)}
      aria-label={`${group.name}, Spend ${spend}, Share ${share === "—" ? "unavailable" : share}, Runs unavailable, Cost per run unavailable`}>
      <span className="usage-rank-name">{group.name}</span>
      <span className="usage-rank-bar" aria-hidden="true">
        <i style={{ width: `${peak ? 100 * (group.spend ?? 0) / peak : 0}%` }} />
      </span>
      <strong className="usage-rank-value">{spend}</strong>
      <span className="usage-rank-value">{share}</span>
      <span className="usage-rank-value usage-muted">—</span>
      <span className="usage-rank-value usage-muted">—</span>
      <svg className="usage-chevron" width="14" height="14" viewBox="0 0 16 16" fill="none"
        stroke="currentColor" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
    </button>
    <dl className="usage-rank-detail" id={id} hidden={!expanded}>
      <div><dt>Input tokens</dt><dd><TokenCount value={group.input} /></dd></div>
      <div><dt>Output tokens</dt><dd><TokenCount value={group.output} /></dd></div>
      <div><dt>AI calls</dt><dd>{number.format(group.count)}</dd></div>
      <div><dt>Incomplete cost calls</dt><dd>{number.format(group.incomplete)}</dd></div>
    </dl>
  </div>;
}

function DailySpend({ days }: { days: UsageReport["days"] }) {
  const [selected, setSelected] = useState<string>();
  const [tabDay, setTabDay] = useState<string>();
  const [tip, setTip] = useState<{ label: string; x: number }>();
  const chart = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const rows = useRef(new Map<string, HTMLTableRowElement>());
  const peak = days.reduce((highest, day) => (day.spend ?? 0) > (highest?.spend ?? 0) ? day : highest,
    undefined as UsageReport["days"][number] | undefined);
  const tabStop = tabDay ?? peak?.day ?? days[0].day;

  function showTip(button: HTMLButtonElement, label: string) {
    const bar = button.getBoundingClientRect();
    const plot = chart.current!.getBoundingClientRect();
    setTip({ label, x: bar.left + bar.width / 2 - plot.left });
  }

  function dayHasFocus() {
    const focused = document.activeElement;
    return focused instanceof HTMLButtonElement && !!chart.current?.contains(focused);
  }

  function focusDate(day: string) {
    setTabDay(day);
    buttons.current.get(day)?.focus();
  }

  function activate(day: string) {
    details.current!.open = true;
    setSelected(day);
    setTabDay(day);
    setTip(undefined);
    const row = rows.current.get(day);
    row?.scrollIntoView({ block: "nearest" });
    row?.focus({ preventScroll: true });
  }

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "Escape") setTip(undefined);
    const destination = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: days.length - 1 }[event.key];
    if (destination === undefined) return;
    event.preventDefault();
    focusDate(days[Math.max(0, Math.min(days.length - 1, destination))].day);
  }

  return <section className="usage-daily" aria-labelledby="usage-daily-title">
    <div className="setting-row"><h3 id="usage-daily-title">Daily spend</h3><small>Known spend · USD</small></div>
    {peak && <p className="usage-muted">Peak: {shortDay(peak.day, true)} · {money(peak.spend)}</p>}
    <div className="usage-chart" ref={chart}>
      <div className={days.length > 31 ? "usage-bars dense" : "usage-bars"} role="group"
        aria-label="Daily spend chart. Use arrow keys to move between days and Enter to open daily values.">
        {days.map(({ day, spend }, index) => {
          const label = `${shortDay(day, true)} · ${money(spend)}`;
          return <button key={day} type="button" aria-label={label} aria-pressed={selected === day}
            aria-controls="usage-daily-values" tabIndex={tabStop === day ? 0 : -1}
            ref={node => { if (node) buttons.current.set(day, node); else buttons.current.delete(day); }}
            onPointerEnter={e => {
              if (e.pointerType !== "touch" && !dayHasFocus()) showTip(e.currentTarget, label);
            }}
            onPointerLeave={e => {
              if (e.pointerType !== "touch" && !dayHasFocus()) setTip(undefined);
            }}
            onFocus={e => showTip(e.currentTarget, label)} onBlur={() => setTip(undefined)}
            onKeyDown={e => move(e, index)} onClick={() => activate(day)}>
            {spend === undefined ? <span aria-hidden="true">?</span> :
              !!spend && <i aria-hidden="true" style={{ height: `${100 * spend / peak!.spend!}%` }} />}
          </button>;
        })}
      </div>
      {tip && <div className="usage-tooltip" role="tooltip" style={{ left: `clamp(84px, ${tip.x}px, 100% - 84px)` }}>{tip.label}</div>}
    </div>
    <div className="usage-axis" aria-hidden="true">
      <span>{shortDay(days[0].day, true)}</span>
      {days.some(d => d.spend === undefined) && <span>? Unknown</span>}
      {days.length > 1 && <span>{shortDay(days.at(-1)!.day, true)}</span>}
    </div>
    <details ref={details} id="usage-daily-values">
      <summary>Daily values</summary>
      <div className="usage-values" tabIndex={0} role="region" aria-label="Daily values">
        <table aria-label="Daily estimated spend">
          <thead><tr>{["Date", "Known spend", "AI calls", "Unknown cost"].map(name =>
            <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{days.map(({ day, spend, count, incomplete }) => (
            <tr key={day} data-selected={selected === day || undefined} tabIndex={-1}
              ref={node => { if (node) rows.current.set(day, node); else rows.current.delete(day); }}
              onKeyDown={e => { if (e.key === "Escape") focusDate(day); }}>
              <th scope="row">{shortDay(day, true)}</th>
              <td>{money(spend)}</td><td>{number.format(count)}</td><td>{number.format(incomplete)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  </section>;
}

export function AgentUsage({ plan, children }: { plan: Plan; children: ReactNode }) {
  const today = useLocalDate();
  const [clearing, setClearing] = useState(false);
  const [local, setLocal] = useState(false);
  const imported = local ? undefined : plan.companionHistory;
  const [records, setRecords] = useRecords(plan, clearing, !imported);
  const [period, setPeriod] = useState("month");
  const [custom, setCustom] = useState({ first: today, last: today });
  const [grouping, setGrouping] = useState<Grouping>("feature");
  const [notice, setNotice] = useState("");
  const until = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const historyTitle = useRef<HTMLHeadingElement>(null);
  const previousEnd = shiftDay(today.slice(0, 8) + "01", -1);
  const { first, last } = period === "custom" ? custom :
    period === "month" ? { first: today.slice(0, 8) + "01", last: today } :
    period === "previous" ? { first: previousEnd.slice(0, 8) + "01", last: previousEnd } :
      { first: shiftDay(today, 1 - Number(period)), last: today };
  const entries = useMemo(() => {
    if (imported) return imported.status === "available" ? imported.usage.requests : undefined;
    if (!records) return;
    const cutoff = Number(localStorage.getItem(receiptCutoffKey));
    const receipts = savedUsage(plan, records.resumes ?? []).filter(row => row.time >= cutoff);
    return combine(receipts, records.log);
  }, [plan, records, imported]);
  const data = useMemo(() => entries && report(entries, first, last, grouping),
    [entries, first, last, grouping]);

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

  async function clearHistory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (clearing) return;
    if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") !== "clear") {
      dialog.current?.close();
      return;
    }
    setClearing(true);
    setNotice("");
    dialog.current?.close();
    try {
      const cutoff = Date.now();
      const log = await readLog("DELETE");
      if (!log) throw Error();
      localStorage.setItem(receiptCutoffKey, String(cutoff));
      setRecords({ ...records, log });
      setNotice("Usage history cleared.");
      historyTitle.current?.focus();
    } catch {
      setNotice("Could not finish clearing usage history. Try again.");
    } finally {
      setClearing(false);
    }
  }

  return <>
    <section className="panel usage" aria-labelledby="usage-title">
      <div className="setting-row usage-header">
        <div><h2 id="usage-title">AI usage</h2><p>{imported ? "Imported usage history." : "Usage recorded by OfferBond on this device."}</p></div>
        <div className="usage-period">
          <select aria-label="Date range" value={period} onChange={e => {
            if (e.target.value === "custom") setCustom({ first, last });
            setPeriod(e.target.value);
          }}>
            <option value="month">This month</option>
            {Object.entries(periods).map(([days, name]) => <option key={days} value={days}>{name}</option>)}
            <option value="previous">Last month</option>
            <option value="custom">Custom dates</option>
          </select>
          <small>{shortDay(first, first.slice(0, 4) !== last.slice(0, 4))}
            {first !== last && " – " + shortDay(last, true)} · Local time</small>
        </div>
      </div>
      {plan.companionHistory && <button type="button" className="quiet" onClick={() => setLocal(!local)}>
        {local ? "Show imported usage" : "Show local usage"}
      </button>}
      {period === "custom" && <form className="usage-custom" autoComplete="off" onSubmit={apply}>
        <label>From<input type="date" name="first" required max={today} defaultValue={first}
          onInput={() => until.current?.setCustomValidity("")} /></label>
        <label>Through<input ref={until} type="date" name="last" required max={today} defaultValue={last}
          onInput={() => until.current?.setCustomValidity("")} /></label>
        <button>Apply</button>
      </form>}
      <div role="status">
        {imported?.status === "unavailable" ? (
          <p className="usage-muted">Companion usage history was unavailable in the export.</p>
        ) : !data ? <p>Reading recorded usage…</p> : <>
          <dl className="usage-summary" aria-label="Usage summary">
            <div><dt>Estimated spend</dt><dd>{money(data.spend)}</dd>
              <small>{data.incomplete && data.spend !== undefined ? "Known costs only" : "USD"}</small></div>
            <div><dt>Total tokens</dt><dd><TokenCount value={data.tokens} /></dd>
              <small>{data.tokens === undefined ? "No complete token counts" : "Calls with complete counts"}</small></div>
            <div><dt>AI calls</dt><dd>{number.format(data.count)}</dd></div>
          </dl>
          {!!data.incomplete && <p className="usage-incomplete">{number.format(data.incomplete)} of {number.format(data.count)} AI calls have unknown costs.</p>}
          {imported?.status === "available" && <p className="usage-muted">Companion coverage began {shortDay(localDay(imported.usage.since), true)}.</p>}
          {!imported && !records?.log && <p className="usage-muted">Showing saved receipts only. The full usage log needs <code>npm run local</code>.</p>}
          {!imported && !records?.resumes && <p className="usage-muted">Could not read earlier resume evaluations.</p>}
        </>}
      </div>
      {data && (data.count ? <>
        <div className="setting-row usage-heading">
          <h3>Spend by {dimensions[grouping].toLowerCase()}</h3>
          <label>Group by <select aria-label="Group usage by" value={grouping}
            onChange={e => setGrouping(e.target.value as Grouping)}>
            {Object.entries(dimensions).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select></label>
        </div>
        <UsageRanking key={grouping} data={data} grouping={grouping} />
        <p className="usage-muted">Run counts and cost per run are unavailable when usage records don’t include run information.</p>
        <DailySpend key={first + last} days={data.days} />
        {!!data.floating.count && <FloatingUsageReport data={data.floating} companies={plan.companies} />}
      </> : <div className="usage-empty">
        <strong>{entries?.length ? "No usage in this date range" : "No usage history"}</strong>
        <p>{entries?.length ? "Choose a different date range." : "Usage appears after a recorded evaluation."}</p>
      </div>)}
    </section>
    {children}
    {!imported && <section className="panel usage-history" aria-labelledby="usage-history-title">
      <h2 ref={historyTitle} tabIndex={-1} id="usage-history-title">Usage history</h2>
      <div className="setting-row">
        <p>{records?.log ? "Clear recorded usage across all dates." : "Start the local server to clear usage history."}</p>
        <button type="button" disabled={!records?.log || !entries?.length || clearing}
          onClick={() => dialog.current?.showModal()}>Clear usage history</button>
      </div>
      <p role="status">{clearing ? "Clearing usage history…" : notice}</p>
      <dialog ref={dialog} aria-labelledby="clear-usage-title" aria-describedby="clear-usage-note">
        <form onSubmit={clearHistory}>
          <h2 id="clear-usage-title">Clear usage history?</h2>
          <p id="clear-usage-note">This clears the local usage log and removes earlier receipts from this report. Your evaluations stay saved.</p>
          <div className="actions">
            <button type="submit">Cancel</button>
            <button type="submit" value="clear" className="usage-confirm">Clear usage history</button>
          </div>
        </form>
      </dialog>
    </section>}
  </>;
}
