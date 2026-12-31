import { requiresCitation } from "./evaluation";
import { Feedback, Evaluation } from "./Feedback";
import { confirmedAnswers } from "./protocol";
import { readPeriod } from "./roles";
import { useContext, useId, useMemo, useRef, useState } from "react";
import { type Scan } from "./Live";
import { active, PartialCard, type Preview } from "./Scanning";
import { AddStory } from "./AddStory";
import { ShareRole, UseRole, useSharedPicker } from "./Reuse";
import { Edit, Field } from "./Edit";
import { Details } from "./Details";
import { Folder, Sheet } from "./Folder";
import {
  localCompanies,
  needsQualificationReview,
  newRole,
  type Draft,
  sourceChecks,
  type Change,
  type Resume,
  type Role,
  type Story,
} from "./store";

const evidenceFields = [
  "context",
  "contribution",
  "outcome",
  "excerpt",
  "wording",
] as const;

function reopenApproval(story: Story) {
  story.approved = false;
}

function StoryCard({
  shared,
  eligible,
  review,
  story,
  update,
  index,
  remove,
}: {
  shared: boolean;
  eligible: boolean;
  review: boolean;
  story: Story;
  update: (patch: Partial<Story>) => void;
  index: number;
  remove: () => void;
}) {
  const labels = {
    context: "Context",
    contribution: "Contribution",
    outcome: "Outcome",
    excerpt: requiresCitation(story) ? "Source excerpt" : "Source excerpt (optional)",
    wording: "Resume wording",
  };
  const approved = story.approved && eligible && !review;
  return (
    <Sheet>
      <span className="cap">
        Story {index + 1} ·{" "}
        {approved
          ? "Approved"
          : story.detected && (!review || eligible)
            ? "From original"
            : story.proposal
              ? "Proposal"
              : "Draft"}
      </span>
      <Edit
        label="story"
        view={
          <>
            <details className="story-summary">
              <summary>
                <span>
                  {story.title ||
                    story.wording ||
                    story.contribution ||
                    "Story details"}
                </span>
              </summary>
              {evidenceFields.slice(0, 3).map((k) => (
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
              {story.title && story.wording && (
                <p className="response">{story.wording}</p>
              )}
              {story.proposal && story.proposal !== story.wording && (
                <details>
                  <summary>Original suggestion</summary>
                  <p>{story.proposal}</p>
                </details>
              )}
            </details>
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
        {evidenceFields
          .filter((k) => !shared || k !== "excerpt")
          .map((k) => (
            <label key={k}>
              {labels[k]}
              <textarea
                rows={3}
                value={story[k]}
                onChange={(e) =>
                  update({ [k]: e.target.value, approved: false })
                }
              />
            </label>
          ))}
        <button onClick={remove}>Remove story</button>
      </Edit>
      {!shared && <Feedback story={story} />}
      {!shared && story.confirmation && (
        <details>
          <summary>Confirmed evidence</summary>
          {"metrics" in story.confirmation ? (
            <p>Restored metrics: {story.confirmation.metrics.join(", ")}. Review the full wording before rewriting. Separate answers were omitted, but the wording can include them.</p>
          ) : confirmedAnswers(story).map((text, index) => <p key={index} className="response">{text}</p>)}
        </details>
      )}
      {!shared && !eligible && story.wording && (
        <p role="alert">
          Include a contribution and support every number with a fact. A source
          excerpt must match the original and include the facts with complete
          numbers. Imported proposals must keep their original company, role and
          supporting source block. Add a story for a new claim.
        </p>
      )}
      {!shared && (
        <label className="choice">
          <input
            type="checkbox"
            disabled={!eligible}
            checked={approved}
            onChange={(e) => update({
              approved: e.target.checked,
              reviewedAfterRestore: review && e.target.checked ? true : undefined,
            })}
          />
          {review && "Check your original document for missing qualifications before approving this restored story. "}
          I verified the facts and approve this wording
        </label>
      )}
    </Sheet>
  );
}

export function Editor({
  preview,
  record,
  change,
  scan,
}: {
  preview?: Preview;
  scan?: Scan;
  record: Resume;
  change: Change;
}) {
  const { draft, source } = record;
  return (
    <div className="columns">
      <div>
        {!preview && (
          <div className="actions" role="group" aria-label="Resume sections">
            {["Profile", "Skills", "Experience", "Education"].map((name) => (
              <button
                key={name}
                onClick={() => {
                  const panel = document.querySelector<HTMLDetailsElement>(
                    '[data-section="' + name.toLowerCase() + '"]',
                  );
                  if (panel) {
                    panel.open = true;
                    panel.querySelector("summary")?.focus();
                    panel.scrollIntoView({ block: "start" });
                  }
                }}
              >
                Go to {name}
              </button>
            ))}
          </div>
        )}
        <Details
          preview={preview}
          data={draft.template}
          change={change}
          blank={!!source.blank}
        >
          <Work {...{ draft, source, scan, change, preview }} />
        </Details>
      </div>
    </div>
  );
}

function CompanyActions({
  employer, roles, displayName, stories, position, editing, rename, remove,
}: {
  employer: string;
  roles: Role[];
  displayName: string;
  stories: number;
  position: number;
  editing: boolean;
  rename: (name: string) => void;
  remove: () => void;
}) {
  const title = useId();
  const scope = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div
      className="actions work-company"
      role="group"
      aria-label={`Company ${position}: ${displayName}`}
    >
      <Field
        label="Company name"
        action="Edit company name"
        initialEditing={editing}
        value={employer}
        update={rename}
      />
      <button ref={trigger} onClick={() => dialog.current?.showModal()}>
        Remove company
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        aria-describedby={scope}
        onClose={() => trigger.current?.focus()}
      >
        <h2 id={title}>Remove {displayName}?</h2>
        <p id={scope}>
          Removing company {position} from Work Experience also removes {roles.length} {roles.length === 1 ? "role" : "roles"}
          {roles.length > 0 && ` (${roles.map(role => role.title.trim() || "Untitled role").join(", ")})`}
          {" "}and {stories} {stories === 1 ? "story" : "stories"}.
          Any unfinished stories here will also be lost. Saved resumes, versions and submissions stay unchanged.
        </p>
        <div className="actions">
          <button onClick={() => dialog.current?.close()}>Cancel</button>
          <button onClick={() => {
            dialog.current?.close();
            remove();
          }}>Remove company</button>
        </div>
      </dialog>
    </div>
  );
}

export function Work({
  draft,
  source,
  scan,
  change,
  preview,
  shared = false,
}: {
  draft: Draft;
  source: Resume["source"];
  scan?: Scan;
  change: Change;
  preview?: Preview;
  shared?: boolean;
}) {
  const { supports } = sourceChecks(source);
  const evaluation = useContext(Evaluation);
  const picker = useSharedPicker(draft.companies);
  const [added, setAdded] = useState<string>();
  const add = useRef<HTMLButtonElement>(null);
  function rename(index: number, name: string) {
    change((d) => {
      const group = d.companies[index];
      group.employer = name;
      group.roles.forEach((r) => r.stories.forEach(reopenApproval));
    });
  }
  const empty = !draft.companies.length;
  const suggestions = useMemo(
    () => (empty && source.text ? localCompanies(source.text) : []),
    [empty, source.text],
  );
  return (
    <details
      data-section="experience"
      className={
        "section component" + (active(preview, "experience") ? " running" : "")
      }
      open
    >
      <summary>
        <strong>Experience</strong>
        <small>Companies, roles and stories</small>
      </summary>
      <PartialCard view={preview} part="experience" />
      <div className="actions">
        <button
          ref={add}
          onClick={() => {
            const id = crypto.randomUUID();
            change((d) => d.companies.push({
              id, employer: "", roles: [{ ...newRole(), stories: [] }],
            }));
            if (shared) setAdded(id);
          }}
        >
          Add company
        </button>
        {!shared && !picker.independent && <UseRole change={change} picker={picker} />}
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
        Group your roles and teams by company. Leave gaps blank.
        {!shared &&
          " Verify each contribution and the wording it supports before approving."}
      </p>
      <div className="experience">
        {draft.companies.map(({ id, employer, roles }, i) => {
          const displayName = (shared ? employer.trim() : employer) || "Company unknown";
          const stories = roles.reduce((n, r) => n + r.stories.length, 0);
          return <Folder
            key={id}
            activity={roles.some(role => role.stories.some(story =>
              story.id && evaluation?.pending?.ids.includes(story.id)))
              ? evaluation?.pending?.label
              : roles.some(role => role.stories.some(story =>
                  evaluation?.findings.some(item => item.link.storyId === story.id)))
                ? "Review feedback" : undefined}
            actions={shared && (
              <CompanyActions
                {...{ employer, roles, displayName, stories }}
                position={i + 1}
                editing={!!added && added === id}
                rename={name => rename(i, name)}
                remove={() => {
                  change(d => {
                    if (d.companies[i]?.id === id) d.companies.splice(i, 1);
                  });
                  add.current?.focus();
                }}
              />
            )}
            name={displayName}
            description={[roles[0]?.title, roles[0]?.dates]
              .filter(Boolean)
              .join(" · ")}
            count={stories}
            initial={!employer && !roles[0]?.stories[0]?.proposal}
          >
            {roles.map((role, j) => {
              function updateRole(edit: (role: Role) => void) {
                change((d) => edit(d.companies[i].roles[j]));
              }
              return (
                <RoleSheets
                  key={role.id}
                  {...{ role, source, supports, updateRole, shared }}
                  picker={picker}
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
                  rename={name => rename(i, name)}
                />
              );
            })}
            <Sheet>
              <button
                onClick={() =>
                  change((d) =>
                    d.companies[i].roles.push({ ...newRole(), stories: [] }),
                  )
                }
              >
                Add role or team
              </button>
            </Sheet>
          </Folder>;
        })}
      </div>
    </details>
  );
}

function RoleSheets({
  picker,
  shared,
  role,
  number,
  source,
  supports,
  updateRole,
  employer,
  rename,
  remove,
  only,
}: {
  shared: boolean;
  role: Role;
  picker: ReturnType<typeof useSharedPicker>;
  number: number;
  source: Resume["source"];
  supports: ReturnType<typeof sourceChecks>["supports"];
  updateRole: (edit: (r: Role) => void) => void;
  employer: string;
  rename: (value: string) => void;
  remove: () => void;
  only: boolean;
}) {
  const association = { employer, ...role };
  const stories = role.stories.map(story => ({
    story,
    eligible: supports(story, association),
    review: needsQualificationReview(source, story, role.sourceBlock),
  }));
  const period = role.period ?? readPeriod(role.dates);
  function editDetails(edit: (r: Role) => void) {
    updateRole((r) => {
      edit(r);
      r.stories.forEach(reopenApproval);
    });
  }
  function setPeriod(patch: Partial<typeof period>) {
    editDetails((r) => {
      r.period = { ...period, ...patch };
      const { start, end, present } = r.period;
      const originalDates = r.stories.find((s) => s.origin)?.origin?.dates;
      const range = [start, present ? "Present" : end]
        .filter(Boolean)
        .join(" - ");
      const normalize = (text: string) =>
        JSON.stringify(readPeriod(text)).toLowerCase();
      r.dates =
        originalDates && normalize(range) === normalize(originalDates)
          ? originalDates
          : range;
    });
  }
  function fields(inline: boolean) {
    function field(
      label: string,
      value: string,
      update: (value: string) => void,
      date = false,
      disabled = false,
    ) {
      return inline ? (
        <Field
          key={label}
          label={label}
          value={disabled ? "Present" : value}
          update={update}
          disabled={disabled}
        />
      ) : (
        <label key={label}>
          {label}
          <input
            disabled={disabled}
            value={disabled ? "" : value}
            placeholder={date ? "Month or year" : undefined}
            onChange={(e) => update(e.target.value)}
          />
        </label>
      );
    }
    function multiline(label: string, value: string, update: (text: string) => void) {
      return inline ? <Field multiline {...{ label, value, update }} /> : (
        <label>
          {label}
          <textarea value={value} onChange={event => update(event.target.value)} />
        </label>
      );
    }
    const labels = { title: "Role title", team: "Team", location: "Role location" };
    const dates = (
      <>
        {field("Start date", period.start, (start) => setPeriod({ start }), true)}
        {field("End date", period.end, (end) => setPeriod({ end }), true, period.present)}
      </>
    );
    return (
      <>
        {!shared && number === 1 && field("Company", employer, rename)}
        {(["title", "team", "location"] as const).map((key) =>
          field(labels[key], role[key] ?? "", (value) =>
            editDetails((r) => {
              r[key] = value;
            }),
          ),
        )}
        {inline ? dates : <div className="fields">{dates}</div>}
        {!shared && role.summary !== undefined && multiline("Role summary", role.summary, value =>
          editDetails(r => { r.summary = value; }))}
        {!shared && role.skills && multiline("Role skills", role.skills.join("\n"), value =>
          editDetails(r => { r.skills = value ? value.split("\n") : []; }))}
      </>
    );
  }
  return (
    <>
      <Sheet>
        <span className="cap">
          Role {number}
          {role.team && " · " + role.team}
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
            <>
              <h3>
                {[role.title, role.dates, role.location]
                  .filter(Boolean)
                  .join(" · ") || "New role"}
              </h3>
              <div className="fields">{fields(true)}</div>
            </>
          }
        >
          {fields(false)}
          <label className="choice">
            <input
              type="checkbox"
              checked={period.present}
              onChange={(e) => setPeriod({ present: e.target.checked })}
            />
            Present
          </label>
          {(!shared || !only) && (
            <button onClick={remove}>
              {only ? "Remove company" : "Remove role"}
            </button>
          )}
        </Edit>
      </Sheet>
      {stories.map(({ story, eligible, review }, k) => (
        <StoryCard
          shared={shared}
          key={story.id}
          index={k}
          remove={() => {
            if (confirm("Remove this story?"))
              updateRole((r) => r.stories.splice(k, 1));
          }}
          {...{ story, eligible, review }}
          update={(patch) =>
            updateRole((r) => {
              const story = r.stories[k];
              if (evidenceFields.some(key => key in patch && patch[key] !== story[key]))
                delete story.confirmation;
              if (story.detected && (!source.blocks || story.sourceLine || r.sourceBlock)) story.detected = !(patch.excerpt ?? story.excerpt);
              else if (story.detected === false && r.sourceBlock && !story.proposal && !story.origin) {
                if (!story.excerpt && patch.excerpt) story.legacyAuthored = true;
                if (story.excerpt && patch.excerpt === "") {
                  story.detected = !story.legacyAuthored;
                  delete story.legacyAuthored;
                }
              }
              Object.assign(story, patch);
            })
          }
        />
      ))}
      <Sheet>
        <AddStory save={(story) => updateRole((r) => r.stories.push(story))} />
        {!shared && !picker.independent &&
          (stories.some(
            ({ story, eligible, review }) =>
              (story.proposal && (!story.approved || review)) ||
              (requiresCitation(story) && !eligible),
          ) ? (
            <small>
              Verify imported stories and approve agent wording before sharing
              this role.
            </small>
          ) : (
            <ShareRole {...{ role, employer, picker }} source={source.text} />
          ))}
      </Sheet>
    </>
  );
}
