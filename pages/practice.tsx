import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { questions, type Workspace } from "../plan";

export default function Practice({ plan, save }: Workspace) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [initialCompany] = useState(plan.selected);
  const company = router.query.question ? initialCompany : plan.selected;
  const target = plan.companies.find((c) => c.id === company);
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
      <span className="caption">{target?.name ?? "Independent practice"}</span>
      <h1 tabIndex={-1}>{question?.title ?? "Choose a question"}</h1>
      {!target && (
        <p>
          Independent attempts stay separate from company plans.{" "}
          <Link href="/targets">Add a target</Link>
        </p>
      )}
      {question ? (
        <form
          className="panel editor"
          onSubmit={(event) => {
            event.preventDefault();
            const response = String(
              new FormData(event.currentTarget).get("response"),
            ).trim();
            if (!response)
              return setError("Write your response before saving.");
            const attempt = {
              id: crypto.randomUUID(),
              company,
              question: question.id,
              prompt: question.prompt,
              response,
              date: new Date().toISOString(),
            };
            if (
              save({
                ...plan,
                selected: company,
                attempts: [attempt, ...plan.attempts],
              })
            )
              void router.push("/");
            else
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
            <textarea name="response" required rows={7} />
          </label>
          <div className="actions">
            <button>
              <Check />
              Save attempt
            </button>
            <Link href="/practice">All questions</Link>
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      ) : (
        <section className="panel">
          <h2>Infrastructure practice</h2>
          <p>One exercise per planned area. Choose any to start.</p>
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
