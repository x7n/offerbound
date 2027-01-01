import { SubmittedResume } from "../SubmittedResume";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  activeInterview,
  applicationLabel,
  applicationFilter,
  applicationFilters,
  filterHash,
  compareSlots,
  interviewStatus,
  localSlotDate,
  scheduleLabels,
  slot,
  type Application,
  type Scheduled,
} from "../interviews";
import { useLocalTime } from "../LocalDate";
import type { Company, Workspace } from "../plan";
import { roleLabel, targetUrl } from "../readiness";

function ApplicationRow({
  company,
  app,
  filter,
}: {
  company: Company;
  app: Application;
  filter: string;
}) {
  const now = useLocalTime();
  const role = company.roles.find((r) => r.id === app.role);
  const url =
    targetUrl(company, role) + "&view=Applications&application=" + app.id;
  const ordered = [...app.schedule].sort(compareSlots);
  function upcoming(item: Scheduled) {
    return activeInterview(app, item, now);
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
          <span className="status" data-outcome={interviewStatus(item)}>
            {item === next && "Next · "}
            {interviewStatus(item)}
          </span>
          <small>
            {slot(item)}
            {!item.time && " · Time unset"} · {label}
            {item.onsite && " · Onsite: " + item.onsite}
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
  const latestDay = latest && localSlotDate(latest);
  const primary =
    candidates.find(upcoming) ??
    candidates.findLast((s) => s.time && localSlotDate(s) === latestDay) ??
    latest;
  const others = ordered.filter((s) => s !== primary && s !== next);
  return (
    <tr>
      <td>
        <h2>{company.name}</h2>
        <small>{roleLabel(company, app.role)}</small>
        <small>{applicationLabel(company, app)}</small>
      </td>
      <td>
        <span className="mobile-label" aria-hidden="true">Application status</span>
        <span className="status" data-outcome={app.status}>{app.status}</span>
        <SubmittedResume app={app} company={company} list="global" filter={filter} />
        {app.followUp && !app.followUp.done && <small>Follow-up due · {app.followUp.date}</small>}
      </td>
      <td>
        <span className="mobile-label" aria-hidden="true">Interview status</span>
        {primary ? interview(primary) : (
          <span className="status caution">Not scheduled</span>
        )}
        {next && next !== primary && interview(next)}
        {!!others.length && (
          <details>
            <summary>Other interviews ({others.length})</summary>
            {others.map(interview)}
          </details>
        )}
      </td>
      <td>
        <Link href={url + filterHash(filter)}>
          {ordered.length ? "Details" : "Schedule interview"}
        </Link>
      </td>
    </tr>
  );
}

export default function Applications({ plan }: Workspace) {
  const router = useRouter();
  const filter = applicationFilter(router.asPath);
  const entries = plan.companies.flatMap((company) =>
    (company.applications ?? []).map((app) => ({ company, app })),
  );
  const visible = entries.filter(({ app }) => {
    if (filter === applicationFilters[0]) return true;
    if (filter === "Closed") return app.status === "Closed";
    if (filter === "Not scheduled") return !app.schedule.length;
    return app.schedule.some((item) => interviewStatus(item) === filter);
  });
  return (
    <>
      <div className="application-heading full-width">
        <h1 tabIndex={-1}>Applications</h1>
        {!!entries.length && (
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
              {applicationFilters.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {visible.length ? (
        <table className="application-table" aria-label="Applications">
          <thead>
            <tr>
              <th scope="col">Company and role</th>
              <th scope="col">Application status</th>
              <th scope="col">Interview status</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ company, app }) => (
              <ApplicationRow
                key={company.id + app.id}
                company={company}
                app={app}
                filter={filter}
              />
            ))}
          </tbody>
        </table>
      ) : entries.length ? (
        <p className="panel">No applications match this status.</p>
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
