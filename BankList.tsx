import { useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ChevronRight, Search } from "lucide-react";
import styles from "./Bank.module.css";
import { categoryLabels } from "./runbook";
import { questionTypes, type Prompt, type Session } from "./interviews";
import { roleName } from "./readiness";
import type { Company, Role } from "./plan";

const pageSize = 8;
export type BankQuery = Record<string, string | undefined>;
export type BankNotice = { text: string; question?: string; previous?: BankQuery };
export const noFilters: BankQuery = {
  q: undefined, type: undefined, company: undefined, category: undefined, page: undefined,
  role: undefined, goal: undefined, independent: undefined,
};
export function bankFilters(query: Record<string, string | string[] | undefined>): BankQuery {
  return Object.fromEntries(Object.keys(noFilters).map(key => [key, query[key]?.toString()]));
}
export function bankPage(index: number) {
  const page = Math.floor(index / pageSize) + 1;
  return page > 1 ? String(page) : undefined;
}

type Row = {
  question: Prompt;
  ownerName?: string;
  roleNames?: string;
  companies?: string;
  saved?: Session;
  eligible: boolean;
  roles?: Role[];
  history: ReactNode;
  edit: ReactNode;
  practice: (saved?: Session, role?: string) => void;
};

// Keep the first and last page reachable without letting a long bank wrap.
function pageNumbers(page: number, last: number) {
  return Array.from({ length: last }, (_, i) => i + 1)
    .filter(n => last <= 7 || n === 1 || n === last || Math.abs(n - page) <= 1);
}

export function BankList({ add, rows, total, context, page: requested, turn, search, onSearch, company, type, category,
  filters, companies, onFilter, clear, notice, view, restore, children, catalogTypes, hasCatalogResults }: {
  add: ReactNode;
  catalogTypes: string[];
  hasCatalogResults: boolean;
  rows: Row[];
  total: number;
  context: string;
  page: number;
  turn: (page: number) => Promise<unknown>;
  search: string;
  onSearch: (text: string) => void;
  company: string;
  type: string;
  category: string;
  filters: ReadonlyMap<string, string>;
  companies: Company[];
  onFilter: (changes: BankQuery) => Promise<unknown>;
  clear: () => Promise<unknown>;
  notice?: BankNotice;
  view: (question: string) => void;
  restore: (previous: BankQuery) => void;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState<string>();
  const [open, setOpen] = useState(false);
  const last = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(last, Math.max(1, Math.trunc(requested) || 1));
  const start = (page - 1) * pageSize;
  const active = [company, type, category].filter(Boolean).length;
  const numbers = pageNumbers(page, last);

  function toggle(id: string, button: HTMLElement) {
    // Closing an earlier row must not move the row being opened.
    const top = button.getBoundingClientRect().top;
    flushSync(() => setExpanded(expanded === id ? undefined : id));
    scrollBy(0, button.getBoundingClientRect().top - top);
  }
  function chooseRole(id: string) {
    flushSync(() => setExpanded(id));
    document.getElementById("roles-" + id)?.querySelector("button")?.focus();
  }
  function goTo(next: number) {
    setExpanded(undefined);
    void turn(next).then(() => {
      document.querySelector<HTMLElement>("#bank-rows button")?.focus({ preventScroll: true });
      document.getElementById("bank-summary")?.scrollIntoView({ block: "start" });
    });
  }
  function reset() {
    void clear().then(() => document.getElementById("bank-search")?.focus());
  }

  return <>
    <div className={styles.title}>
      <h1 tabIndex={-1}>Question Bank</h1>
      {add}
    </div>
    <section className={"panel full-width " + styles.panel} aria-label="Questions">
      <div className={styles.filters} data-open={open}>
        <label className={styles.search}>
          <span>Search</span>
          <Search aria-hidden="true" />
          <input id="bank-search" type="search" autoComplete="off" placeholder="Search questions"
            aria-label="Search questions" value={search} onChange={e => onSearch(e.target.value)} />
        </label>
        <button className={styles.more} aria-expanded={open} aria-controls="bank-type bank-company bank-category"
          onClick={() => setOpen(!open)}>Filters{active ? ` (${active})` : ""}</button>
        <label>Type
          <select id="bank-type" aria-label="Filter by type" value={type}
            onChange={e => void onFilter({ type: e.target.value || undefined,
              ...(e.target.value && e.target.value !== "Behavioral" && { category: undefined }) })}>
            <option value="">All types</option>
            {[...new Set([...questionTypes, ...catalogTypes])].map(t => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>Company
          <select id="bank-company" aria-label="Filter by company" value={company}
            onChange={e => {
              const next = companies.find(c => c.id === e.target.value);
              void onFilter({ company: next?.id, goal: next?.goal?.id, role: undefined, independent: undefined });
            }}>
            <option value="">All companies</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Behavioral category
          <select id="bank-category" aria-label="Filter by behavioral category" value={category}
            disabled={!!type && type !== "Behavioral"}
            onChange={e => void onFilter({ category: e.target.value || undefined })}>
            <option value="">All categories</option>
            {category && !Object.hasOwn(categoryLabels, category) &&
              <option value={category}>{filters.get(category)}</option>}
            {Object.entries(categoryLabels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </div>
      <div className={styles.summary} id="bank-summary">
        <span aria-live="polite">
          <b>{rows.length ? `${start + 1}–${Math.min(rows.length, start + pageSize)} of ${rows.length}` : "0"}
            {rows.length === 1 ? " question" : " questions"}</b> · {context}
        </span>
        {(!!active || !!search) && <button className="quiet" onClick={reset}>Clear filters</button>}
      </div>
      <div aria-live="polite" id="bank-notice" tabIndex={-1} className={styles.notice}>
        {notice && <>
          {notice.text}
          {notice.question && <button className="quiet" onClick={() => {
            setExpanded(notice.question);
            view(notice.question!);
          }}>View question</button>}
          {notice.previous && <button className="quiet" onClick={() => restore(notice.previous!)}>
            Restore previous results
          </button>}
        </>}
      </div>
      <div id="bank-rows">
        {rows.slice(start, start + pageSize).map(({ question: q, saved, eligible, roles, ...row }) => {
          const shown = expanded === q.id;
          const named = q.companies !== "all" && row.companies;
          const action = saved ? "Resume" : "Practice";
          return <article key={q.id} className={styles.item}>
            <button className={styles.toggle} id={"details-" + q.id} aria-expanded={shown}
              aria-controls={"info-" + q.id} aria-label={`Details: ${q.text} · ${q.type}`}
              onClick={e => toggle(q.id, e.currentTarget)}>
              <ChevronRight aria-hidden="true" />
              <b>{q.text}</b>
              <span className={styles.meta}>
                <span className={styles.kind}>{q.type}</span>
                <span className={styles.scope}><span>Local</span>{named && <span> · {named}</span>}</span>
              </span>
            </button>
            {eligible ? <button className={styles.begin} id={"question-" + q.id}
              aria-label={`${action}: ${q.text}`}
              onClick={() => roles ? chooseRole(q.id) : row.practice(saved)}>{action}</button>
              : <small>View only</small>}
            <div className={styles.info} id={"info-" + q.id} hidden={!shown}>
              {shown && <>
                <p className={styles.prompt}>{q.text}</p>
                {q.detail && <p>{q.detail}</p>}
                <p>{["Local question", q.source, row.companies, row.roleNames].filter(Boolean).join(" · ")}</p>
                {!!(q.categoryIds?.length || q.tags?.length) && <div className="question-tags">
                  {q.categoryIds?.map(id => <small key={id}>{categoryLabels[id]}</small>)}
                  {q.tags?.map(tag => <small key={tag.id}>{tag.label}</small>)}
                </div>}
                <small>
                  {!eligible ? "Practice is unavailable for this question type." : [context,
                    saved ? "Draft saved" : !row.history && "No saved responses",
                    saved && saved.question.version !== q.version && `Saved question v${saved.question.version ?? 1}`,
                  ].filter(Boolean).join(" · ")}
                </small>
                {eligible && roles && <div className="actions" id={"roles-" + q.id}>
                  <small>Choose a role at {row.ownerName} to practice</small>
                  {roles.map(r => <button key={r.id} className={styles.begin}
                    onClick={() => row.practice(undefined, r.id)}>{roleName(r)}</button>)}
                </div>}
                {row.history}
                {row.edit}
              </>}
            </div>
          </article>;
        })}
      </div>
      {!rows.length && !hasCatalogResults && <div className={styles.empty}>
        {total ? <>
          <strong>No questions match your search or filters.</strong>
          <p>Try another phrase or reset the list.</p>
          <button className={styles.begin} onClick={reset}>Show all questions</button>
        </> : <>
          <strong>No questions yet.</strong>
          <p>Add a question to practice it here or for a company.</p>
        </>}
      </div>}
      {last > 1 && <nav className={styles.pager} aria-label="Question pages">
        <span>Page {page} of {last}</span>
        <div>
          <button disabled={page === 1} onClick={() => goTo(page - 1)}>Previous</button>
          {numbers.map((n, i) => <span key={n} className={styles.number}>
            {i > 0 && n - numbers[i - 1] > 1 && <span aria-hidden="true">…</span>}
            <button aria-label={"Page " + n} aria-current={n === page ? "page" : undefined}
              onClick={() => goTo(n)}>{n}</button>
          </span>)}
          <span className={styles.position}>Page {page} of {last}</span>
          <button disabled={page === last} onClick={() => goTo(page + 1)}>Next</button>
        </div>
      </nav>}
      {children}
    </section>
  </>;
}
