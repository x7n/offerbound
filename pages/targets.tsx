import { useRef, useState, useEffect } from "react";
import { useRouter } from "next/router";
import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";
import NameLookup, { normalizeName } from "../NameLookup";
import type { Workspace, Company, Role } from "../plan";
import {
  targetLink,
  targetUrl,
  readiness,
  roleName,
  proficiencyLabel,
} from "../readiness";
import CompanyPage from "../CompanyPage";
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
  search: string;
  setSearch: (value: string) => void;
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
  search,
  setSearch,
}: TargetsProps) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (adding)
      document.querySelector<HTMLInputElement>("#add-company input")?.focus();
  }, [adding]);
  function cancel() {
    setAdding(false);
    setError("");
    opener.current?.focus();
  }
  function navigationError(message: string) {
    setError("");
    onSaveError(message);
  }
  const navigation = { plan, save, onSaveError: navigationError };
  function practice(selected: string | null) {
    if (!save({ ...plan, selected, selectedRole: undefined })) {
      navigationError("Could not save. Check browser storage and try again.");
      return;
    }
    void router
      .push("/practice")
      .catch(() => navigationError("Could not open Practice."));
  }
  function add(data: FormData) {
    if (saving) return;
    clearStatus();
    const value = normalizeName(String(data.get("company") ?? ""));
    const query = value.toLowerCase();
    if (!value) return setError("Enter a company name.");
    if (
      plan.companies.some((c) => normalizeName(c.name).toLowerCase() === query)
    )
      return setError("Already on your list. Choose the saved company.");
    const name = catalog.find((n) => n.toLowerCase() === query) ?? value;
    const company = { name, id: crypto.randomUUID(), roles: [] };
    if (
      !save({
        ...plan,
        selected: company.id,
        selectedRole: undefined,
        companies: [...plan.companies, company],
      })
    )
      return setError("Could not save. Check browser storage and try again.");
    setSaving(true);
    onSaved("Saved target " + name + ".", true);
    void router
      .push(targetUrl(company))
      .catch(() => onSaveError("Saved, but could not open the company."))
      .finally(() => {
        setSaving(false);
        setAdding(false);
      });
  }

  function summary(company: Company, role?: Role) {
    const { goal, areas, remaining } = readiness(plan, company, role);
    return (
      <span className="scope-summary">
        <span>{role ? roleName(role) : "Whole company"}</span>
        <span>
          {goal
            ? goal.date
              ? "Ready by " + goal.date
              : "Flexible date"
            : "No goal yet"}
        </span>
        {(goal || remaining.length < areas.length) && (
          <span>
            {areas.length - remaining.length} of {areas.length} areas practiced
          </span>
        )}
        <span>{proficiencyLabel(areas)}</span>
      </span>
    );
  }

  const filtered = plan.companies.filter((c) =>
    normalizeName(c.name)
      .toLowerCase()
      .includes(normalizeName(search).toLowerCase()),
  );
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
            setAdding(true);
          }}
        >
          <Plus />
          Add company
        </button>
      </div>
      <div id="add-company">
        {adding && (
          <form
            className="panel composer"
            aria-label="Add a company"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing && !saving)
                cancel();
            }}
            onSubmit={(e) => {
              e.preventDefault();
              add(new FormData(e.currentTarget));
            }}
          >
            <h2>Add a company</h2>
            <p>Choose a suggestion or enter a private name.</p>
            <NameLookup
              label="Company name"
              name="company"
              suggestions={catalog}
              placeholder="Try Stripe"
              readOnly={saving}
              onChange={() => {
                clearStatus();
                setError("");
              }}
            />
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              <button disabled={saving}>Add target</button>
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
      <section className="panel companies">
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
          <article className="company-row" key={c.id}>
            <div className="company-heading">
              <Link {...targetLink(navigation, c)}>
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
                <span className="view-company">
                  View company <ArrowRight />
                </span>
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
                onClick={() => practice(c.id)}
              >
                {plan.selected === c.id && !plan.selectedRole
                  ? "Selected · "
                  : ""}
                Practice
              </button>
            </div>
            {summary(c)}
            {c.roles.map((r) => (
              <Link key={r.id} {...targetLink(navigation, c, r)}>
                {summary(c, r)}
              </Link>
            ))}
          </article>
        ))}
        <button className="row" onClick={() => practice(null)}>
          Independent practice
          <ArrowRight />
        </button>
      </section>
    </>
  );
}
