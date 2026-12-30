import Link from "next/link";
import { useRouter } from "next/router";
import { useRef, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Questions } from "../CompanyLibrary";
import { CompanyEditors } from "../CompanyEditor";
import { questions } from "../plan";

import {
  practiceUrl,
  roleName,
  sameRole,
  targetLink,
  type TargetNavigation,
} from "../readiness";

type Props = TargetNavigation & { onSaved: (message: string, pendingNavigation: boolean) => void };

export default function QuestionBank(props: Props) {
  const { query } = useRouter();
  if (query.question !== undefined) return <Starters {...props} />;
  const company = props.plan.companies.find(c => c.id === query.company);
  const role = company?.roles.find(r => r.id === query.role);
  const missing = (query.company !== undefined && !company) || (query.role !== undefined && !role) ||
    (query.goal !== undefined && (role ?? company)?.goal?.id !== query.goal);
  return (
    <CompanyEditors>
      <h1 tabIndex={-1}>Question Bank</h1>
      {missing ? <p>Target unavailable. <Link href="/practice">All questions</Link></p> : (
        <div className="stack">
          <Questions {...props} company={company} />
          {!query.answer && !query.draft && !query.category && !query.type && <Starters {...props} />}
        </div>
      )}
    </CompanyEditors>
  );
}

function Starters({
  plan,
  save,
  onSaved,
  onSaveError,
}: Props) {
  const router = useRouter();
  const [error, setError] = useState("");
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [independent, setIndependent] = useState(false);
  const query = router.query;
  const selected = plan.companies.find((c) => c.id === plan.selected);
  const selectedRole = selected?.roles.find(r => r.id === plan.selectedRole);
  const scope = selectedRole ?? selected;
  const selection = {
    company: plan.selected,
    role: plan.selectedRole,
    goal: scope?.goal?.id,
  };
  const [draftSelection] = useState(selection);
  const initial =
    query.company !== undefined
      ? {
          company: String(query.company),
          role: query.role?.toString(),
          goal: query.goal?.toString(),
        }
      : query.question !== undefined
        ? draftSelection
        : selection;
  const unscoped = query.company === undefined && query.question === undefined;
  const company = independent || query.independent || unscoped ? null : initial.company;
  const bank = query.from === "bank";
  const target = plan.companies.find((c) => c.id === company);
  const role = target?.roles.find((r) => r.id === initial.role);
  const [draftRole] = useState(role);
  const goal = (role ?? target)?.goal;
  const question = questions.find((q) => q.id === query.question);
  const back = bank ? "/practice" : practiceUrl(target, role);
  const roleChanged = !!question && !sameRole(role, draftRole);
  const missing =
    company !== null &&
    (!target ||
      (!!initial.role && !role) ||
      goal?.id !== initial.goal ||
      roleChanged);
  if (query.question !== undefined && !question)
    return (
      <>
        <h1 tabIndex={-1}>Question unavailable</h1>
        <Link href={back}>All questions</Link>
      </>
    );

  const history = plan.attempts.filter(a => a.company === company && a.role === role?.id);
  return (
    <section className={question ? undefined : "panel"}>
      {!question && <h2>Infrastructure starter questions</h2>}
      <span className="caption">
        {missing
          ? "Target unavailable"
          : (target?.name ?? "Independent practice")}
      </span>
      {target && !missing && (
        <Link {...targetLink({ plan, save, onSaveError }, target, role)}>
          {role ? roleName(role) : "Whole company"} ·{" "}
          {goal
            ? "Goal " + (goal.date ?? "· flexible date")
            : "General practice"}
        </Link>
      )}
      {question && <h1 tabIndex={-1}>{question.title}</h1>}
      {company === null && (
        <p>
          Independent attempts stay separate from company plans.{" "}
          {!question && (selected && !query.independent
            ? <Link href={practiceUrl(selected, selectedRole)}>
                Practice for {selected.name}{selectedRole ? " · " + roleName(selectedRole) : ""}
              </Link>
            : <Link href="/targets">Add a target</Link>)}
        </p>
      )}
      {question ? (
        <form
          className="panel editor"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending.current || missing) return;
            const response = String(
              new FormData(event.currentTarget).get("response"),
            ).trim();
            if (!response)
              return setError("Write your response before saving.");
            const attempt = {
              id: crypto.randomUUID(),
              assessments: [],
              company,
              role: role?.id,
              goal: goal?.id,
              question: question.id,
              prompt: question.prompt,
              response,
              date: new Date().toISOString(),
            };
            pending.current = true;
            setSaving(true);
            if (
              save({
                ...plan,
                ...(!bank && { selected: company, selectedRole: role?.id }),
                attempts: [attempt, ...plan.attempts],
              })
            ) {
              setError("");
              onSaved("Attempt saved.", true);
              void router
                .push("/")
                .catch(() => setError("Could not open Today."));
              return;
            }
            pending.current = false;
            setSaving(false);
            setError(
              "Could not save. Copy your response, check browser storage and try again.",
            );
          }}
        >
          <small>
            {question.area} · {question.minutes} min
          </small>
          <p>{question.prompt}</p>
          <label>
            Your response
            <textarea name="response" required rows={7} readOnly={saving} />
          </label>
          {missing && (
            <>
              <p role="alert">
                {roleChanged && draftRole
                  ? `Your original role (${roleName(draftRole)}) is no longer available.`
                  : "This practice focus is no longer available."}{" "}
                Your response is still here.
              </p>
              <button
                type="button"
                onClick={() => {
                  setIndependent(true);
                  setError("");
                }}
              >
                Move draft to independent practice
              </button>
            </>
          )}
          <div className="actions">
            <button disabled={saving || missing}>
              <Check />
              Save attempt
            </button>
            <Link href={back}>All questions</Link>
          </div>
          <small>
            Save first, then open Attempts on Today for optional agent feedback.
          </small>
          {error && <p role="alert">{error}</p>}
        </form>
      ) : missing ? (
        <Link href="/targets">Choose a target</Link>
      ) : (
        <>
          {questions.map((q) => (
            <Link
              className="row"
              href={practiceUrl(target, role, q.id) + (unscoped && !query.independent ? "&from=bank" : "")}
              key={q.id}
            >
              <span>
                {q.title}
                <small>
                  {q.area} · {q.minutes} min
                </small>
              </span>
              <ArrowRight />
            </Link>
          ))}
          {!!history.length && (
            <details>
              <summary>Starter history ({history.length})</summary>
              {history.map(a => (
                <div key={a.id} className="record">
                  <strong>{a.prompt}</strong>
                  <small>{new Date(a.date).toLocaleString()}</small>
                  <p className="response">{a.response}</p>
                  <Link href={"/assess?id=" + a.id}>Review attempt</Link>
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}
