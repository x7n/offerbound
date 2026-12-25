import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { ArrowRight, Plus } from "lucide-react";
import type { Workspace } from "../plan";

function normalizeName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

export default function Targets({
  plan,
  save,
  onSaved,
  onSaveError,
  clearStatus,
}: Workspace & {
  onSaved: (message: string) => void;
  onSaveError: (message: string) => void;
  clearStatus: () => void;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const onComplete = (url: string) => {
      if (url === router.asPath) setSaving(false);
    };
    router.events.on("routeChangeComplete", onComplete);
    return () => router.events.off("routeChangeComplete", onComplete);
  }, [router.asPath, router.events]);

  function select(selected: string | null, companies = plan.companies) {
    setError("");
    if (!save({ ...plan, selected, companies })) {
      onSaveError("Could not save. Check browser storage and try again.");
      return false;
    }
    void router.push("/practice").catch(() => {
      setSaving(false);
      setError("Could not open Practice.");
    });
    return true;
  }

  return (
    <>
      <h1 tabIndex={-1}>Targets</h1>
      <div className="grid">
        <form
          className="panel"
          onSubmit={(event) => {
            event.preventDefault();
            if (saving) return;
            clearStatus();
            const name = normalizeName(
              String(new FormData(event.currentTarget).get("company")),
            );
            if (!name) return setError("Enter a company name.");
            if (
              plan.companies.some(
                (c) => normalizeName(c.name).toLowerCase() === name.toLowerCase(),
              )
            )
              return setError(
                "Already on your list. Choose the saved company.",
              );
            const company = { name, id: crypto.randomUUID() };
            if (select(company.id, [...plan.companies, company])) {
              setSaving(true);
              onSaved(`Saved target ${name}.`);
            }
          }}
        >
          <h2>Add a target</h2>
          <p>
            Save a company to use the infrastructure starter set for that target. No open role needed.
          </p>
          <label>
            Company name
            <input
              name="company"
              onChange={() => {
                clearStatus();
                setError("");
              }}
              readOnly={saving}
              required
              maxLength={100}
              autoComplete="off"
              placeholder="Cedar Harbor"
            />
          </label>
          <button disabled={saving}>
            <Plus />
            Save and practice
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
        <section className="panel">
          <h2>My companies</h2>
          {!plan.companies.length && <p>No targets yet.</p>}
          {plan.companies.map((c) => (
            <button className="row" key={c.id} onClick={() => select(c.id)}>
              <span>
                {c.name}
                {plan.selected === c.id && <small>Selected</small>}
              </span>
              <ArrowRight />
            </button>
          ))}
          {plan.companies.length > 0 && (
            <button className="row" onClick={() => select(null)}>
              Independent practice
              <ArrowRight />
            </button>
          )}
        </section>
      </div>
    </>
  );
}
