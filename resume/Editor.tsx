import { useRef, useState, type ReactNode } from "react";
import type { Association } from "./protocol";
import { Folder, Sheet } from "./Folder";
import {
  newRole,
  newStory,
  supported,
  type Change,
  type Resume,
  type Role,
  type Story,
} from "./store";

function Edit({
  label,
  children,
  view,
}: {
  label: string;
  children: ReactNode;
  view: ReactNode;
}) {
  const form = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  return (
    <>
      {editing ? <div ref={form}>{children}</div> : view}
      <button
        onClick={() => {
          setEditing(!editing);
          if (!editing)
            requestAnimationFrame(() =>
              form.current
                ?.querySelector<HTMLElement>("input,textarea")
                ?.focus(),
            );
        }}
      >
        {editing ? "Done editing" : "Edit " + label}
      </button>
    </>
  );
}

function StoryCard({
  association,
  story,
  source,
  update,
  index,
}: {
  association: Association;
  story: Story;
  source: Resume["source"];
  update: (patch: Partial<Story>) => void;
  index: number;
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
        {story.approved && eligible ? "Approved" : story.proposal ? "Proposal" : "Draft"}
      </span>
      <Edit
        label="story"
        view={
          <>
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
              {story.wording || "Add wording to review."}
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
      </Edit>
      {!eligible && story.wording && (
        <p role="alert">
          Include a contribution and support every number with a fact. A source
          excerpt must match one role in the original and contain all three
          evidence fields with complete numbers. Imported proposals must keep
          their original company and role details. Add a story for a new claim.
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

export function Editor({ record, change }: { record: Resume; change: Change }) {
  const { draft, source } = record;
  return (
    <>
      <section className="section">
        <h2>
          Contact information <span className="pill">Local only</span>
        </h2>
        <Edit
          label="contact"
          view={
            <p className="response">{draft.contact || "No email detected."}</p>
          }
        >
          <label>
            Contact details
            <textarea
              value={draft.contact}
              onChange={(e) =>
                change((d) => {
                  d.contact = e.target.value;
                })
              }
            />
          </label>
        </Edit>
      </section>
      <section className="section">
        <div className="actions">
          <h2>Experience</h2>
          <button
            onClick={() =>
              change((d) =>
                d.companies.push({ employer: "", roles: [newRole()] }),
              )
            }
          >
            Add company
          </button>
        </div>
        <p>
          Group your roles and teams by company. Leave gaps blank. Verify each
          contribution and the wording it supports before approving.
        </p>
        <div className="experience">
          {draft.companies.map(({ employer, roles }, i) => (
            <Folder
              key={i}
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
                    key={j}
                    {...{ role, source, updateRole }}
                    number={j + 1}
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
      </section>
    </>
  );
}

function RoleSheets({
  role,
  number,
  source,
  updateRole,
  employer,
  rename,
}: {
  role: Role;
  number: number;
  source: Resume["source"];
  updateRole: (edit: (r: Role) => void) => void;
  employer: string;
  rename: (value: string) => void;
}) {
  return (
    <>
      <Sheet>
        <span className="cap">
          Role {number} · {role.team || "Team unknown"}
        </span>
        <Edit
          label="role"
          view={
            <h3>
              {role.title || "Role unknown"} · {role.dates || "Dates unknown"}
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
          {(["title", "team", "dates"] as const).map((key) => (
            <label key={key}>
              {{ title: "Role title", team: "Team", dates: "Dates" }[key]}
              <input
                value={role[key]}
                onChange={(e) =>
                  updateRole((r) => {
                    r[key] = e.target.value;
                    r.stories.forEach((s) => (s.approved = false));
                  })
                }
              />
            </label>
          ))}
        </Edit>
      </Sheet>
      {role.stories.map((story, k) => (
        <StoryCard
          key={k}
          index={k}
          association={{ employer, title: role.title, team: role.team, dates: role.dates }}
          story={story}
          source={source}
          update={(patch) =>
            updateRole((r) => Object.assign(r.stories[k], patch))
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
