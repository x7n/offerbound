import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";
import type { Workspace } from "../plan";
import { targetLink, targetUrl } from "../readiness";
import CompanyPage from "../CompanyPage";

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

function normalizeName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

type TargetsProps = Workspace & {
  onSaved: (message: string) => void;
  onSaveError: (message: string) => void;
  clearStatus: () => void;
};

export default function Targets(props: TargetsProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const { plan } = props;
  if (router.query.company !== undefined) {
    const company = plan.companies.find((c) => c.id === router.query.company);
    const role = company?.roles.find((r) => r.id === router.query.role);
    if (!company || (router.query.role !== undefined && !role))
      return (
        <>
          <h1 tabIndex={-1}>Target unavailable</h1>
          <Link href="/targets">All targets</Link>
        </>
      );
    return (
      <CompanyPage
        key={router.asPath}
        {...props}
        company={company}
        role={role}
      />
    );
  }
  return <Shortlist {...props} search={search} setSearch={setSearch} />;
}

function Shortlist({
  plan,
  save,
  onSaved,
  onSaveError,
  clearStatus,
  search,
  setSearch,
}: TargetsProps & { search: string; setSearch: (value: string) => void }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const query = normalizeName(value).toLowerCase();
  const matches = query
    ? catalog
        .filter((n) => n.toLowerCase().includes(query))
        .sort(
          (a, b) =>
            Number(b.toLowerCase().startsWith(query)) -
            Number(a.toLowerCase().startsWith(query)),
        )
        .slice(0, 5)
    : [];
  const expanded = open && !!matches.length;
  function choose(name: string) {
    setValue(name);
    setOpen(false);
    setIndex(-1);
  }
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const onComplete = (url: string) => {
      if (url === router.asPath) setSaving(false);
    };
    router.events.on("routeChangeComplete", onComplete);
    return () => router.events.off("routeChangeComplete", onComplete);
  }, [router.asPath, router.events]);

  function select(
    selected: string | null,
    companies = plan.companies,
    destination = "/practice",
  ) {
    setError("");
    if (!save({ ...plan, selected, selectedRole: undefined, companies })) {
      onSaveError("Could not save. Check browser storage and try again.");
      return false;
    }
    void router.push(destination).catch(() => {
      setSaving(false);
      setError("Could not open the page.");
    });
    return true;
  }

  const filtered = plan.companies.filter((c) =>
    normalizeName(c.name)
      .toLowerCase()
      .includes(normalizeName(search).toLowerCase()),
  );
  return (
    <>
      <span className="caption">Targets</span>
      <h1 className="target-title" tabIndex={-1}>
        Where would you <em>like to work?</em>
      </h1>
      <button
        className="jump-add"
        onClick={() => document.getElementById("company")?.focus()}
      >
        <Plus />
        Add company
      </button>
      <div className="grid shortlist">
        <section className="panel">
          <h2>Your targets · {plan.companies.length}</h2>
          {!!plan.companies.length && (
            <input
              type="search"
              aria-label="Search followed companies"
              placeholder="Search followed companies"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          {!filtered.length && (
            <p>
              {plan.companies.length
                ? "No matching companies."
                : "Follow a company to start preparing, even before there’s an opening."}
            </p>
          )}
          {filtered.map((c) => (
            <div className="company-row" key={c.id}>
              <Link {...targetLink({ plan, save, onSaveError }, c)}>
                <span className="monogram" aria-hidden="true">
                  {Array.from(c.name)[0]}
                </span>
                <span>
                  {c.name}
                  <small>
                    {c.roles.length
                      ? c.roles.length +
                        (c.roles.length === 1 ? " role" : " roles")
                      : "Company only"}
                  </small>
                </span>
                <ArrowRight />
              </Link>
              <button
                className="quiet"
                aria-label={
                  "Practice for " +
                  c.name +
                  (plan.selected === c.id && !plan.selectedRole
                    ? ", selected"
                    : "")
                }
                onClick={() => select(c.id)}
              >
                {plan.selected === c.id && !plan.selectedRole
                  ? "Selected · "
                  : ""}
                Practice
              </button>
            </div>
          ))}
          {!!plan.companies.length && (
            <button className="row" onClick={() => select(null)}>
              Independent practice
              <ArrowRight />
            </button>
          )}
        </section>
        <form
          className="panel"
          onSubmit={(event) => {
            event.preventDefault();
            if (saving) return;
            clearStatus();
            const name =
              catalog.find((n) => n.toLowerCase() === query) ??
              normalizeName(value);
            if (!name) return setError("Enter a company name.");
            if (
              plan.companies.some(
                (c) => normalizeName(c.name).toLowerCase() === query,
              )
            )
              return setError(
                "Already on your list. Choose the saved company.",
              );
            const company = { name, id: crypto.randomUUID(), roles: [] };
            const practice =
              (event.nativeEvent as SubmitEvent).submitter?.getAttribute(
                "value",
              ) === "practice";
            if (
              select(
                company.id,
                [...plan.companies, company],
                practice ? "/practice" : targetUrl(company),
              )
            ) {
              setSaving(true);
              onSaved("Saved target " + name + ".");
            }
          }}
        >
          <h2>Add a company</h2>
          <p>Choose a suggestion or enter a private name.</p>
          <label htmlFor="company">Company name</label>
          <input
            id="company"
            role="combobox"
            aria-autocomplete="list"
            aria-controls="matches"
            aria-expanded={expanded}
            aria-activedescendant={
              expanded && index >= 0 ? "match-" + index : undefined
            }
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setIndex(-1);
              setOpen(true);
              clearStatus();
              setError("");
            }}
            onBlur={() => {
              setOpen(false);
              setIndex(-1);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || saving) return;
              if (e.key === "Escape") {
                setOpen(false);
                setIndex(-1);
              }
              if (!matches.length) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setOpen(true);
                setIndex(
                  e.key === "ArrowDown"
                    ? (index + 1) % matches.length
                    : index <= 0
                      ? matches.length - 1
                      : index - 1,
                );
              }
              if (expanded && e.key === "Enter" && index >= 0) {
                e.preventDefault();
                choose(matches[index]);
              }
            }}
            readOnly={saving}
            required
            maxLength={100}
            autoComplete="off"
            placeholder="Try Stripe"
          />
          <ul
            id="matches"
            role="listbox"
            aria-label="Company suggestions"
            hidden={!expanded}
          >
            {matches.map((n, i) => (
              <li
                key={n}
                id={"match-" + i}
                role="option"
                aria-selected={index === i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(n)}
              >
                {n}
              </li>
            ))}
          </ul>
          <div className="actions">
            <button disabled={saving}>
              <Plus />
              Add target
            </button>
            <button disabled={saving} className="quiet" value="practice">
              Save and practice
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      </div>
    </>
  );
}
