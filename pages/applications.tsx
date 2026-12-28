import { SubmittedResume } from "../SubmittedResume";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  activeInterview,
  applicationLabel,
  interviewStatus,
  scheduleLabels,
  slot,
  type Application,
  type Scheduled,
} from "../interviews";
import { useLocalDate, useLocalTime } from "../LocalDate";
import type { Company, Workspace } from "../plan";
import { roleLabel, targetUrl } from "../readiness";

const filters = [
  "All statuses",
  "Not scheduled",
  "Scheduled",
  "Rescheduled",
  "Completed",
  "Cancelled",
  "Closed",
];

function filterHash(filter: string) {
  return filter === filters[0] ? "" : "#" + encodeURIComponent(filter);
}

function ApplicationRow({
  company,
  app,
  filter,
}: {
  company: Company;
  app: Application;
  filter: string;
}) {
  const today = useLocalDate();
  const now = useLocalTime();
  const role = company.roles.find((r) => r.id === app.role);
  const url =
    targetUrl(company, role) + "&view=Applications&application=" + app.id;
  const ordered = [...app.schedule].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.time ?? "24:00").localeCompare(b.time ?? "24:00"),
  );
  function upcoming(item: Scheduled) {
    return activeInterview(app, item, today, now);
  }
  const next = ordered.find(upcoming);
  const matches = ordered.filter((item) => interviewStatus(item) === filter);
  const candidates = matches.length ? matches : ordered;

  function interview(item: Scheduled) {
    const { label } = scheduleLabels(company, app, item);
    const stage = role?.stages?.find((s) =>
      s.interviews.some((r) => r.id === item.expected),
    );
    return (
      <Link key={item.id} href={url + "&interview=" + item.id + filterHash(filter)}>
        <span>
          {item === next && "Next · "}
          {interviewStatus(item)}
          <small>
            {slot(item)}
            {!item.time && " · Time unset"} · {label}
          </small>
          {stage && stage.order !== "Single" && (
            <small>
              {stage.name} · {stage.order}
            </small>
          )}
        </span>
      </Link>
    );
  }

  const latest = candidates.at(-1);
  const primary =
    candidates.find(upcoming) ??
    candidates.findLast((s) => s.date === latest?.date && s.time) ??
    latest;
  const others = ordered.filter((s) => s !== primary && s !== next);
  return (
    <article className="panel application-row">
      <div>
        <h2>{company.name}</h2>
        {applicationLabel(company, app)}
        <small>{roleLabel(company, app.role)}</small>
      </div>
      <div>
        <small>Application</small>
        <strong>{app.status}</strong>
        <SubmittedResume app={app} company={company} filter={filterHash(filter).slice(1)} />
        {app.followUp && !app.followUp.done && <small>Follow-up due · {app.followUp.date}</small>}
      </div>
      <div>
        <small>Interview</small>
        {primary ? interview(primary) : "Not scheduled"}
        {next && next !== primary && interview(next)}
        {!!others.length && (
          <details>
            <summary>Other interviews ({others.length})</summary>
            {others.map(interview)}
          </details>
        )}
      </div>
      <Link href={url + filterHash(filter)}>
        {ordered.length ? "Details" : "Schedule interview"}
      </Link>
    </article>
  );
}

export default function Applications({ plan }: Workspace) {
  const router = useRouter();
  const hash = router.asPath.split("#")[1];
  const filter = filters.find((value) => encodeURIComponent(value) === hash) ?? filters[0];
  const entries = plan.companies.flatMap((company) =>
    (company.applications ?? []).map((app) => ({ company, app })),
  );
  const visible = entries.filter(({ app }) => {
    if (filter === filters[0]) return true;
    if (filter === "Closed") return app.status === "Closed";
    if (filter === "Not scheduled") return !app.schedule.length;
    return app.schedule.some((item) => interviewStatus(item) === filter);
  });
  return (
    <>
      <h1 tabIndex={-1}>Applications</h1>
      {entries.length ? (
        <>
          <label>
            Interview status
            <select
              value={filter}
              onChange={(event) => {
                void router.replace(
                  "/applications" + filterHash(event.target.value),
                  undefined,
                  { scroll: false },
                );
              }}
            >
              {filters.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <div className="stack application-list">
            {visible.map(({ company, app }) => (
              <ApplicationRow
                key={company.id + app.id}
                company={company}
                app={app}
                filter={filter}
              />
            ))}
            {!visible.length && (
              <p className="panel">No applications match this status.</p>
            )}
          </div>
        </>
      ) : (
        <section className="panel">
          <h2>No applications recorded yet</h2>
          <p>
            After applying externally, record your application in the company’s
            Applications tab.
          </p>
          <Link href="/targets">View targets</Link>
        </section>
      )}
    </>
  );
}
