import Link from "next/link";
import { ArrowRight, Circle, CircleCheck, History, Layers } from "lucide-react";
import { questions, type Workspace } from "../plan";

export default function Today({ plan }: Workspace) {
  const target = plan.companies.find((c) => c.id === plan.selected);
  const history = plan.attempts.filter((a) => a.company === plan.selected);
  const tried = new Set(history.map((a) => a.question));
  const remaining = questions.filter((q) => !tried.has(q.id));
  const next = remaining[0];
  const empty = !target && !history.length;

  return (
    <>
      <div className="bar">
        <h1 tabIndex={-1}>Today</h1>
        {target && <Link href="/targets">{target.name} · Switch</Link>}
      </div>
      <section className="hero">
        <div aria-hidden="true" className="art">
          <i />
          <i />
          <i />
        </div>
        <span className="caption">
          {empty
            ? "Getting started"
            : next
              ? "Up next · " + next.minutes + " min"
              : "Starter set complete"}
        </span>
        <h2>
          {empty ? (
            <>
              Ready to <em>practice?</em>
            </>
          ) : (
            (next?.title ?? "Every area attempted")
          )}
        </h2>
        <p>
          {empty
            ? "Choose a starter question. Save your first response to see your progress here."
            : next
              ? "Try " + next.area.toLowerCase() + " to cover a new area."
              : "Revisit a question and try a different approach."}
        </p>
        <div className="actions">
          <Link
            className="primary"
            href={
              !empty && next ? "/practice?question=" + next.id : "/practice"
            }
          >
            {empty || next ? "Start practice" : "Practice again"}
            <ArrowRight />
          </Link>
          <Link href={!empty && next ? "/practice" : "/targets"}>
            {empty
              ? plan.companies.length
                ? "Switch target"
                : "Add a target"
              : next
                ? "All questions"
                : "Targets"}
          </Link>
        </div>
      </section>
      {!empty && (
        <div className="grid">
          <section className="panel">
            <h2>
              <Layers />
              Starter set coverage
            </h2>
            <p>
              {target?.name ?? "Independent practice"} ·{" "}
              {questions.length - remaining.length} of {questions.length} areas
              attempted
            </p>
            {questions.map((q) => (
              <Link
                key={q.id}
                className="row"
                href={"/practice?question=" + q.id}
              >
                {tried.has(q.id) ? <CircleCheck /> : <Circle />}
                {q.area}
                <small>{tried.has(q.id) ? "Attempted" : "To do"}</small>
              </Link>
            ))}
          </section>
          <section className="panel">
            <h2>
              <History />
              Attempts
            </h2>
            {!history.length && (
              <p>
                No attempts yet. Save a response in Practice to see it here.
              </p>
            )}
            {history.map((a) => (
              <details key={a.id}>
                <summary>
                  {questions.find((q) => q.id === a.question)?.title}
                  <small>{new Date(a.date).toLocaleString()}</small>
                </summary>
                <p>{a.prompt}</p>
                <div className="response">{a.response}</div>
              </details>
            ))}
            <small>Proficiency unassessed · Retention unknown</small>
          </section>
        </div>
      )}
    </>
  );
}
