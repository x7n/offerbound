import { agenda } from "../today";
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
import type { TargetNavigation } from "../readiness";
import Intake from "../Intake";
import { questions } from "../plan";
import {
  readiness,
  practiceUrl,
  targetUrl,
  roleName,
} from "../readiness";

export default function Today(props: TargetNavigation) {
  const { plan } = props;
  const today = useLocalDate();
  const now = useLocalTime();
  const { attention, upcoming, through, drafts } = agenda(plan, today, now);
  const [first, ...later] = upcoming;
  const date = new Date(today + "T12:00");
  const range = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
  const target = plan.companies.find((c) => c.id === plan.selected);
  const role = target?.roles.find((r) => r.id === plan.selectedRole);
  const { history, areas, remaining, next: starter, goal } = readiness(plan, target, role);
  const tried = new Set(
    areas.filter((a) => a.attempts.length).map((a) => a.question.id),
  );
  const next = remaining[0]?.question;
  const round =
    !first && target && role ? preparation(target, role, plan, today, now).next : undefined;
  const empty = !target && !history.length;
  const [showIntake, setShowIntake] = useState(empty);
  if (empty && !showIntake) setShowIntake(true);
  const firstVisit =
    !plan.companies.length && !plan.attempts.length && !plan.connections.length;

  return (
    <>
      <div className="agenda">
        <div className="agenda-title">
          <h1 tabIndex={-1}>Today</h1>
          <time dateTime={today}>{date.toLocaleDateString("en-US", { dateStyle: "full" })}</time>
        </div>
        {attention.length ? (
          <section aria-labelledby="attention">
            <h2 id="attention">Needs your attention</h2>
            <div className="agenda-list">
              {attention.map((item, index) => (
                <article key={item.href}>
                  <div>
                    <strong><span>{item.date < today ? "Overdue since" : "Due today"} · {item.date}</span> {item.company}</strong>
                    <small>{item.context}</small>
                    {item.reason}
                  </div>
                  <Link className={index ? "secondary" : "primary"} href={item.href}>{item.action}</Link>
                </article>
              ))}
            </div>
          </section>
        ) : (
          <section>
            <h2>You’re caught up</h2>
            <p>Nothing needs a response today.</p>
          </section>
        )}
        {first && (
          <section aria-labelledby="coming">
            <div className="agenda-title">
              <h2 id="coming">Coming up</h2>
              {first.withinWeek && <small>Next 7 days · {range.format(date)} to {range.format(new Date(through + "T12:00"))}</small>}
            </div>
            <article className="hero">
              <span className="caption">Next interview</span>
              <h2>{first.title}</h2>
              <p><strong><time dateTime={first.date}>{first.when}</time></strong><br />{first.context} {first.hint}</p>
              <div className="actions">
                <Link className="primary" href={first.prepare}>Open preparation <ArrowRight /></Link>
                <Link className="secondary" href={first.href}>Open interview</Link>
              </div>
              <Orbit />
            </article>
            {!!later.length && (
              <div className="agenda-list">
                {later.map(item => (
                  <article key={item.href}>
                    <div><strong>{item.title}</strong><small>{item.context}</small></div>
                    <time dateTime={item.date}>{item.when}</time>
                    <Link className="secondary" href={item.prepare}>Prepare</Link>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
        {!!drafts.length && (
          <section aria-labelledby="drafts">
            <h2 id="drafts">Pick up where you left off</h2>
            <div className="agenda-list">
              {drafts.map(draft => (
                <article key={draft.href}>
                  <div><strong>{draft.title}</strong><small>{draft.context}</small></div>
                  <Link className="secondary" href={draft.href}>Resume draft</Link>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
      {first && empty && (
        <div className="actions">
          <Link href={practiceUrl(undefined, undefined, starter.question.id)}>Start practice <ArrowRight /></Link>
          <Link href="/targets">Switch target</Link>
        </div>
      )}
      {target && <Link href="/targets">{target.name} · Switch</Link>}
      {target && (
        <Link href={targetUrl(target, role)}>
          {role ? roleName(role) : "Whole company"} ·{" "}
          {goal
            ? (goal.date ?? "Flexible date") +
              (goal.hours ? " · " + goal.hours + " h/week" : "")
            : "View readiness"}
        </Link>
      )}
      {showIntake && (
        <Intake navigation={props} />
      )}
      {!first && <section className="hero">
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
              ? "Start with a sample question. Save your first response to see your progress here."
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
                : practiceUrl(target, role, starter.question.id)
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
          <Link className="connect" href="/agents">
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
                No starter attempts yet. Open a starter question from the coverage
                list and save a response to see it here.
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
