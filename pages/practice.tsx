import Link from "next/link";
import { useRouter } from "next/router";
import { useRef, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { questions } from "../plan";

import {
  practiceUrl,
  roleName,
  targetLink,
  type TargetNavigation,
} from "../readiness";

export default function Practice({
  plan,
  save,
  onSaved,
  onSaveError,
}: TargetNavigation & { onSaved: (message: string) => void }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [independent, setIndependent] = useState(false);
  const query = router.query;
  const selected = plan.companies.find((c) => c.id === plan.selected);
  const scope = plan.selectedRole
    ? selected?.roles.find((r) => r.id === plan.selectedRole)
    : selected;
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
  const company = independent || query.independent ? null : initial.company;
  const target = plan.companies.find((c) => c.id === company);
  const role = target?.roles.find((r) => r.id === initial.role);
  const [draftRole] = useState(role);
  const goal = (role ?? target)?.goal;
  const question = questions.find((q) => q.id === query.question);
  const roleChanged =
    !!question &&
    (role?.title !== draftRole?.title ||
      role?.level !== draftRole?.level ||
      role?.location !== draftRole?.location);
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
        <Link href={practiceUrl(target, role)}>All questions</Link>
      </>
    );

  return (
    <>
      <span className="caption">
        {missing
          ? "Target unavailable"
          : (target?.name ?? "Independent practice")}
      </span>
      {target && !missing && (
        <Link {...targetLink({ plan, save, onSaveError }, target, role)}>
          {role ? roleName(role) : "Whole company"} ·{" "}
          {goal ? "Goal " + goal.date : "General practice"}
        </Link>
      )}
      <h1 tabIndex={-1}>{question?.title ?? "Choose a question"}</h1>
      {company === null && (
        <p>
          Independent attempts stay separate from company plans.{" "}
          {!question && <Link href="/targets">Add a target</Link>}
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
                selected: company,
                selectedRole: role?.id,
                attempts: [attempt, ...plan.attempts],
              })
            ) {
              setError("");
              onSaved("Attempt saved.");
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
            <Link href={practiceUrl(target, role)}>All questions</Link>
          </div>
          <small>
            Save first, then open Attempts on Today for optional agent feedback.
          </small>
          {error && <p role="alert">{error}</p>}
        </form>
      ) : missing ? (
        <Link href="/targets">Choose a target</Link>
      ) : (
        <section className="panel">
          <h2>Infrastructure starter questions</h2>
          <p>Choose any question. Each covers one area of the starter set.</p>
          {questions.map((q) => (
            <Link
              className="row"
              href={practiceUrl(target, role, q.id)}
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
        </section>
      )}
    </>
  );
}
