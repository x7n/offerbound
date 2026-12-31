import { recordSubmission } from "./resume/store";
import { SubmittedResume, VersionPicker } from "./SubmittedResume";
import { Controls, useWatchResults } from "./Monitoring";
import Intake, { PostingDetails } from "./Intake";
import { findOpening, postingLink } from "./postings";
import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import { useLocalDate } from "./LocalDate";
import { Editor, put, type Context } from "./CompanyEditor";
import {
  applicationLabel,
  applicationFilter,
  filterHash,
  hasRoundHistory,
  interviewStatus,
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
  targetUrl,
  type TargetNavigation,
} from "./readiness";
import type { Company, Role } from "./plan";

type Opening = NonNullable<Company["openings"]>[number];
function Roles({ roles }: { roles: Role[] }) {
  return (
    <label>
      Target role
      <select required name="role" defaultValue="">
        <option value="">Choose a role</option>
        {roles.map((r) => (
          <option key={r.id} value={r.id}>
            {roleName(r)}
          </option>
        ))}
      </select>
    </label>
  );
}
function ApplicationEditor({
  company,
  update,
  app,
  opening,
}: Context & { app?: Application; opening?: Opening }) {
  const role = app?.role ?? opening?.role;
  return (
    <Editor
      title={app ? "Edit application" : "Record application"}
      quiet={!!app || !!opening}
      action="Save application"
      submit={(get) => {
        if (!get("title")) return "Enter an application title.";
        const selection = !app?.submitted && get("submitted");
        const { submitted: selected, lifetime }: { submitted?: Application["submitted"]; lifetime?: string } =
          selection ? JSON.parse(selection) : {};
        const next: Company = {
          ...company,
          applications: put(company.applications, {
            applied: get("applied") || undefined,
            submitted: app?.submitted ?? selected,
            followUp: get("due")
              ? { date: get("due"), done: !!get("done") }
              : undefined,
            id: app?.id ?? crypto.randomUUID(),
            opening: app?.opening ?? opening?.id,
            role: role ?? get("role"),
            title: get("title"),
            status: get("status") as Application["status"],
            next: get("next"),
            notes: get("notes"),
            schedule: app?.schedule ?? [],
          }),
        };
        return selected
          ? recordSubmission(selected, lifetime, () => update(next))
          : update(next);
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
  const [date, setDate] = useState(app ? app.applied ?? "" : today);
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
      <section className="panel">
        <div className="actions spread">
          <h2>Saved openings</h2>
          {!!company.roles.length && (
            <Editor
              title="Add opening"
              action="Save opening"
              submit={(get) => {
                if (!get("title") || !get("source"))
                  return "Enter a title and source.";
                const source = get("source");
                const link = postingLink(source);
                const posting = link?.endpoint ? link.source : undefined;
                if (posting && findOpening(ctx.plan, posting))
                  return "This posting is already saved.";
                return update(
                  {
                    ...company,
                    openings: [
                      ...(company.openings ?? []),
                      {
                        id: crypto.randomUUID(),
                        title: get("title"),
                        source: posting ?? source,
                        date: get("date"),
                        role: get("role"),
                      },
                    ],
                  },
                  posting,
                );
              }}
            >
              <label>
                Opening title
                <input name="title" required />
              </label>
              <Roles roles={company.roles} />
              <label>
                Source or posting URL
                <input required name="source" />
              </label>
              <DateSeen />
            </Editor>
          )}
        </div>
        {!company.openings?.length && <p>No saved openings.</p>}
        {company.openings?.map((o) => {
          const recorded = company.applications?.find(
            (a) => a.opening === o.id,
          );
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
              {recorded ? (
                <Link
                  href={
                    targetUrl(company, role) +
                    "&view=Applications&application=" +
                    recorded.id
                  }
                >
                  Application recorded
                </Link>
              ) : (
                <ApplicationEditor {...ctx} opening={o} />
              )}
            </article>
          );
        })}
      </section>
    </div>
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
        <input type="checkbox" name="completed" defaultChecked={item.completed} />
        Mark interview complete
      </label>
    </Editor>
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
        const cancelled = !!get("cancelled");
        const completed = !!get("completed");
        if (completed && cancelled)
          return "Choose either completed or cancelled.";
        const previous =
          item && (item.date !== date || item.time !== time)
            ? [...(item.previous ?? []), { date: item.date, time: item.time }]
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
    </Editor>
  );
}
export function Applications(ctx: Context) {
  const { company } = ctx;
  const { query, asPath } = useRouter();
  const filter = applicationFilter(asPath);
  const focused = query.application !== undefined;
  const records = company.applications?.filter(
    (a) => !focused || (a.id === query.application && a.role === query.role),
  );
  const selected = records?.[0]?.schedule.find((s) => s.id === query.interview);
  return (
    <section className="panel">
      {focused ? (
        <>
          <Link href={"/applications" + filterHash(filter)}>
            Back to applications
          </Link>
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
              : "Add a role before recording an application."}
          </p>
        </>
      )}
      {records?.map((a) => {
        return (
          <article key={a.id} className="record">
            <div className="actions spread">
              <strong>
                {applicationLabel(company, a)} · <span data-outcome={a.status}>{a.status}</span>
              </strong>
              <ApplicationEditor {...ctx} app={a} />
            </div>
            <small>{roleLabel(company, a.role)}</small>
            {a.applied && <small>Applied · {a.applied}</small>}
            <SubmittedResume
              company={company}
              app={a}
              filter={filter}
              list={focused ? undefined : "company"}
              listRole={!focused && typeof query.role === "string" ? query.role : undefined}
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
            {(focused && selected
              ? [selected, ...a.schedule.filter((s) => s !== selected)]
              : a.schedule
            ).map((s) => {
              const { label, linked } = scheduleLabels(company, a, s);
              const role = company.roles.find((r) => r.id === a.role);
              const practice =
                targetUrl(company, role) +
                "&application=" +
                a.id +
                "&interview=" +
                s.id +
                "#round-";
              return (
                <div
                  className="actions spread"
                  key={s.id}
                  aria-current={focused && s === selected ? "true" : undefined}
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
                    {s.debrief && (
                      <details>
                        <summary>Private debrief</summary>
                        <p className="response">{s.debrief}</p>
                      </details>
                    )}
                    {s.completed && (
                      <div><Link href="/">See what’s next on Today</Link></div>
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
  );
}
