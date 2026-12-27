import Link from "next/link";
import NameLookup, { normalizeName } from "./NameLookup";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Layers, Plus } from "lucide-react";
import type { Company, Role } from "./plan";
import {
  practiceUrl,
  readiness,
  proficiencyLabel,
  roleName,
  sameRole,
  targetLink,
  targetUrl,
  type TargetNavigation,
} from "./readiness";

const starterTitles = [
  "Software Engineer",
  "Infrastructure Engineer",
  "Site Reliability Engineer",
  "Platform Engineer",
  "Backend Engineer",
  "Frontend Engineer",
  "Full Stack Engineer",
  "Mobile Engineer",
  "Security Engineer",
  "Data Engineer",
  "Machine Learning Engineer",
  "Engineering Manager",
  "Product Manager",
  "Product Designer",
  "Data Scientist",
];

type DialogMode = "add" | "edit" | "goal";

export default function CompanyPage({
  plan,
  save,
  onSaveError,
  company,
  role,
  onSaved,
  clearStatus,
}: TargetNavigation & {
  company: Company;
  role?: Role;
  onSaved: (message: string) => void;
  clearStatus: () => void;
}) {
  const navigation = { plan, save, onSaveError };
  const router = useRouter();
  const { areas, remaining, next, goal } = readiness(plan, company, role);
  const fresh = !goal && remaining.length === areas.length;
  const focus = role ? roleName(role) : "Whole company";
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<{
    mode: DialogMode;
    role?: Role;
    goal?: Company["goal"];
  }>();
  const mode = draft?.mode;
  const draftRole = draft?.role;
  const draftGoal = draft?.goal;
  const roleChanged = !!draftRole && !sameRole(draftRole, role);
  const stale =
    roleChanged ||
    (mode === "goal" &&
      (draftGoal?.id !== goal?.id ||
        draftGoal?.date !== goal?.date ||
        draftGoal?.hours !== goal?.hours));
  const [error, setError] = useState("");
  const editing = mode === "edit" ? role : undefined;
  function open(nextMode: DialogMode) {
    clearStatus();
    setError("");
    setDraft({
      mode: nextMode,
      role: nextMode === "add" ? undefined : role,
      goal: nextMode === "goal" ? goal : undefined,
    });
  }
  useEffect(() => {
    if (mode) dialog.current?.showModal();
  }, [mode]);

  function submit(data: FormData) {
    if (!draft || stale) return;
    const field = (key: string) =>
      normalizeName(String(data.get(key) ?? ""));
    if (editing && plan.attempts.some((a) => a.role === editing.id))
      return setError(
        "This role has practice history. Add a separate role instead.",
      );
    let updated = company;
    let selected = role;
    if (mode === "goal") {
      const value = {
        id: draftGoal?.id ?? crypto.randomUUID(),
        date: field("date"),
        hours: Number(field("hours")),
      };
      if (role) selected = { ...role, goal: value };
      else updated = { ...company, goal: value };
    } else {
      const title = field("title");
      if (!title) return setError("Enter a role title.");
      selected = {
        ...editing,
        id: editing?.id ?? crypto.randomUUID(),
        title,
        level: field("level"),
        location: field("location"),
      };
      const entry = selected;
      if (
        company.roles.some(
          (r) =>
            r.id !== editing?.id &&
            r.title.toLowerCase() === entry.title.toLowerCase() &&
            r.level.toLowerCase() === entry.level.toLowerCase() &&
            r.location.toLowerCase() === entry.location.toLowerCase(),
        )
      )
        return setError("This role is already saved.");
    }
    if (selected) {
      const entry = selected;
      updated = {
        ...company,
        roles:
          mode === "add"
            ? [...company.roles, entry]
            : company.roles.map((r) => (r.id === entry.id ? entry : r)),
      };
    }
    if (
      !save({
        ...plan,
        companies: plan.companies.map((c) =>
          c.id === company.id ? updated : c,
        ),
        selected: company.id,
        selectedRole: selected?.id,
      })
    )
      return setError("Could not save. Check browser storage and try again.");
    dialog.current?.close();
    onSaved(mode === "goal" ? "Preparation goal saved." : "Target role saved.");
    void router.replace(targetUrl(updated, selected));
  }

  return (
    <>
      <Link href="/targets">
        <ArrowLeft />
        All targets
      </Link>
      <h1 className="target-title" tabIndex={-1}>
        {company.name}
      </h1>
      <div className="actions scopes">
        <Link
          {...targetLink(navigation, company)}
          aria-current={!role ? "page" : undefined}
        >
          Whole company
        </Link>
        {company.roles.map((r) => (
          <Link
            key={r.id}
            {...targetLink(navigation, company, r)}
            aria-current={role?.id === r.id ? "page" : undefined}
          >
            {roleName(r)}
          </Link>
        ))}
        <button className="quiet" onClick={() => open("add")}>
          <Plus />
          Add role
        </button>
      </div>
      <div className="grid shortlist">
        <section className="panel">
          <h2>
            <Layers />
            {role ? "Role" : "Company"} readiness
          </h2>
          <div className="actions">
            <strong>{focus}</strong>
            {role && !plan.attempts.some((a) => a.role === role.id) && (
              <button className="quiet" onClick={() => open("edit")}>
                Edit role
              </button>
            )}
          </div>
          <div className="goal-status">
            {goal ? (
              <strong>
                Ready by{" "}
                <time dateTime={goal.date}>
                  {new Date(goal.date + "T00:00:00").toLocaleDateString(
                    undefined,
                    { dateStyle: "medium" },
                  )}
                </time>{" "}
                · {goal.hours} {goal.hours === 1 ? "hour" : "hours"} per week
              </strong>
            ) : (
              <strong>No goal yet</strong>
            )}
            <p>{proficiencyLabel(areas)}</p>
            {!goal && (
              <p>
                Choose a date and weekly time budget to track new practice for
                this focus.
              </p>
            )}
            <button
              className={goal ? "quiet" : ""}
              onClick={() => open("goal")}
            >
              {goal ? "Edit goal" : "Set a goal"}
            </button>
          </div>
          {!fresh && (
            <>
              <strong>
                Practice coverage · {areas.length - remaining.length} of{" "}
                {areas.length} areas
              </strong>
              <div className="meter" aria-hidden="true">
                {areas.map((a) => (
                  <span
                    key={a.question.id}
                    className={a.attempts.length ? "filled" : ""}
                  />
                ))}
              </div>
              <small>
                Infrastructure starter set · Only saved responses count.
              </small>
              {areas.map(({ question, attempts, reviews, feedback }) => (
                <div key={question.id} className="area">
                  <strong>{question.area}</strong>
                  <small>
                    {attempts.length
                      ? attempts.length + " attempted"
                      : "Not attempted"}
                  </small>
                  {!reviews.length ? (
                    <small>Proficiency unassessed</small>
                  ) : (
                    <>
                      <small>
                        Proficiency · {reviews.length} with agent feedback
                      </small>
                      <p>{reviews[0].review.feedback?.finding}</p>
                      <small>
                        {reviews[0].review.assistance} ·{" "}
                        {new Date(reviews[0].review.date).toLocaleDateString()}
                      </small>
                    </>
                  )}
                  {!goal && !!feedback.length && (
                    <small>
                      General feedback on {feedback.length}{" "}
                      {feedback.length === 1 ? "attempt" : "attempts"} · See
                      review history
                    </small>
                  )}
                  {!!attempts.length && (
                    <details>
                      <summary>Review attempts ({attempts.length})</summary>
                      {attempts.map((a) => (
                        <Link key={a.id} href={"/assess?id=" + a.id}>
                          {question.title} · {new Date(a.date).toLocaleString()}
                        </Link>
                      ))}
                    </details>
                  )}
                </div>
              ))}
              <small>
                Retention unknown. Feedback applies to the submitted answer and
                does not establish independent proficiency.
              </small>
            </>
          )}
        </section>
        <div className="stack">
          <section className="panel next-up">
            <span className="caption">
              Next practice · {next.question.minutes} min
            </span>
            <h2>{next.question.title}</h2>
            <p>
              {remaining.length
                ? next.question.area +
                  (goal
                    ? " has no saved response for the current goal."
                    : " has no saved response for this focus.")
                : next.reviews.length
                  ? "Revisit this area after feedback."
                  : "Try this area again, then review your response on Today."}
            </p>
            <Link
              className={goal ? "primary" : ""}
              href={practiceUrl(company, role, next.question.id)}
            >
              Start practice
              <ArrowRight />
            </Link>
          </section>
        </div>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="edit-title"
        onClose={() => setDraft(undefined)}
      >
        <form
          key={mode}
          onSubmit={(e) => {
            e.preventDefault();
            submit(new FormData(e.currentTarget));
          }}
        >
          <h2 id="edit-title">
            {mode === "goal"
              ? "Preparation goal"
              : editing
                ? "Edit role"
                : "Add role"}
          </h2>
          {mode === "goal" ? (
            <>
              <p>{draftRole ? roleName(draftRole) : "Whole company"}</p>
              <label>
                Ready by
                <input
                  type="date"
                  name="date"
                  min={new Date().toLocaleDateString("sv-SE")}
                  required
                  defaultValue={draftGoal?.date}
                />
              </label>
              <label>
                Hours per week
                <input
                  type="number"
                  name="hours"
                  min="0.5"
                  max="80"
                  step="0.5"
                  required
                  defaultValue={draftGoal?.hours ?? 4}
                />
              </label>
            </>
          ) : (
            <>
              <p>
                Use a saved title or a general suggestion, or enter your own.
                Suggestions do not indicate openings.
              </p>
              <NameLookup
                name="title"
                label="Role title"
                initial={draftRole?.title}
                known={company.roles.map((r) => r.title)}
                suggestions={starterTitles}
                placeholder="Try Software Engineer"
                onChange={() => setError("")}
              />
              <label>
                Level (optional)
                <input
                  name="level"
                  maxLength={80}
                  defaultValue={draftRole?.level}
                  onChange={() => setError("")}
                />
              </label>
              <label>
                Location (optional)
                <input
                  name="location"
                  maxLength={80}
                  defaultValue={draftRole?.location}
                  onChange={() => setError("")}
                />
              </label>
            </>
          )}
          {stale ? (
            <p role="alert">
              This {roleChanged ? "role" : "goal"} changed in another tab.
              Copy your entries, then cancel and reopen the dialog to see the
              latest values.
            </p>
          ) : (
            error && <p role="alert">{error}</p>
          )}
          <div className="actions">
            <button disabled={stale}>
              {mode === "goal" ? "Save goal" : "Save role"}
            </button>
            <button
              type="button"
              className="quiet"
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
