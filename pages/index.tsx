import { nextAction } from "../today";
import { useWatchResults } from "../Monitoring";
import { useState } from "react";
import { useLocalDate, useLocalTime } from "../LocalDate";
import { preparation, recommendation } from "../interviews";
import Orbit from "../Orbit";
import Link from "next/link";
import {
  ArrowRight,
  Circle,
  CircleCheck,
  History,
  Layers,
  Target,
  BookOpen,
} from "lucide-react";
import Intake, { type IntakePageProps } from "../Intake";
import { questions } from "../plan";
import {
  readiness,
  practiceUrl,
  targetUrl,
  roleName,
} from "../readiness";

export default function Today(props: IntakePageProps & { hasDraft: boolean }) {
  const { plan } = props;
  const today = useLocalDate();
  const now = useLocalTime();
  const { results, nextMatch } = useWatchResults(props);
  const priority = nextAction(plan, today, now, nextMatch);
  const target = plan.companies.find((c) => c.id === plan.selected);
  const role = target?.roles.find((r) => r.id === plan.selectedRole);
  const { history, areas, remaining, goal } = readiness(plan, target, role);
  const tried = new Set(
    areas.filter((a) => a.attempts.length).map((a) => a.question.id),
  );
  const next = remaining[0]?.question;
  const round =
    !priority && target && role ? preparation(target, role, plan, today, now).next : undefined;
  const empty = !target && !history.length;
  const [showIntake, setShowIntake] = useState(empty);
  if (empty && !showIntake) setShowIntake(true);
  const firstVisit =
    !plan.companies.length && !plan.attempts.length && !plan.connections.length;

  return (
    <>
      <div className="bar">
        <h1 tabIndex={-1}>Today</h1>
        {target && <Link href="/targets">{target.name} · Switch</Link>}
      </div>
      {target && (
        <Link href={targetUrl(target, role)}>
          {role ? roleName(role) : "Whole company"} ·{" "}
          {goal
            ? (goal.date ?? "Flexible date") +
              (goal.hours ? " · " + goal.hours + " h/week" : "")
            : "View readiness"}
        </Link>
      )}
      {priority && (
        <section className="hero">
          <span className="caption">{priority.caption}</span>
          <h2>{priority.preparation && "Practice "}<em>{priority.title}</em></h2>
          <p>{priority.reason}</p>
          <div className="actions">
            {priority.href.startsWith("#") ? (
              <a className="primary" href={priority.href}>{priority.action}<ArrowRight /></a>
            ) : (
              <Link className="primary" href={priority.href}>{priority.action}<ArrowRight /></Link>
            )}
            {priority.preparation && (
              <Link className="secondary" href={priority.preparation}>Open preparation</Link>
            )}
          </div>
          <Orbit />
        </section>
      )}
      {results}
      {showIntake && (
        <Intake navigation={props} setHasDraft={props.setHasDraft} />
      )}
      {!priority && <section className="hero">
        <span className="caption">
          {round
            ? "Interview preparation"
            : empty
              ? "Getting started"
              : next
                ? "Up next  /  " + next.area + "  /  " + next.minutes + " min"
                : "Starter set complete"}
        </span>
        <h2>
          {round ? (
            <>
              Practice <em>{round.label}</em>
            </>
          ) : empty ? (
            <>
              Choose your first <em>practice question.</em>
            </>
          ) : next ? (
            <>
              {next.action} <em>{next.title.toLowerCase()}.</em>
            </>
          ) : (
            <>
              You’ve tried <em>every area.</em>
            </>
          )}
        </h2>
        <p>
          {round
            ? recommendation(round)
            : empty
              ? "Explore the starter set. Save your first response to see your progress here."
              : next
                ? next.preview
                : "Revisit a question and try a different approach."}
        </p>
        <div className="actions">
          <Link
            className="primary"
            href={
              round && target
                ? targetUrl(target, role)
                : practiceUrl(target, role, empty ? undefined : next?.id)
            }
          >
            {round
              ? "Open preparation"
              : empty || next
                ? "Start practice"
                : "Practice again"}
            <ArrowRight />
          </Link>
          <Link
            className="secondary"
            href={!empty && next ? practiceUrl(target, role) : "/targets"}
          >
            {!empty && next ? <BookOpen /> : <Target />}
            {empty
              ? plan.companies.length
                ? "Switch target"
                : "Set a target"
              : next
                ? "All questions"
                : "Targets"}
          </Link>
        </div>
        {firstVisit && (
          <Link
            className="connect"
            href="/agents"
            target={props.hasDraft ? "_blank" : undefined}
            rel={props.hasDraft ? "noopener" : undefined}
            aria-label={props.hasDraft ? "Connect a personal agent (opens in a new tab)" : undefined}
          >
            Connect a personal agent
          </Link>
        )}
        <Orbit />
      </section>}
      {!empty && (
        <div className="grid">
          <section className="panel coverage">
            <h2>
              <Layers />
              {goal ? "Goal coverage" : "Starter set coverage"}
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
                href={practiceUrl(target, role, q.id)}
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
                No starter attempts yet. Save a response in Practice to see it
                here.
              </p>
            )}
            {history.map((a) => (
              <details key={a.id}>
                <summary>
                  {questions.find((q) => q.id === a.question)?.title}
                  <small>
                    {goal && !a.goal && "Before goal · "}
                    {new Date(a.date).toLocaleString()}
                  </small>
                </summary>
                <p>{a.prompt}</p>
                <div className="response">{a.response}</div>
                <Link href={"/assess?id=" + a.id}>
                  {a.assessments.length
                    ? "Review assessment requests (" +
                      a.assessments.length +
                      ")"
                    : "Assess this attempt"}
                </Link>
              </details>
            ))}
            <small>
              {areas.some((a) => a.reviews.length)
                ? "See target for assessment evidence"
                : "Proficiency unassessed"}{" "}
              · Retention unknown
            </small>
          </section>
        </div>
      )}
    </>
  );
}
