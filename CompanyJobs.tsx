import { z } from "zod";
import { boardFromUrl, parseBoard, publicJSON } from "./greenhouse";
import { normalizeName, roleKey } from "./NameLookup";
import { recordSubmission } from "./resume/store";
import { SubmittedResume, VersionPicker } from "./SubmittedResume";
import { Controls, useWatchResults } from "./Monitoring";
import Intake, { PostingDetails } from "./Intake";
import { findOpening, postingLink, readPosting } from "./postings";
import Link from "next/link";
import { useRouter } from "next/router";
import { useMemo, useState } from "react";
import { currentLocalDate, useLocalDate } from "./LocalDate";
import { zones } from "./preferences";
import { Editor, put, type Context } from "./CompanyEditor";
import {
  activeApplication,
  applicationLabel,
  applicationFilter,
  filterHash,
  hasRoundHistory,
  interviewStatus,
  compareSlots,
  validTiming,
  slot,
  roundLabel,
  scheduleLabels,
  statuses,
  type Application,
  type Scheduled,
} from "./interviews";
import {
  roleLabel,
  roleName,
  setupOrigin,
  setupUrl,
  type TargetNavigation,
} from "./readiness";
import type { Company, Role } from "./plan";

type Opening = NonNullable<Company["openings"]>[number];
function Roles({ roles }: { roles: Role[] }) {
  const [role, setRole] = useState(roles.length ? "" : "new");
  return (
    <>
      <label>
        Target role
        <select
          required
          name="role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
        >
          <option value="">Choose a role</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {roleName(r)}
            </option>
          ))}
          <option value="new">Create a role</option>
        </select>
      </label>
      {role === "new" && (
        <>
          <label>
            Role title
            <input name="newTitle" required maxLength={100} />
          </label>
          <label>
            Level (optional)
            <input name="newLevel" maxLength={80} />
          </label>
        </>
      )}
    </>
  );
}

function assignRole(company: Company, get: (key: string) => string) {
  const id = get("role");
  if (id !== "new") return { company, id };
  const title = normalizeName(get("newTitle"));
  const level = normalizeName(get("newLevel"));
  if (!title) return "Enter a role title.";
  const role = { id: crypto.randomUUID(), title, level, location: "" };
  const key = roleKey(role);
  if (company.roles.some(r => roleKey(r) === key))
    return "This role is already saved. Choose it from Target role.";
  return {
    company: { ...company, roles: [...company.roles, role] },
    id: role.id,
  };
}

export function ApplicationEditor({
  company,
  update,
  app,
  opening,
  quick,
  plan,
}: Context & { app?: Application; opening?: Opening; quick?: boolean }) {
  const role = app?.role ?? opening?.role;
  const posting =
    opening ?? company.openings?.find((o) => o.id === app?.opening);
  return (
    <Editor
      title={
        app
          ? "Edit application"
          : quick
            ? "Log application"
            : "Record application"
      }
      quiet={!!app || !!opening}
      action="Save application"
      submit={(get) => {
        if (!get("title")) return "Enter an application title.";
        const assigned = role
          ? { company, id: role }
          : assignRole(company, get);
        if (typeof assigned === "string") return assigned;
        const selection = !app?.submitted && get("submitted");
        const {
          submitted: selected,
          lifetime,
        }: { submitted?: Application["submitted"]; lifetime?: string } =
          selection ? JSON.parse(selection) : {};
        const url = get("posting");
        const link = postingLink(url);
        if (url && !link) return "Enter a valid posting URL.";
        const existing = link?.endpoint
          ? findOpening(plan, link.source)
          : undefined;
        if (
          existing &&
          (existing.company.id !== company.id ||
            existing.role?.id !== assigned.id)
        )
          return "That posting is already saved under another target.";
        const added =
          link && !existing
            ? {
                id: crypto.randomUUID(),
                role: assigned.id,
                title: get("title"),
                source: link.source,
                date: currentLocalDate(),
              }
            : undefined;
        const next: Company = {
          ...assigned.company,
          openings: added
            ? [...(company.openings ?? []), added]
            : company.openings,
          applications: put(company.applications, {
            applied: get("applied") || undefined,
            submitted: app?.submitted ?? selected,
            followUp: get("due")
              ? { date: get("due"), done: !!get("done") }
              : undefined,
            id: app?.id ?? crypto.randomUUID(),
            opening: app?.opening ?? opening?.id ?? existing?.opening.id ?? added?.id,
            role: assigned.id,
            title: get("title"),
            status: get("status") as Application["status"],
            next: get("next"),
            notes: get("notes"),
            schedule: app?.schedule ?? [],
          }),
        };
        return selected
          ? recordSubmission(selected, lifetime, () =>
              update(next, link?.endpoint ? link.source : undefined),
            )
          : update(next, link?.endpoint ? link.source : undefined);
      }}
    >
      <label>
        Application title
        <input
          name="title"
          required
          defaultValue={app?.title ?? opening?.title}
        />
      </label>
      {role ? (
        <p>{roleLabel(company, role)}</p>
      ) : (
        <Roles roles={company.roles} />
      )}
      {posting ? (
        <p>
          Posting · {posting.source} {posting.location}
        </p>
      ) : (
        !app && (
          <label>
            Posting link (optional)
            <input type="url" name="posting" />
          </label>
        )
      )}
      <label>
        Status
        <select name="status" defaultValue={app?.status}>
          {statuses.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <DateApplied app={app} />
      {!app?.submitted && (
        <VersionPicker opening={app?.opening ?? opening?.id} />
      )}
      <label>
        Next step
        <input name="next" defaultValue={app?.next} />
      </label>
      <label>
        Follow-up due (optional)
        <input type="date" name="due" defaultValue={app?.followUp?.date} />
      </label>
      {app?.followUp && (
        <label className="check">
          <input
            type="checkbox"
            name="done"
            defaultChecked={app.followUp.done}
          />
          Follow-up completed
        </label>
      )}
      <label>
        Notes
        <textarea name="notes" defaultValue={app?.notes} />
      </label>
      {!app && (
        <label className="check">
          <input type="checkbox" required />I applied externally. Nothing will
          be submitted here.
        </label>
      )}
    </Editor>
  );
}
function DateApplied({ app }: { app?: Application }) {
  const today = useLocalDate();
  const [date, setDate] = useState(app ? (app.applied ?? "") : today);
  return (
    <label>
      Date applied
      <input
        type="date"
        name="applied"
        max={app?.applied && app.applied > today ? app.applied : today}
        value={date}
        onChange={(event) => setDate(event.target.value)}
      />
    </label>
  );
}

function DateSeen() {
  const today = useLocalDate();
  const [date, setDate] = useState(today);
  return (
    <label>
      Date seen
      <input
        type="date"
        name="date"
        required
        value={date}
        onChange={(e) => setDate(e.target.value)}
        max={today}
      />
    </label>
  );
}

export function Openings(ctx: Context & TargetNavigation) {
  const { company, update } = ctx;
  const { results } = useWatchResults(ctx, company.id);
  return (
    <div className="stack">
      <OfficialListings key={company.id} {...ctx} />
      <Intake navigation={ctx} companyId={company.id} />
      <section className="panel">
        <h2>Watch preferences</h2>
        {!company.roles.length && <p>Add a role to get started.</p>}
        {company.roles.map((r) => (
          <label key={r.id} className="check">
            <input
              type="checkbox"
              checked={!!r.watch}
              onChange={() =>
                update({
                  ...company,
                  roles: put(company.roles, { ...r, watch: !r.watch }),
                })
              }
            />
            {roleName(r)}
          </label>
        ))}
        <Controls key={company.id + ":" + !!company.monitor} {...ctx} />
      </section>
      {results}
      <SavedOpenings {...ctx} />
    </div>
  );
}
type Listing = Pick<Opening, "source" | "title" | "location">;
function OpeningEditor(ctx: Context & { listing?: Listing }) {
  const { company, update, listing } = ctx;
  return (
    <Editor
      title={listing ? "Save opening" : "Add opening"}
      action="Save opening"
      submit={(get) => {
        if (!get("title") || !get("source")) return "Enter a title and source.";
        const source = get("source");
        const link = postingLink(source);
        const posting = link?.endpoint ? link.source : undefined;
        if (posting && findOpening(ctx.plan, posting))
          return "This posting is already saved.";
        const assigned = assignRole(company, get);
        if (typeof assigned === "string") return assigned;
        return update(
          {
            ...assigned.company,
            openings: [
              ...(company.openings ?? []),
              {
                id: crypto.randomUUID(),
                title: get("title"),
                source: posting ?? source,
                date: get("date"),
                role: assigned.id,
                location: listing?.location,
              },
            ],
          },
          posting,
        );
      }}
    >
      <label>
        Opening title
        <input name="title" defaultValue={listing?.title} required />
      </label>
      <Roles roles={company.roles} />
      <label>
        Source or posting URL
        <input
          required
          name="source"
          readOnly={!!listing}
          defaultValue={listing?.source}
        />
      </label>
      <DateSeen />
    </Editor>
  );
}
function PostingDescription({
  opening,
  company,
  update,
}: Context & { opening: Opening }) {
  return (
    <Editor
      quiet
      title="Read job description"
      action="Read from Greenhouse"
      submit={async () => {
        const data = await readPosting(opening.source, "description").catch(() => undefined);
        if (!data)
          return "Description unavailable. Check the original posting and try again.";
        return update({
          ...company,
          openings: put(company.openings, {
            ...opening,
            description: data.description,
            location: opening.location ?? data.location,
          }),
        });
      }}
    >
      <p>
        Read the public posting from Greenhouse to enable resume fit checks.
        Only the board and posting ID are sent.
      </p>
      <small>{opening.source}</small>
    </Editor>
  );
}

function SavedOpenings(ctx: Context) {
  const { query } = useRouter();
  const { company } = ctx;
  return (
    <section className="panel">
      <div className="actions spread">
        <h2>Saved openings</h2>
        <OpeningEditor {...ctx} />
      </div>
      {!company.openings?.length && <p>No saved openings.</p>}
      {company.openings?.map((o) => {
        const recorded =
          company.applications?.filter((a) => a.opening === o.id) ?? [];
        const role = company.roles.find((r) => r.id === o.role);
        return (
          <article
            className="record"
            tabIndex={-1}
            id={"opening-" + o.id}
            key={o.id}
          >
            <strong>{o.title}</strong>
            <p>{roleLabel(company, o.role)}</p>
            <small>{o.date}</small>
            <PostingDetails opening={o} />
            {!o.description && postingLink(o.source)?.endpoint && (
              <PostingDescription {...ctx} opening={o} />
            )}
            {recorded.map((application) => (
              <Link
                key={application.id}
                href={
                  setupUrl(company, role, setupOrigin(company, query) === o.id ? o.id : undefined, "Applications") +
                  "&application=" +
                  application.id
                }
              >
                {recorded.length === 1
                  ? "Application recorded"
                  : applicationLabel(company, application) +
                    " · " +
                    application.status}
              </Link>
            ))}
            <ApplicationEditor {...ctx} opening={o} />
          </article>
        );
      })}
    </section>
  );
}

const boardLocation = z.object({ name: z.string().nullish() }).nullish();

function OfficialListings(ctx: Context) {
  const [url, setUrl] = useState(
    ctx.company.monitor
      ? "https://job-boards.greenhouse.io/" + ctx.company.monitor.board
      : "",
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Listing[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const board = boardFromUrl(url);
  const savedSources = useMemo(() => {
    const saved = new Set<string>();
    for (const company of ctx.plan.companies) {
      for (const opening of company.openings ?? []) {
        const link = postingLink(opening.source);
        if (link?.endpoint) saved.add(link.source);
      }
    }
    return saved;
  }, [ctx.plan]);
  const matches = results?.filter((job) =>
    [job.title, job.location]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="panel">
      <h2>Find openings</h2>
      <p>
        Search a public Greenhouse board, or open the company’s careers site and
        paste a posting below.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!board || busy) return;
          setBusy(true);
          setError("");
          setResults(undefined);
          try {
            const data = await publicJSON(
              "https://boards-api.greenhouse.io/v1/boards/" + board + "/jobs",
              4 * 1024 * 1024,
            );
            setResults(
              parseBoard(board, data).map(({ source, title, location }) => ({
                source,
                title,
                location: boardLocation.parse(location)?.name?.trim() || undefined,
              })),
            );
          } catch {
            setError(
              "Search unavailable. Open the careers site and paste a posting link.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Careers site or Greenhouse board URL
          <input
            type="url"
            value={url}
            disabled={busy}
            placeholder="https://job-boards.greenhouse.io/example"
            onChange={(e) => {
              setUrl(e.target.value);
              setResults(undefined);
              setError("");
            }}
          />
        </label>
        <div className="actions">
          <button disabled={!board || busy}>
            {busy ? "Searching…" : "Search openings"}
          </button>
          {postingLink(url) && (
            <a href={postingLink(url)?.source} target="_blank" rel="noreferrer">
              Open careers site ↗
            </a>
          )}
        </div>
      </form>
      <label>
        Job title or location
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {matches && <p aria-live="polite">{matches.length} matching openings</p>}
      {matches?.map((job) => (
        <div className="record" key={job.source}>
          <strong>{job.title}</strong>
          <small>{job.location}</small>
          <div className="actions">
            <a href={job.source} target="_blank" rel="noreferrer">
              Apply externally ↗
            </a>
            {savedSources.has(job.source) ? (
              "Saved"
            ) : (
              <OpeningEditor {...ctx} listing={job} />
            )}
          </div>
        </div>
      ))}
    </section>
  );
}

function Debrief({
  company,
  update,
  app,
  item,
}: Context & { app: Application; item: Scheduled }) {
  const { context, name } = scheduleLabels(company, app, item);
  return (
    <Editor
      quiet
      title="Private debrief"
      label={item.debrief ? "Edit debrief" : "Add debrief"}
      action="Save debrief"
      submit={(get) =>
        update({
          ...company,
          applications: put(company.applications, {
            ...app,
            schedule: put(app.schedule, {
              ...item,
              debrief: get("debrief").trim() || undefined,
              completed: !!get("completed"),
            }),
          }),
        })
      }
    >
      <p>
        {context} · {name}
        <small>{slot(item)}</small>
      </p>
      <label>
        What came up? What would you practice next?
        <textarea name="debrief" rows={5} defaultValue={item.debrief} />
      </label>
      <label className="check">
        <input
          type="checkbox"
          name="completed"
          defaultChecked={item.completed}
        />
        Mark interview complete
      </label>
    </Editor>
  );
}

function InterviewZone({ value }: { value?: string }) {
  return (
    <label>
      Time zone (optional)
      <select name="timeZone" defaultValue={value ?? ""}>
        <option value="">Browser default</option>
        {value && !zones.includes(value) && <option>{value}</option>}
        {zones.map(zone => <option key={zone}>{zone}</option>)}
      </select>
    </label>
  );
}

function Schedule({
  company,
  update,
  app,
  item,
}: Context & { app: Application; item?: Scheduled }) {
  const role = company.roles.find((r) => r.id === app.role);
  if (!role) return null;
  const hasHistory = !!item && hasRoundHistory(company, item.id);
  return (
    <Editor
      title={item ? "Reschedule" : "Schedule interview"}
      quiet
      action="Save interview"
      submit={(get) => {
        const date = get("date");
        const time = get("time") || undefined;
        const timeZone = get("timeZone") || undefined;
        const timingChanged = !item || item.date !== date || item.time !== time || item.timeZone !== timeZone;
        if (timingChanged && !validTiming({ date, time, timeZone }))
          return "This zone is unavailable or the time is skipped or repeated. Choose another time or enter the exact time in UTC.";
        const cancelled = !!get("cancelled");
        const completed = !!get("completed");
        if (completed && cancelled)
          return "Choose either completed or cancelled.";
        const previous =
          item && timingChanged
            ? [...(item.previous ?? []), { date: item.date, time: item.time, timeZone: item.timeZone }]
            : item?.previous;
        const id = item?.id ?? crypto.randomUUID();
        const expected = get("expected") || undefined;
        const name = get("name") || undefined;
        if (!expected && !name)
          return "Select a round or name the different interview.";
        return update({
          ...company,
          applications: put(company.applications, {
            ...app,
            schedule: put(app.schedule, {
              ...item,
              id,
              expected,
              cancelled,
              completed,
              previous,
              name,
              date,
              time,
              timeZone,
              onsite: get("onsite") || undefined,
              recruiterNotes: get("recruiterNotes") || undefined,
            }),
          }),
        });
      }}
    >
      <p>
        {item
          ? scheduleLabels(company, app, item).context
          : applicationLabel(company, app)}{" "}
        · {roleName(role)}
      </p>
      <label>
        Expected interview
        <select name="expected" defaultValue={item?.expected ?? ""}>
          <option value="">New or different round</option>
          {role.stages?.map((s) => (
            <optgroup key={s.id} label={s.name}>
              {s.interviews.map((r) => (
                <option key={r.id} value={r.id}>
                  {roundLabel(role, r)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {item && (
        <label className="check">
          <input
            type="checkbox"
            name="cancelled"
            defaultChecked={item.cancelled}
          />
          Interview cancelled
        </label>
      )}
      {item && (
        <label className="check">
          <input
            type="checkbox"
            name="completed"
            defaultChecked={item.completed}
          />
          Interview completed
        </label>
      )}
      <label>
        Recruiter’s label
        <input name="name" readOnly={hasHistory} defaultValue={item?.name} />
        {hasHistory && (
          <small>
            Practice is linked to this name. Schedule a separate interview for
            another round.
          </small>
        )}
      </label>
      <label>
        Scheduled date
        <input type="date" name="date" required defaultValue={item?.date} />
      </label>
      <label>
        Local time (optional)
        <input type="time" name="time" defaultValue={item?.time} />
      </label>
      <InterviewZone value={item?.timeZone} />
      <label>
        Onsite group (optional)
        <input name="onsite" list="onsite-groups" defaultValue={item?.onsite}
          aria-describedby="onsite-hint" />
      </label>
      <small id="onsite-hint">Use the same name for interviews in this application’s onsite.</small>
      <datalist id="onsite-groups">
        {[...new Set(app.schedule.map(s => s.onsite))].map(group =>
          group && <option key={group} value={group} />)}
      </datalist>
      <label>
        Recruiter notes (private, optional)
        <textarea name="recruiterNotes" rows={2} defaultValue={item?.recruiterNotes} />
      </label>
    </Editor>
  );
}
export function Applications(ctx: Context) {
  const { company } = ctx;
  const { query, asPath } = useRouter();
  const filter = applicationFilter(asPath);
  const focused = query.application !== undefined;
  const focusedRole = company.roles.find(r => r.id === query.role);
  const records = company.applications
    ?.filter(
      (a) => !focused || (a.id === query.application && a.role === query.role),
    )
    .sort((a, b) => Number(activeApplication(b)) - Number(activeApplication(a)));
  const selected = records?.[0]?.schedule.find((s) => s.id === query.interview);
  return (
    <div className="stack">
      <section className="panel">
        {focused ? (
          <>
            <div className="actions">
              <Link href={setupUrl(company, focusedRole, setupOrigin(company, query), "Applications")}>
                All company applications
              </Link>
              <Link href={"/applications" + filterHash(filter)}>
                Back to applications
              </Link>
            </div>
            {!records?.length ? (
              <p>Application unavailable.</p>
            ) : (
              query.interview !== undefined &&
              !selected && <p>Interview unavailable.</p>
            )}
          </>
        ) : (
          <>
            <div className="actions spread">
              <h2>All applications</h2>
              {!!company.roles.length && <ApplicationEditor {...ctx} />}
            </div>
            <p>
              {company.roles.length
                ? "Track applications you submitted yourself. Link interviews to keep earlier practice in view."
                : "Log an application to create its role."}
            </p>
          </>
        )}
        {records?.map((a, i) => {
          const role = company.roles.find(r => r.id === a.role);
          const origin = a.opening === setupOrigin(company, query) ? a.opening : undefined;
          return (
            <article key={a.id} className="record">
              {!focused && (!i || activeApplication(records[i - 1]) !== activeApplication(a)) && (
                <h3>
                  {activeApplication(a) ? "Current applications" : "Past applications"}
                </h3>
              )}
              <div className="actions spread">
                <strong>
                  {applicationLabel(company, a)} ·{" "}
                  <span data-outcome={a.status}>{a.status}</span>
                </strong>
                <ApplicationEditor {...ctx} app={a} />
              </div>
              <small>{roleLabel(company, a.role)}</small>
              {!focused && (
                <Link
                  href={
                    setupUrl(company, role, origin, "Applications") +
                    "&application=" +
                    a.id
                  }
                >
                  Manage schedule and history
                </Link>
              )}
              {a.applied && <small>Applied · {a.applied}</small>}
              <SubmittedResume
                company={company}
                app={a}
                fromOpening={origin}
                filter={filter}
                list={focused ? undefined : "company"}
                listRole={
                  !focused && typeof query.role === "string"
                    ? query.role
                    : undefined
                }
                interview={focused ? selected?.id : undefined}
              />
              <p>Next step · {a.next || "Undecided"}</p>
              {a.followUp && (
                <div className="actions">
                  <span>
                    Follow-up {a.followUp.done ? "completed" : "due"} ·{" "}
                    {a.followUp.date}
                  </span>
                  {!a.followUp.done && (
                    <button
                      className="quiet"
                      onClick={() =>
                        ctx.update({
                          ...company,
                          applications: put(company.applications, {
                            ...a,
                            followUp: { date: a.followUp!.date, done: true },
                          }),
                        })
                      }
                    >
                      Mark follow-up done
                    </button>
                  )}
                </div>
              )}
              <p className="response">{a.notes}</p>
              {[...a.schedule].sort((x, y) =>
                x === selected ? -1 : y === selected ? 1 : compareSlots(x, y)
              ).map((s) => {
                const { label, linked } = scheduleLabels(company, a, s);
                const practice =
                  setupUrl(company, role, origin) +
                  "&application=" +
                  a.id +
                  "&interview=" +
                  s.id +
                  "#round-";
                return (
                  <div
                    className="actions spread"
                    key={s.id}
                    aria-current={
                      focused && s === selected ? "true" : undefined
                    }
                  >
                    <div>
                      <small data-outcome={interviewStatus(s)}>
                        {interviewStatus(s)}
                        {focused && s === selected && " · Selected interview"}
                      </small>
                      {slot(s)} · {label}
                      {s.previous?.map((past, index) => (
                        <small key={index}>Previously · {slot(past)}</small>
                      ))}
                      <small>
                        {linked ? "Linked to " + linked : "Different round"}
                      </small>
                      {s.onsite && (
                        <small>Onsite: {s.onsite} · {a.schedule.filter(i => i.onsite === s.onsite).length} in group</small>
                      )}
                      {s.recruiterNotes && (
                        <details>
                          <summary>Private recruiter notes</summary>
                          <p className="response">{s.recruiterNotes}</p>
                        </details>
                      )}
                      {s.debrief && (
                        <details>
                          <summary>Private debrief</summary>
                          <p className="response">{s.debrief}</p>
                        </details>
                      )}
                      {s.completed && (
                        <div>
                          <Link href="/">See what’s next on Today</Link>
                        </div>
                      )}
                      {focused && role && (
                        <>
                          <Link href={practice + (s.expected ?? s.id)}>
                            Practice and history · {linked ?? label}
                          </Link>
                          {s.expected && hasRoundHistory(company, s.id) && (
                            <Link href={practice + s.id}>
                              Original interview history
                            </Link>
                          )}
                        </>
                      )}
                    </div>
                    <div className="actions">
                      <Schedule {...ctx} app={a} item={s} />
                      {!s.cancelled && <Debrief {...ctx} app={a} item={s} />}
                    </div>
                  </div>
                );
              })}
              <Schedule {...ctx} app={a} />
            </article>
          );
        })}
      </section>
      {!focused && <SavedOpenings {...ctx} />}
    </div>
  );
}
