import { useMemo } from "react";
import { Live, type Scan } from "./Live";
import { Edit } from "./Edit";
import { Details } from "./Details";
import type { Association } from "./protocol";
import { Folder, Sheet } from "./Folder";
import {
  localCompanies,
  newRole,
  newStory,
  supported,
  type Change,
  type Resume,
  type Role,
  type Story,
} from "./store";

function StoryCard({
  association,
  story,
  source,
  update,
  index,
  remove,
}: {
  association: Association;
  story: Story;
  source: Resume["source"];
  update: (patch: Partial<Story>) => void;
  index: number;
  remove: () => void;
}) {
  const fields = [
    "context",
    "contribution",
    "outcome",
    "excerpt",
    "wording",
  ] as const;
  const labels = {
    context: "Context",
    contribution: "Contribution",
    outcome: "Outcome",
    excerpt: story.proposal ? "Source excerpt" : "Source excerpt (optional)",
    wording: "Resume wording",
  };
  const eligible = supported(source, story, association);
  return (
    <Sheet>
      <span className="cap">
        Story {index + 1} ·{" "}
        {story.approved && eligible
          ? "Approved"
          : story.detected
            ? "From original"
            : story.proposal
              ? "Proposal"
              : "Draft"}
      </span>
      <Edit
        label="story"
        view={
          <>
            {story.title && <h3>{story.title}</h3>}
            {fields.slice(0, 3).map((k) => (
              <p key={k}>
                <strong>{labels[k]}</strong> · {story[k].trim() || "Unknown"}
              </p>
            ))}
            {story.excerpt && (
              <details>
                <summary>View source excerpt</summary>
                <p className="response">{story.excerpt}</p>
              </details>
            )}
            <h3>Resume wording</h3>
            <p className="response">
              {story.wording && story.wording === story.contribution
                ? "Same as the contribution above."
                : story.wording || "Add wording to review."}
            </p>
            {story.proposal && story.proposal !== story.wording && (
              <details>
                <summary>Original suggestion</summary>
                <p>{story.proposal}</p>
              </details>
            )}
          </>
        }
      >
        <label>
          Story title
          <input
            value={story.title ?? ""}
            onChange={(e) => update({ title: e.target.value, approved: false })}
          />
        </label>
        {fields.map((k) => (
          <label key={k}>
            {labels[k]}
            <textarea
              rows={3}
              value={story[k]}
              onChange={(e) => update({ [k]: e.target.value, approved: false })}
            />
          </label>
        ))}
        <button onClick={remove}>Remove story</button>
      </Edit>
      {!eligible && story.wording && (
        <p role="alert">
          Include a contribution and support every number with a fact. A source
          excerpt must match the original and include the facts with complete
          numbers. Imported proposals must keep their original company, role and
          supporting source block. Add a story for a new claim.
        </p>
      )}
      <label className="choice">
        <input
          type="checkbox"
          disabled={!eligible}
          checked={story.approved && eligible}
          onChange={(e) => update({ approved: e.target.checked })}
        />
        I verified the facts and approve this wording
      </label>
    </Sheet>
  );
}

export function Editor({
  record,
  change,
  scan,
}: {
  scan?: Scan;
  record: Resume;
  change: Change;
}) {
  const { draft, source } = record;
  const empty = !draft.companies.length;
  const suggestions = useMemo(
    () => (empty && source.text ? localCompanies(source.text) : []),
    [empty, source.text],
  );
  return (
    <div className="columns">
      <Details data={draft.template} change={change}>
        <details className="section component" open>
          <summary>
            <strong>Experience</strong>
            <small>Companies, roles and stories</small>
          </summary>
          <div className="actions">
            <button
              onClick={() =>
                change((d) =>
                  d.companies.push({
                    id: crypto.randomUUID(),
                    employer: "",
                    roles: [newRole()],
                  }),
                )
              }
            >
              Add company
            </button>
            {suggestions.length > 0 && (
              <button
                disabled={!!scan}
                onClick={() =>
                  change((d) => {
                    if (!d.companies.length)
                      d.companies = structuredClone(suggestions);
                  })
                }
              >
                Find roles in saved text
              </button>
            )}
          </div>
          <p>
            Group your roles and teams by company. Leave gaps blank. Verify each
            contribution and the wording it supports before approving.
          </p>
          <div className="experience">
            {draft.companies.map(({ id, employer, roles }, i) => (
              <Folder
                key={id}
                name={employer}
                description={[roles[0]?.title, roles[0]?.dates]
                  .filter(Boolean)
                  .join(" · ")}
                count={roles.reduce((n, r) => n + r.stories.length, 0)}
                initial={!employer && !roles[0]?.stories[0]?.proposal}
              >
                {roles.map((role, j) => {
                  function updateRole(edit: (role: Role) => void) {
                    change((d) => edit(d.companies[i].roles[j]));
                  }
                  return (
                    <RoleSheets
                      key={role.id}
                      {...{ role, source, updateRole }}
                      number={j + 1}
                      remove={() => {
                        if (
                          confirm(
                            roles.length === 1
                              ? "Remove this company and all its stories?"
                              : "Remove this role and all its stories?",
                          )
                        )
                          change((d) => {
                            if (roles.length === 1) d.companies.splice(i, 1);
                            else d.companies[i].roles.splice(j, 1);
                          });
                      }}
                      only={roles.length === 1}
                      employer={employer}
                      rename={(name) =>
                        change((d) => {
                          const group = d.companies[i];
                          group.employer = name;
                          group.roles.forEach((r) =>
                            r.stories.forEach((s) => (s.approved = false)),
                          );
                        })
                      }
                    />
                  );
                })}
                <Sheet>
                  <button
                    onClick={() =>
                      change((d) => d.companies[i].roles.push(newRole()))
                    }
                  >
                    Add role or team
                  </button>
                </Sheet>
              </Folder>
            ))}
          </div>
          {scan?.importing && <Live scan={scan} />}
        </details>
      </Details>
    </div>
  );
}

const month =
  /jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?/;
const endpoint = String.raw`(?:(?:${month.source})\.?\s+\d{4}|\d{4}(?:-\d{2})?)`;
const dateRange = new RegExp(
  String.raw`^(${endpoint})\s*[-–]\s*(${endpoint}|present)$`,
  "i",
);

function RoleSheets({
  role,
  number,
  source,
  updateRole,
  employer,
  rename,
  remove,
  only,
}: {
  role: Role;
  number: number;
  source: Resume["source"];
  updateRole: (edit: (r: Role) => void) => void;
  employer: string;
  rename: (value: string) => void;
  remove: () => void;
  only: boolean;
}) {
  const compact = role.dates.match(dateRange);
  const parts = compact
    ? compact.slice(1)
    : role.dates.split(/\s+(?:-|–|to)\s+/i);
  const present = parts[1]?.toLowerCase() === "present";
  const period = role.period ?? {
    start: parts.length === 2 ? parts[0] : role.dates,
    end: present ? "" : (parts[1] ?? ""),
    present,
  };
  function setPeriod(patch: Partial<typeof period>) {
    updateRole((r) => {
      r.period = { ...period, ...patch };
      const { start, end, present } = r.period;
      const originalDates = r.stories.find((s) => s.origin)?.origin?.dates;
      const range = [start, present ? "Present" : end]
        .filter(Boolean)
        .join(" - ");
      const normalize = (text: string) =>
        text.replace(/\s*(?:-|–|\bto\b)\s*/gi, " - ").toLowerCase();
      r.dates =
        originalDates && normalize(range) === normalize(originalDates)
          ? originalDates
          : range;
      r.stories.forEach((s) => (s.approved = false));
    });
  }
  return (
    <>
      <Sheet>
        <span className="cap">
          Role {number} · {role.team || "Team unknown"}
        </span>
        {role.sourceBlock && (
          <details>
            <summary>Review detected role</summary>
            <div className="source">{role.sourceBlock}</div>
          </details>
        )}
        <Edit
          label="role"
          view={
            <h3>
              {role.title || "Role unknown"} · {role.dates || "Dates unknown"}
              {role.location && " · " + role.location}
            </h3>
          }
        >
          {number === 1 && (
            <label>
              Company
              <input
                value={employer}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
          )}
          {(["title", "team", "location"] as const).map((key) => (
            <label key={key}>
              {
                {
                  title: "Role title",
                  team: "Team",
                  location: "Role location",
                }[key]
              }
              <input
                value={role[key] ?? ""}
                onChange={(e) =>
                  updateRole((r) => {
                    r[key] = e.target.value;
                    r.stories.forEach((s) => (s.approved = false));
                  })
                }
              />
            </label>
          ))}
          <div className="fields">
            <label>
              Start date
              <input
                value={period.start}
                placeholder="Month or year"
                onChange={(e) => setPeriod({ start: e.target.value })}
              />
            </label>
            <label>
              End date
              <input
                disabled={period.present}
                value={period.present ? "" : period.end}
                placeholder="Month or year"
                onChange={(e) => setPeriod({ end: e.target.value })}
              />
            </label>
          </div>
          <label className="choice">
            <input
              type="checkbox"
              checked={period.present}
              onChange={(e) => setPeriod({ present: e.target.checked })}
            />
            Present
          </label>
          <button onClick={remove}>
            {only ? "Remove company" : "Remove role"}
          </button>
        </Edit>
      </Sheet>
      {role.stories.map((story, k) => (
        <StoryCard
          key={story.id}
          index={k}
          remove={() => {
            if (confirm("Remove this story?"))
              updateRole((r) => r.stories.splice(k, 1));
          }}
          association={{
            employer,
            title: role.title,
            team: role.team,
            dates: role.dates,
          }}
          story={story}
          source={source}
          update={(patch) =>
            updateRole((r) =>
              Object.assign(r.stories[k], patch, { detected: false }),
            )
          }
        />
      ))}
      <Sheet>
        <button onClick={() => updateRole((r) => r.stories.push(newStory()))}>
          Add story
        </button>
      </Sheet>
    </>
  );
}
