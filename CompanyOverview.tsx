import Link from "next/link";
import { useLocalDate, useLocalTime } from "./LocalDate";
import {
  activeApplication,
  applicationLabel,
  nextAppointment,
  scheduleLabels,
} from "./interviews";
import {
  roleLabel,
  roleName,
  targetLink,
  targetUrl,
  type TargetNavigation,
} from "./readiness";
import type { Company } from "./plan";
import styles from "./Company.module.css";

export function CompanyOverview({
  company,
  navigation,
  addRole,
  question,
}: {
  company: Company;
  navigation: TargetNavigation;
  addRole: () => void;
  question: React.ReactNode;
}) {
  const today = useLocalDate();
  const now = useLocalTime();
  const active = company.applications?.filter(activeApplication) ?? [];
  const accepted = company.applications?.filter(a => a.status === "Accepted") ?? [];
  const displayed = [...active, ...accepted];
  const next = nextAppointment(company, navigation.plan, today, now);
  const labels = next && scheduleLabels(company, next.app, next.schedule);
  const date =
    next && new Date(next.schedule.date + "T" + (next.schedule.time ?? "12:00"));
  const applications = targetUrl(company) + "&view=Applications";
  const applicationUrl = (id: string, role: string) =>
    applications + "&role=" + role + "&application=" + id;
  const selectRole = (id: string) =>
    targetLink(navigation, company, company.roles.find(r => r.id === id)).onNavigate;
  const first = company.roles[0];
  if (
    !displayed.length &&
    (!first || (company.roles.length === 1 && !first.stages?.length))
  ) {
    return (
      <section className="panel">
        <h2>Get started</h2>
        <div className={styles.row}>
          <div>
            <strong>1. Add a role</strong>
            <small>
              {first
                ? roleName(first)
                : "Choose the role you’re targeting. Level is optional."}
            </small>
          </div>
          <button
            aria-label="Add role"
            className={first ? "quiet" : ""}
            onClick={addRole}
          >
            {first ? "Add another role" : "Add a role"}
          </button>
        </div>
        <div className={styles.row}>
          <div>
            <strong>2. Set up interview process</strong>
            <small>
              {first
                ? "Outline the expected stages whenever you’re ready."
                : "Available once you add a role."}
            </small>
          </div>
          {first && (
            <Link
              className="primary"
              {...targetLink(navigation, company, first)}
            >
              Set up interview process
            </Link>
          )}
        </div>
        <div className={styles.row}>
          Collect questions for the whole company or a specific role.{question}
        </div>
      </section>
    );
  }
  const applicationPanel = (
    <section className="panel">
      <div className="actions spread">
        <h2>{accepted.length ? "Applications" : "Active applications"}</h2>
        <Link href={applications}>View all</Link>
      </div>
      {displayed.map((a) => (
        <div className={styles.row} key={a.id}>
          <div>
            <Link href={applicationUrl(a.id, a.role)} onNavigate={selectRole(a.role)}>
              {applicationLabel(company, a)}
            </Link>
            <small>{roleLabel(company, a.role)}</small>
          </div>
          <span data-outcome={a.status}>{a.status}</span>
        </div>
      ))}
    </section>
  );
  return (
    <>
      {next && date && labels && (
        <section className={"panel " + styles.hero}>
          <time dateTime={next.schedule.date}>
            {date.toLocaleString("en-US", { month: "short" })}
            <b>{date.getDate()}</b>
            {date.getFullYear()}
          </time>
          <div>
            <span className="caption">Next interview</span>
            <h2>{labels.name}</h2>
            <p>
              {roleLabel(company, next.app.role)} ·{" "}
              {date.toLocaleString(undefined, { weekday: "long" })} ·{" "}
              {next.schedule.time ?? "Time pending"}{next.schedule.timeZone && " · " + next.schedule.timeZone}
            </p>
            <small>{labels.context}</small>
          </div>
          <Link
            className="primary"
            onNavigate={selectRole(next.app.role)}
            href={
              applicationUrl(next.app.id, next.app.role) +
              "&interview=" +
              next.schedule.id
            }
          >
            Open round →
          </Link>
        </section>
      )}
      <div className={styles.columns}>
        {!!active.length && applicationPanel}
        <section className="panel">
          <div className="actions spread">
            <h2>Roles</h2>
            <button className="quiet" onClick={addRole}>
              Add role
            </button>
          </div>
          {company.roles.map((r) => (
            <div className={styles.row} key={r.id}>
              <div>
                <Link
                  {...targetLink(navigation, company, r)}
                  aria-label={roleName(r)}
                >
                  {r.title}
                </Link>
                <small>
                  {[
                    r.level,
                    r.location,
                    r.stages?.length
                      ? r.stages.length +
                        (r.stages.length === 1
                          ? " expected stage"
                          : " expected stages")
                      : "Set up interview process",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </div>
              <Link
                {...targetLink(navigation, company, r)}
                aria-label={"View process for " + r.title}
              >
                View →
              </Link>
            </div>
          ))}
        </section>
        {!active.length && !!accepted.length && applicationPanel}
        {!displayed.length && (
          <section className="panel">
            <h2>Researching roles</h2>
            <p>
              Find a posting or log an application to start tracking interviews.
            </p>
            {question}
          </section>
        )}
      </div>
    </>
  );
}
