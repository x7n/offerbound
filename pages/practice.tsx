import Link from "next/link";
import { useRouter } from "next/router";
import { useRef, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { questions, type Workspace } from "../plan";

export default function Practice({
  plan,
  save,
  onSaved,
}: Workspace & { onSaved: (message: string) => void }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [initialCompany, setCompany] = useState(plan.selected);
  const company = router.query.question ? initialCompany : plan.selected;
  const target = plan.companies.find((c) => c.id === company);
  const missing = company !== null && !target;
  const question = questions.find((q) => q.id === router.query.question);
  if (router.query.question !== undefined && !question)
    return (
      <>
        <h1 tabIndex={-1}>Question unavailable</h1>
        <Link href="/practice">All questions</Link>
      </>
    );

  return (
    <>
      <span className="caption">
        {missing
          ? "Target unavailable"
          : (target?.name ?? "Independent practice")}
      </span>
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
                This company is no longer saved. Your response is still here.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCompany(null);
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
            <Link href="/practice">All questions</Link>
          </div>
          <small>
            Save first, then open Attempts on Today for optional agent feedback.
          </small>
          {error && <p role="alert">{error}</p>}
        </form>
      ) : (
        <section className="panel">
          <h2>Infrastructure starter questions</h2>
          <p>Choose any question. Each covers one area of the starter set.</p>
          {questions.map((q) => (
            <Link
              className="row"
              href={"/practice?question=" + q.id}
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
