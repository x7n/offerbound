import { compareTargets, initialFilters, priorities, targetStatus, targetStatuses } from "../targetList";
import styles from "../Targets.module.css";
import { useRef, useState, useEffect } from "react";
import { useRouter } from "next/router";
import { ArrowRight, Plus, BookOpen, ChevronRight, ListPlus } from "lucide-react";
import Link from "next/link";
import NameLookup, { normalizeName } from "../NameLookup";
import type { Workspace, Company } from "../plan";
import {
  practiceUrl,
  roleName,
  targetLink,
  targetUrl,
} from "../readiness";
import { attachRole, matches } from "../postings";
import CompanyMark from "../CompanyMark";
import CompanyPage, { starterTitles } from "../CompanyPage";
import { CompanyEditors } from "../CompanyEditor";

const catalog = [
  "Airbnb",
  "Amazon",
  "Anthropic",
  "Apple",
  "Asana",
  "Atlassian",
  "Block",
  "Cloudflare",
  "Coinbase",
  "Databricks",
  "Datadog",
  "DoorDash",
  "Figma",
  "GitHub",
  "Google",
  "HubSpot",
  "Linear",
  "Meta",
  "Microsoft",
  "Netflix",
  "Notion",
  "NVIDIA",
  "OpenAI",
  "Ramp",
  "Reddit",
  "Salesforce",
  "Shopify",
  "Slack",
  "Snowflake",
  "Stripe",
  "Uber",
  "Vercel",
  "Workday",
  "Zoom",
  "Adobe",
  "AMD",
  "Cisco",
  "Cohere",
  "Dropbox",
  "Instacart",
  "Intuit",
  "Lyft",
  "MongoDB",
  "Oracle",
  "Pinterest",
  "Square",
  "Twilio",
  "Wealthsimple",
  "Waymo",
  "Walmart Global Tech",
  "Roblox",
  "Snap",
  "LinkedIn",
  "Palantir",
].sort();

type TargetsProps = Workspace & {
  filters: typeof initialFilters;
  setFilters: (value: typeof initialFilters) => void;
  onSaved: (message: string, pendingNavigation: boolean) => void;
  onSaveError: (message: string) => void;
  clearStatus: () => void;
};

export default function Targets(props: TargetsProps) {
  const router = useRouter();
  const { plan } = props;
  if (router.query.company !== undefined) {
    const company = plan.companies.find((c) => c.id === router.query.company);
    const role = company?.roles.find((r) => r.id === router.query.role);
    return (
      <CompanyEditors>
        {!company || (router.query.role !== undefined && !role) ? (
          <>
            <h1 tabIndex={-1}>Target unavailable</h1>
            <Link href="/targets">All targets</Link>
          </>
        ) : (
          <CompanyPage {...props} company={company} role={role} />
        )}
      </CompanyEditors>
    );
  }
  return <Shortlist {...props} />;
}

function Shortlist({
  plan,
  save,
  onSaved,
  onSaveError,
  clearStatus,
  filters,
  setFilters,
}: TargetsProps) {
  const router = useRouter();
  const [companyName, setCompanyName] = useState<string>();
  const [standalone, setStandalone] = useState(false);
  const { view } = filters;
  const { search, status } = filters[view];
  const archived = view === "archived";
  function filter(changes: Partial<typeof filters.active>) {
    setFilters({ ...filters, [view]: { ...filters[view], ...changes } });
  }
  const adding = companyName !== undefined;
  const existing = companyName
    ? plan.companies.find((c) => matches(c.name, companyName))
    : undefined;
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (adding)
      document.querySelector<HTMLInputElement>("#add-company input")?.focus();
  }, [adding, standalone]);
  function cancel() {
    setStandalone(false);
    setCompanyName(undefined);
    setError("");
    opener.current?.focus();
  }
  function navigationError(message: string) {
    setError("");
    onSaveError(message);
  }
  const navigation = { plan, save, onSaveError: navigationError };
  async function practice(selected: string | null) {
    if (!await save({ ...plan, selected, selectedRole: undefined })) {
      navigationError("Could not save. Check browser storage and try again.");
      return;
    }
    void router
      .push(selected ? practiceUrl(plan.companies.find(c => c.id === selected)) : "/practice")
      .catch(() => navigationError("Could not open Question Bank."));
  }
  async function add(data: FormData) {
    if (saving) return;
    clearStatus();
    const value = normalizeName(companyName ?? "");
    const query = value.toLowerCase();
    const title = normalizeName(String(data.get("title") ?? ""));
    const level = normalizeName(String(data.get("level") ?? ""));
    if (level && !title) return setError("Enter a role for this level.");
    if (standalone) {
      if (!title) return setError("Enter a role.");
      const roles = plan.standaloneRoles ?? [];
      if (roles.some((r) => matches(r.title, title)))
        return setError("This role is already saved.");
      const role = { id: crypto.randomUUID(), title, level, location: "" };
      setSaving(true);
      const saved = await save({ ...plan, standaloneRoles: [...roles, role] });
      setSaving(false);
      if (!saved) return setError("Could not save. Check browser storage and try again.");
      setFilters({ ...filters, view: "active", active: initialFilters.active });
      cancel();
      onSaved("Saved target " + title + ".", false);
      return;
    }
    if (!value) return setError("Enter a company name.");
    if (existing?.archived) return setError("Already on your list. Check Archived.");
    if (existing && !title)
      return setError("Already on your list. Choose the saved company.");
    const name = catalog.find((n) => n.toLowerCase() === query) ?? value;
    const priority = priorities.find(p => p === data.get("priority"));
    let company: Company = existing ?? { name, id: crypto.randomUUID(), roles: [], priority };
    let role;
    if (title && level) {
      const candidates = company.roles.filter(r => matches(r.title, title) && matches(r.level, level));
      role = candidates.find(r => !r.location) ?? (candidates.length === 1 ? candidates[0] : undefined);
      if (!role && candidates.length)
        return setError("Several locations match. Choose the role in the company workspace.");
      if (!role) {
        role = { id: crypto.randomUUID(), title, level, location: "" };
        company = { ...company, roles: [...company.roles, role] };
      }
    } else if (title) {
      ({ company, role } = attachRole(company, title));
    }
    setSaving(true);
    if (
      !await save({
        ...plan,
        selected: company.id,
        selectedRole: role?.id,
        companies: existing
          ? plan.companies.map((c) => (c === existing ? company : c))
          : [...plan.companies, company],
      })
    ) {
      setSaving(false);
      return setError("Could not save. Check browser storage and try again.");
    }
    setFilters({ ...filters, view: "active", active: initialFilters.active });
    onSaved("Saved target " + company.name + ".", true);
    void router
      .push(targetUrl(company, role))
      .catch(() => onSaveError("Saved, but could not open the company."))
      .finally(() => {
        setSaving(false);
        setCompanyName(undefined);
      });
  }

  const query = normalizeName(search).toLowerCase();
  const contains = (name: string) => normalizeName(name).toLowerCase().includes(query);
  const archivedCount = plan.companies.filter(c => c.archived).length;
  const filtered = plan.companies
    .filter(c => !!c.archived === archived && (!status || targetStatus(c) === status) &&
      (contains(c.name) || c.roles.some(r => contains(r.title + " " + r.level))))
    .sort(compareTargets);
  const visibleRoles = archived || status ? [] :
    plan.standaloneRoles?.filter(r => contains(r.title + " " + r.level)) ?? [];
  return (
    <>
      <span className="caption">Targets</span>
      <div className="target-heading">
        <h1 className="target-title" tabIndex={-1}>
          Where would you <em>like to work?</em>
        </h1>
        <button
          ref={opener}
          aria-expanded={adding}
          aria-controls="add-company"
          onClick={() => {
            if (adding) return cancel();
            clearStatus();
            setCompanyName("");
          }}
        >
          <Plus aria-hidden="true" />
          Add target
        </button>
      </div>
      <div id="add-company">
        {adding && (
          <form
            className="panel"
            aria-label="Add a target"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing && !saving)
                cancel();
            }}
            onSubmit={(e) => {
              e.preventDefault();
              add(new FormData(e.currentTarget));
            }}
          >
            <p>{standalone ? "Save a role without a company." : "Only the company name is required. You can add roles later."}</p>
            <div className={styles.fields}>
              {!standalone && <div>
                <NameLookup
                  label="Company name"
                  name="company"
                  suggestions={catalog}
                  placeholder="Try Stripe"
                  readOnly={saving}
                  onChange={(value) => {
                    setCompanyName(value);
                    clearStatus();
                    setError("");
                  }}
                />
              </div>}
              <div>
                <NameLookup
                  label={standalone ? "Role title" : "Role (optional)"}
                  name="title"
                  required={standalone}
                  known={existing?.roles.map((r) => r.title)}
                  suggestions={starterTitles}
                  placeholder="Try Software Engineer"
                  readOnly={saving}
                  onChange={() => {
                    clearStatus();
                    setError("");
                  }}
                />
              </div>
              <label>Level (optional)
                <input name="level" maxLength={80} readOnly={saving} onChange={() => setError("")} />
              </label>
              {!standalone && <label hidden={!!existing}>Priority (optional)
                <select name="priority" disabled={saving || !!existing}>
                  <option value="">Unset</option>
                  {priorities.map(p => <option key={p}>{p}</option>)}
                </select>
              </label>}
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              <button disabled={saving}>Save target</button>
              {!standalone && !companyName && <button type="button" className="quiet" onClick={() => {
                setStandalone(true);
                setError("");
              }}>Save a role only</button>}
              <button
                className="quiet"
                type="button"
                disabled={saving}
                onClick={cancel}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
      <div className={styles.tools}>
        <div>
          <button aria-pressed={!archived} onClick={() => setFilters({ ...filters, view: "active" })}>
            Active · {plan.companies.length - archivedCount + (plan.standaloneRoles?.length ?? 0)}
          </button>
          <button aria-pressed={archived} onClick={() => setFilters({ ...filters, view: "archived" })}>
            Archived · {archivedCount}
          </button>
        </div>
        <div>
          <input type="search" aria-label="Search targets" placeholder="Search" value={search}
            onChange={e => filter({ search: e.target.value })} />
          <select aria-label="Filter by status" value={status} onChange={e => filter({ status: e.target.value })}>
            <option value="">All statuses</option>
            {targetStatuses.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      <section className={styles.list + " full-width"} aria-label="Companies">
        <span className={styles.hidden} aria-live="polite">{filtered.length + visibleRoles.length} targets</span>
        {!!filtered.length && <div className={styles.labels} aria-hidden="true">
          <span>Company</span><span>Priority ↓</span><span>Status</span><span>Roles</span>
        </div>}
        {!filtered.length && !visibleRoles.length && (
          <div className={styles.empty}>
            {search || status ? <>
              No matching companies.
              <button className="quiet" onClick={() => filter(initialFilters.active)}>Clear filters</button>
            </> : archived ? "No archived targets." : "Add a target company to start preparing."}
          </div>
        )}
        {filtered.map(c => {
          const stage = targetStatus(c);
          const bars = c.priority ? priorities.length - priorities.indexOf(c.priority) : 0;
          const selected = plan.selected === c.id && !plan.selectedRole;
          return (
            <article className={styles.row} key={c.id}>
              <div className={styles.person}>
                <CompanyMark company={c} />
                <div>
                  <Link className={styles.name} {...targetLink(navigation, c)} aria-label={c.name + " · View company"}>
                    {c.name}
                  </Link>
                  {c.cooldown && <div className={styles.cooldown}>
                    {c.cooldown.reapply ? <>Reapply <time dateTime={c.cooldown.reapply}>
                      {new Date(c.cooldown.reapply + "T12:00").toLocaleDateString("en-US", {
                        month: "short", day: "numeric", year: "numeric",
                      })}
                    </time></> : "Cooldown unconfirmed"} · {c.cooldown.scope}
                  </div>}
                </div>
              </div>
              <span className={styles.priority}>
                <span className={styles.hidden}>Priority </span>
                {c.priority && <span className={styles.bars} aria-hidden="true">
                  {[1, 2, 3].map(n => <i key={n} className={n <= bars ? styles.on : ""} />)}
                </span>}
                {c.priority ?? "Unset"}
              </span>
              <span className={styles.status} data-stage={stage}>{stage}</span>
              <div className={styles.roles}>
                {!c.roles.length && "No roles yet"}
                {c.roles.slice(0, 2).map(r => (
                  <Link key={r.id} {...targetLink(navigation, c, r)}>
                    {r.title.includes("·") || r.level.includes("·") ||
                      c.roles.some(other => other !== r &&
                        matches(other.title, r.title) && matches(other.level, r.level))
                      ? roleName(r)
                      : <>{r.title}{r.level && <span> · {r.level}</span>}</>}
                  </Link>
                ))}
                {c.roles.length > 2 && <Link className={styles.more} {...targetLink(navigation, c)}>+{c.roles.length - 2} more</Link>}
              </div>
              <div className={styles.actions}>
                <Link href={targetUrl(c) + "&addRole=1"} aria-label="Add role" title={"Add role at " + c.name}><ListPlus /></Link>
                <button className="quiet" aria-label={"Practice for " + c.name + (selected ? ", selected" : "")}
                  title="Practice" onClick={() => practice(c.id)}>
                  <BookOpen />{selected && <span className={styles.hidden}>Selected</span>}
                </button>
                <ChevronRight aria-hidden="true" />
              </div>
            </article>
          );
        })}
        {visibleRoles.map(r => <article key={r.id} className={styles.empty}>
          <strong>{r.title.includes("·") || r.level.includes("·")
            ? roleName(r)
            : r.title + (r.level && " · " + r.level)}</strong>
          <small>Role only</small>
        </article>)}
      </section>
      <button className="quiet" onClick={() => practice(null)}>Independent practice <ArrowRight /></button>
    </>
  );
}
