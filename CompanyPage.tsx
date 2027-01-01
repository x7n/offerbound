import { useLocalDate } from "./LocalDate";
import { Runbook, Questions, questionView } from "./CompanyLibrary";
import styles from "./Company.module.css";
import { CompanyOverview } from "./CompanyOverview";
import { targetStatus, priorities } from "./targetList";
import { Editor } from "./CompanyEditor";
import { Openings, Applications, ApplicationEditor } from "./CompanyJobs";
import CompanyMark from "./CompanyMark";
import InterviewProcess from "./InterviewProcess";
import type { ProcessRequest } from "./ProcessEditor";
import { put } from "./CompanyEditor";
import Link from "next/link";
import NameLookup, { normalizeName, roleKey } from "./NameLookup";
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
  setupOrigin,
  setupUrl,
  targetLink,
  targetUrl,
  type TargetNavigation,
} from "./readiness";

export const starterTitles = [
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
  onSaved: (message: string, pendingNavigation: boolean) => void;
  clearStatus: () => void;
}) {
  const today = useLocalDate();
  const navigation = { plan, save, onSaveError };
  const router = useRouter();
  const { areas, remaining, next, goal } = readiness(plan, company, role);
  const outcome = company.archived ? "Archived"
    : company.applications?.some(a => a.status === "Accepted") ? "Accepted" : targetStatus(company);
  const views = { Runbook, Questions, Openings, Applications };
  const rememberedRole = company.roles.find(r => r.id === plan.selectedRole);
  const processRole = role ?? rememberedRole ?? company.roles[0];
  const view = String(router.query.view ?? (role ? "Process" : "Overview"));
  const activeProcess = view === "Process" && role ? {
    href: router.asPath,
    onNavigate: (event: { preventDefault: () => void }) => event.preventDefault(),
  } : undefined;
  const bankView = view === "Questions" ? questionView(plan, company, router) : undefined;
  const [entry] = useState(() => bankView?.resolve());
  const origin = setupOrigin(company, router.query, entry?.open);
  const processLink = activeProcess ?? targetLink(navigation, company, processRole, origin);
  const View = Object.hasOwn(views, view)
    ? views[view as keyof typeof views]
    : null;
  const context = {
    ...navigation,
    origin,
    bankView,
    entry,
    company,
    update: (updated: Company, resolvedPosting?: string) => {
      clearStatus();
      const saved = save({
        ...plan,
        companies: put(plan.companies, updated),
        pendingLinks: plan.pendingLinks?.filter((url) => url !== resolvedPosting),
      });
      function report(ok: boolean) {
        if (ok) onSaved("Saved in this browser.", false);
        else onSaveError("Could not save. Check storage and reopen after changes in another tab.");
        return ok;
      }
      return typeof saved === "boolean" ? report(saved) : saved.then(report);
    },
  };
  const hasProcess =
    role &&
    (role.stages?.length ||
      company.applications?.some(
        (a) => a.role === role.id && a.schedule.length,
      ));
  const fresh = !goal && remaining.length === areas.length;
  const focus = role ? roleName(role) : "Whole company";
  const dialog = useRef<HTMLDialogElement>(null);
  const processDraft = useRef<ProcessRequest | null>(null);
  const [draft, setDraft] = useState<{
    mode: DialogMode;
    role?: Role;
    goal?: Company["goal"];
    date?: string;
  } | undefined>(router.query.addRole === "1" ? { mode: "add" } : undefined);
  const mode = draft?.mode;
  const draftRole = draft?.role;
  const draftGoal = draft?.goal;
  const roleChanged = !!draftRole && !sameRole(draftRole, role);
  const stale =
    roleChanged ||
    (!!draft &&
      mode !== "add" &&
      (draftGoal?.id !== goal?.id ||
        draftGoal?.date !== goal?.date ||
        draftGoal?.hours !== goal?.hours));
  const [error, setError] = useState("");
  const linked =
    role &&
    (plan.attempts.some((a) => a.role === role.id) ||
      company.practice?.some((a) => a.role === role.id) ||
      company.sessions?.some((s) => s.role === role.id) ||
      company.questions?.some((q) => q.roles.includes(role.id)) ||
      company.openings?.some((o) => o.role === role.id) ||
      company.applications?.some((a) => a.role === role.id) ||
      role.stages?.some((s) =>
        s.interviews.some((r) => company.reuse?.some((l) => l.round === r.id)),
      ));
  const editing = mode === "edit" ? role : undefined;
  function open(nextMode: DialogMode) {
    clearStatus();
    setError("");
    setDraft(
      nextMode === "add" ? { mode: nextMode } : { mode: nextMode, role, goal, date: goal?.date },
    );
  }
  useEffect(() => {
    if (mode) dialog.current?.showModal();
  }, [mode]);

  async function submit(data: FormData) {
    if (!draft || stale) return;
    const field = (key: string) => normalizeName(String(data.get(key) ?? ""));
    if (editing && linked)
      return setError(
        "This role has linked history. Add a separate role instead.",
      );
    let updated = company;
    let selected = role;
    if (mode === "goal") {
      if (!field("date") && !field("hours"))
        return setError(
          "Choose a date or a weekly budget, or cancel to keep your current plan.",
        );
      const value = {
        id: draftGoal?.id ?? crypto.randomUUID(),
        date: field("date") || undefined,
        hours: Number(field("hours")) || undefined,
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
      const key = roleKey(selected);
      if (company.roles.some(r => r.id !== editing?.id && roleKey(r) === key))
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
    const running = mode === "goal" && role ? processDraft.current : null;
    if (
      !await save({
        ...plan,
        companies: plan.companies.map((c) =>
          c.id === company.id ? updated : c,
        ),
        selected: company.id,
        selectedRole: selected?.id ?? rememberedRole?.id,
      }, running?.isCurrent() ? isCurrent => { running.isCurrent = isCurrent; } : undefined)
    )
      return setError("Could not save. Check browser storage and try again.");
    dialog.current?.close("saved");
    onSaved(
      mode === "goal" ? "Preparation goal saved." : "Target role saved.",
      mode !== "goal",
    );
    if (mode !== "goal") void router.replace(setupUrl(updated, selected, origin));
  }

  const goalPanel = (
    <div className="goal-status">
      {goal ? (
        <strong>
          {goal.date ? (
            <>
              Ready by{" "}
              <time dateTime={goal.date}>
                {new Date(goal.date + "T00:00:00").toLocaleDateString(
                  undefined,
                  { dateStyle: "medium" },
                )}
              </time>
            </>
          ) : (
            "Flexible date"
          )}{" "}
          ·{" "}
          {goal.hours ? (
            <>
              {goal.hours} {goal.hours === 1 ? "hour" : "hours"} per week
            </>
          ) : (
            "Flexible budget"
          )}
        </strong>
      ) : (
        <strong>No goal yet</strong>
      )}
      <p>
        {hasProcess
          ? "Interview proficiency unassessed"
          : proficiencyLabel(areas)}
      </p>
      {!goal && <p>A target date and weekly time budget are optional.</p>}
      <button className={goal ? "quiet" : ""} onClick={() => open("goal")}>
        {goal ? "Edit goal" : "Set a goal"}
      </button>
    </div>
  );
  return (
    <div className={styles.workspace}>
      <Link href="/targets"><ArrowLeft /> All targets</Link>
      <div className={styles.title}>
        <div className="actions">
          <CompanyMark company={company} large />
          <h1 className="target-title" tabIndex={-1}>{company.name}</h1>
          <span data-outcome={outcome}>{outcome}</span>
        </div>
        <div className="actions">
          <Editor quiet title="Manage priority" action="Save priority" label={(company.priority ? company.priority + " priority" : "Priority") + " ▾"}
            submit={get => context.update({...company,priority: priorities.find(p => p === get("priority"))})}>
            <label>Priority<select name="priority" defaultValue={company.priority ?? ""}>
              <option value="">Unset</option>{priorities.map(p => <option key={p}>{p}</option>)}
            </select></label>
          </Editor>
          <Link className={styles.outline} href={setupUrl(company, role, origin, "Openings")}>
            {origin ? "Return to opening" : "Find openings"}
          </Link>
          <ApplicationEditor {...context} quick />
        </div>
      </div>
      {company.cooldown && <small>{company.cooldown.reapply ? "Reapply " + company.cooldown.reapply : "Cooldown unconfirmed"} · {company.cooldown.scope} · {company.cooldown.source}</small>}
      <nav aria-label="Company views" className={styles.tabs}>
        {["Overview","Process","Questions","Applications","Runbook","Openings"].map(v => (
          <Link key={v}
            onNavigate={v === "Process" ? processLink.onNavigate :
              v === "Overview" && role ? targetLink(navigation, company, role, undefined, targetUrl(company)).onNavigate : undefined}
            href={v === "Process" ? processLink.href + (processRole ? "" : "&view=Process") :
              v === "Overview" ? targetUrl(company) : setupUrl(company, role, origin, v)}
            aria-current={v === view ? "page" : undefined}>
            {v === "Process" ? "Interview Process" : v}
          </Link>
        ))}
      </nav>
      {View ? (
        <View key={company.id} {...context} />
      ) : view === "Process" && !role ? (
        <section className="panel">
          <h2>Interview process</h2>
          {company.roles.length ? company.roles.map(r => (
            <Link key={r.id} {...targetLink(navigation,company,r)}>{roleName(r)}</Link>
          )) : <p>Add a role to set up its expected interview stages.</p>}
          <button onClick={() => open("add")}>Add role</button>
        </section>
      ) : (
        <>
          {!role && <CompanyOverview company={company} navigation={navigation} addRole={() => open("add")}
            question={<Questions {...context} triggerOnly />} />}
          <div className="actions scopes">

            <Link
              {...targetLink(navigation, company)}
              aria-current={!role ? "page" : undefined}
            >
              Whole company
            </Link>
            {role && company.roles.map((r) => (
              <Link
                key={r.id}
                {...(activeProcess && role.id === r.id ? activeProcess : targetLink(navigation, company, r))}
                aria-current={role.id === r.id ? "page" : undefined}
              >
                {roleName(r)}
              </Link>
            ))}
            {role && <button className="quiet" onClick={() => open("add")}><Plus />Add role</button>}
            {role && !linked && <button className="quiet" onClick={() => open("edit")}>Edit role</button>}
          </div>
          {role && (
            <InterviewProcess
              key={role.id}
              {...context}
              role={role}
              processDraft={processDraft}
              goalPanel={goalPanel}
            />
          )}
          <div className="grid shortlist">
            <section className="panel">
              <h2>
                <Layers />
                {hasProcess ? "Starter set" : role ? "Role" : "Company"}{" "}
                readiness
              </h2>
              <div className="actions">
                <strong>{focus}</strong>

              </div>
              {!hasProcess && goalPanel}{" "}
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
                            {new Date(
                              reviews[0].review.date,
                            ).toLocaleDateString()}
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
                              {question.title} ·{" "}
                              {new Date(a.date).toLocaleString()}
                            </Link>
                          ))}
                        </details>
                      )}
                    </div>
                  ))}
                  <small>
                    Retention unknown. Feedback applies to the submitted answer
                    and does not establish independent proficiency.
                  </small>
                </>
              )}
            </section>
            <div className="stack">
              <section className="panel next-up">
                <span className="caption">
                  {hasProcess ? "Infrastructure starter" : "Next practice"} ·{" "}
                  {next.question.minutes} min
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
                  {hasProcess ? "Starter practice" : "Start practice"}
                  <ArrowRight />
                </Link>
              </section>
            </div>
          </div>
        </>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="edit-title"
        onClose={(event) => {
          setDraft(undefined);
          if (
            router.query.addRole === "1" &&
            event.currentTarget.returnValue !== "saved"
          )
            void router.replace(targetUrl(company, role));
        }}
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
          {draft?.mode === "goal" ? (
            <>
              <p>{draftRole ? roleName(draftRole) : "Whole company"}</p>
              <label>
                Ready by
                <input
                  type="date"
                  name="date"
                  min={draftGoal?.date && draft.date === draftGoal.date && draft.date < today
                    ? draft.date
                    : today}
                  value={draft.date ?? ""}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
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
                  defaultValue={draftGoal?.hours}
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
              This {roleChanged ? "role" : "goal"} changed in another tab. Copy
              your entries, then cancel and reopen the dialog to see the latest
              values.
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
    </div>
  );
}
