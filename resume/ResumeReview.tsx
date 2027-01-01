import { RoleGuide, type Diff } from "./RoleGuide";
import { labels } from "./Sharing";
import { visibleStory } from "./protocol";
import { findingLabel, findings, type Cited } from "./checks";
import { CircleCheck, Pencil } from "lucide-react";
import type { ReviewChecks } from "./ReviewChecks";
import {
  createContext, useContext, useId, useLayoutEffect, useRef, useState,
  type FocusEvent, type ReactNode, type RefObject,
} from "react";
import { skillTokens, placeStory, type ReviewDocument, type SourceRow } from "./recognition";
import type { Recognition, Role } from "./store";
import { placements } from "./template";

const sections = {
  profile: "Profile",
  summary: "Summary",
  skills: "Skills",
  experience: "Work Experience",
  education: "Education",
  sections: "Other sections",
};
type Section = keyof typeof sections;
type Card = { id: string; part: Section; title: string; index?: number };

// Follow the source order when the resume has one. Each custom section then
// has its own card. Older resumes and live scans keep the standard grouping.
function reviewCards(visible: Section[], document?: ReviewDocument): Card[] {
  const ordered = document?.template.layout;
  if (!ordered) return visible.map(part => ({ id: "section-" + part, part, title: sections[part] }));
  return [
    { id: "section-profile", part: "profile", title: sections.profile },
    ...placements(document.template).map(({ part, index }): Card => part === "sections"
      ? { id: "section-" + index, part, index, title: document.template.sections[index].label.trim() || "Other section" }
      : { id: "section-" + part, part, title: sections[part] }),
  ];
}
type Change = (edit: (fields: Recognition) => void) => void;
type Activity = {
  completed?: ReadonlySet<Section>;
  target?: string;
  visible?: Section[];
  part?: Section;
  stop?: () => void;
  paused?: boolean;
  togglePause?: () => void;
};

// Switching views must not commit an in-progress inline edit. Keep the
// control mounted and finish its blur on the next explicit editor action.
type PendingEdit = { field: HTMLElement; finish: (target: Element) => void };
const Pending = createContext<RefObject<PendingEdit | undefined> | null>(null);

function useEditBlur(finish: (value: string, target: Element | null) => void) {
  const pendingRef = useContext(Pending);
  return (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    if (pendingRef && event.relatedTarget?.matches('[role="tab"]')) {
      pendingRef.current = { field, finish: target => finish(field.value, target) };
      return;
    }
    if (pendingRef) pendingRef.current = undefined;
    finish(field.value, event.relatedTarget);
  };
}

function Inline({
  label,
  value,
  update,
  multiline,
  tag,
}: {
  label: string;
  value: string;
  update: (value: string, target: Element | null) => void;
  multiline?: boolean;
  tag?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const keyboard = useRef(false);
  useLayoutEffect(() => {
    if (!editing && keyboard.current) trigger.current?.focus({ preventScroll: true });
    keyboard.current = false;
  }, [editing]);
  const onBlur = useEditBlur((raw, target) => {
    const next = raw.trim();
    if (next !== value) update(next, target);
    setEditing(false);
  });
  if (!editing)
    return (
      <button
        ref={trigger}
        type="button"
        className={"inline-value" + (tag ? " skill-tag" : "")}
        aria-label={"Edit " + label + (value ? ", " + value : "")}
        onClick={() => setEditing(true)}
      >
        {value || <span>Add {label.toLowerCase()}</span>}
        {label === "Resume name" && <Pencil size={16} aria-hidden="true" />}
      </button>
    );
  const Control = multiline ? "textarea" : "input";
  return (
    <Control
      aria-label={label}
      autoFocus
      defaultValue={value}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={onBlur}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape" || (event.key === "Enter" && !event.shiftKey)) {
          event.preventDefault();
          keyboard.current = true;
          if (event.key === "Escape") event.currentTarget.value = value;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function Unassigned({
  row,
  companies,
  change,
}: {
  row: SourceRow;
  companies: Recognition["companies"];
  change: Change;
}) {
  const [role, setRole] = useState("");
  return (
    <article>
      <small>Line {row.line}</small>
      <blockquote>{row.text}</blockquote>
      {!!companies.some((c) => c.roles.length) && (
        <div className="actions">
          <label>
            Move to role
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">Choose a role</option>
              {companies.flatMap((company) =>
                company.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {[company.employer, r.title, r.team, r.dates].filter(Boolean).join(" · ") ||
                      "Untitled role"}
                  </option>
                )),
              )}
            </select>
          </label>
          <button disabled={!role} onClick={() => change((d) => placeStory(d, row, role))}>
            Add as story
          </button>
        </div>
      )}
    </article>
  );
}

const Checks = createContext<ReviewChecks | undefined>(undefined);

function Outcome({itemId, role}:{itemId?:string; role?: Role}) {
  const checks = useContext(Checks);
  if (!checks) return null;
  const missing = itemId && checks.missingContributions.get(itemId);
  if (missing) return <small className="check-result">Role not evaluated. Add a Contribution for {missing} in Resume tools.</small>;
  const excluded = itemId && checks.exclusion(itemId);
  if (excluded) return <small className="check-result">Kept local · Too long. Shorten this text or its role details.</small>;
  if (!checks.records) return null;
  if (!checks.items.some(i=>i.itemId===itemId)) {
    return itemId && !Object.hasOwn(sections,itemId) ? <small className="check-result">Skipped</small> : null;
  }
  const record = checks.records.find(r=>r.itemId===itemId);
  const coverage = record && itemId && checks.partialEvidence.has(itemId) &&
    <small className="check-result">Limited context · This saved evaluation covered only part of the text shown.</small>;
  if (record?.review) {
    const { verdict, recommendations, summaryState } = record.review;
    return <div className="role-review" data-state={record.state}>
      <strong>Role assessment</strong>
      {coverage}
      <p>{verdict}</p>
      {role?.summary && summaryState === undefined && !recommendations.some(r => r.evidence[0].fieldId === "roleSummary") && <small>No separate summary decision recorded.</small>}
      {!!recommendations.length && <ul>{recommendations.map(({action, evidence, reason, question}, index) =>
        <li key={index}>
          <strong>{{keep:"Keep", refine:"Refine", combine:"Combine", omit:"Consider omitting", rework:"Clarify"}[action]}</strong>{" "}
          {evidence.map(({storyId, fieldId}, i) => <span key={i}>{i > 0 && " + "}
            <a href={"#" + (storyId ? "story-" + storyId : (fieldId === "heading" ? "role-" : "role-summary-") + itemId)}>
              {storyId ? "Story " + ((role?.stories.findIndex(s => s.id === storyId) ?? -1) + 1)
                : fieldId === "heading" ? "Heading" : "Role summary"}
            </a>
          </span>)} · {reason} {question}
          {action === "refine" && itemId && evidence[0].storyId && checks.rewrite(itemId, evidence[0].storyId)}
        </li>)}</ul>}
    </div>;
  }
  const gaps = record ? findings(record) : [];
  return <>{coverage}{gaps.length ? <aside className="check-gap">
    {gaps.map((gap, index) => <div key={gap.criterion} className="summary-finding">
      <strong>{findingLabel(gap)}</strong>
      {(!index || gap.quote !== gaps[0].quote || gap.fieldId !== gaps[0].fieldId) && <> · “{gap.quote}”</>}
      <p>{gap.reason} {gap.question}</p>
    </div>)}
    {itemId && checks.rewrite(itemId)}
  </aside> : <small className="check-result">{record ? coverage ? "No gap found in evaluated text" : "Checked · No gap found" :
    !checks.live ? "Not checked · " + checks.incomplete(itemId!) : checks.active === itemId ? "Checking" : "Waiting"}</small>}</>;
}

const nonRoles = { summary: "Summary", skills: "Skills", education: "Education" };

// Name a cited passage the way the page labels it and link to its place.
function Citation({ evidence, document }: { evidence: Cited; document: ReviewDocument }) {
  const { itemId, storyId, quote, fieldId } = evidence;
  const jobs = document.companies.flatMap(company => company.roles.map(role => ({ role, employer: company.employer })));
  const job = jobs.find(({ role }) => role.id === itemId);
  const part = itemId.startsWith("section-") ? document.template.sections[Number(itemId.slice(8))]?.label
    : nonRoles[itemId as keyof typeof nonRoles];
  const label = job ? [[job.role.title, job.employer].filter(Boolean).join(", "), storyId ? "Story " + (job.role.stories.findIndex(s => s.id === storyId) + 1)
    : fieldId === "heading" ? "Heading" : "Role summary"].filter(Boolean).join(" · ") : part;
  const target = storyId ? "story-" + storyId : job ? (fieldId === "heading" ? "role-" : "role-summary-") + itemId
    : itemId.startsWith("section-") ? itemId : "section-" + itemId;
  return <div className="report-evidence"><a href={"#" + target}>{label}</a> · “{quote}”</div>;
}

// The approved order is overall judgment, priorities and strengths, then the
// section details, then one list of facts to confirm.
function ReportSummary({ document }: { document: ReviewDocument }) {
  const checks = useContext(Checks);
  if (checks?.reportNote) return <p className="section report" role="status">{checks.reportNote}</p>;
  const report = checks?.report;
  if (!report) return null;
  const { assessment, priorities, strengths, omitted, limited, revised } = report;
  return <section className="section report" aria-label="Full report">
    <h2>Overall assessment</h2>
    {revised && <small>Written before your last applied change. Evaluate again for a new report.</small>}
    {limited && <small>Limited context · This report could not cover every part of the resume.</small>}
    <p>{assessment}</p>
    {!!priorities.length && <>
      <h3>Fix first</h3>
      <ol>{priorities.map(({ evidence, problem, nextStep }, i) => <li key={i}>
        <Citation evidence={evidence} document={document} />
        <p>{problem}</p>
        <p><strong>Next step</strong> · {nextStep}</p>
      </li>)}</ol>
    </>}
    {!!strengths.length && <>
      <h3>Worth keeping</h3>
      <ul>{strengths.map(({ evidence, reason }, i) => <li key={i}>
        <Citation evidence={evidence} document={document} />
        <p>{reason}</p>
      </li>)}</ul>
    </>}
    {!!omitted && <small>{omitted} report {omitted === 1 ? "entry" : "entries"} left out because the cited text could not be verified.</small>}
  </section>;
}

function ReportQuestions({ document }: { document: ReviewDocument }) {
  const questions = useContext(Checks)?.report?.questions;
  if (!questions?.length) return null;
  return <section className="section report" id="report-questions" tabIndex={-1} aria-label="Facts to confirm">
    <h2>Facts to confirm</h2>
    <ol>{questions.map(({ question, resolves, evidence }, i) => <li key={i}>
      <strong>{question}</strong>
      {evidence && <Citation evidence={evidence} document={document} />}
      <p>Settles · {resolves}</p>
    </li>)}</ol>
  </section>;
}

// Earlier evaluations checked individual items. Keep those decisions together
// without inventing a role verdict or transferring a pass to a new summary.
function SavedStoryReview({role}: {role: Role}) {
  const checks = useContext(Checks);
  if (!checks || !role.id) return null;
  const rows = checks.legacy ? checks.records : checks.savedSummaries;
  const items = checks.items.filter(item => item.roleId === role.id);
  if (!items.length) return null;
  return <aside className="role-review" data-state="saved">
    <strong>{checks.legacy ? "Saved story review" : "Saved role summary review"}</strong>
    <ul>{items.map(({itemId}) => {
      const summary = itemId === role.id;
      const row = rows?.find(r => r.itemId === itemId);
      const gaps = row ? findings(row) : [];
      return <li key={itemId}>
        <a href={"#" + (summary ? "role-summary-" : "story-") + itemId}>
          {summary ? "Role summary" : "Story " + (role.stories.findIndex(s => s.id === itemId) + 1)}
        </a>
        {gaps.map(gap => <p key={gap.criterion}>
          <strong>{findingLabel(gap)}</strong> · “{gap.quote}” {gap.reason} {gap.question}
        </p>)}
        {!gaps.length && <small>{row ? "Checked · No gap found" : "Not checked · " + checks.incomplete(itemId)}</small>}
      </li>;
    })}</ul>
  </aside>;
}

function Count({part, itemId}:{part:Section; itemId?: string}) {
  const checks = useContext(Checks);
  if (!checks?.records || part==="profile") return null;
  const items = checks.items.filter(i=>itemId ? i.itemId===itemId : i.section===part || (part==="experience" && (i.section==="roleSummary" || i.section==="role")));
  const partial = items.some(i => checks.partialEvidence.has(i.itemId));
  const done = items.filter(i => checks.fullyChecked.has(i.itemId)).length;
  const total = items.length + (part === "experience" && !checks.legacy ? checks.missingContributions.size : 0);
  const state = done===total ? "" : !checks.live ? "Incomplete" : checks.live.paused ? "Paused" :
    items.some(i=>i.itemId===checks.active) ? "Checking" : "Waiting";
  return <small className="check-count">{!total ? "Skipped" : (state ? state+" · " : "")+done+"/"+total+(partial ? " fully checked" : " checked")}</small>;
}

const storyPreviewLimit = 180;
const protectedClickTarget = 'summary, li[id^="story-"] button.inline-value';

function Job({ role, edit }: { role: Role; edit: (fn: (role: Role) => void) => void }) {
  const checks = useContext(Checks);
  // Keep editable fields outside the keyed guide so changing evidence
  // resets the assessment without remounting the next keyboard or click target.
  const [previewing, setPreviewing] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const keyboardEdit = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!keyboardEdit.current) return;
    const row = document.getElementById(keyboardEdit.current);
    keyboardEdit.current = undefined;
    const details = row?.querySelector("details");
    if (details) details.open = true;
    row?.querySelector("button")?.focus({ preventScroll: true });
  });
  function toggle(id: string, open: boolean) {
    setExpanded(previous => previous[id] === open ? previous : { ...previous, [id]: open });
  }
  const guide = role.id && checks?.guide(role.id);
  const saved = checks?.legacy || checks?.savedSummaries?.some(row => row.itemId === role.id);
  const outcome = saved ? <SavedStoryReview role={role} /> : <Outcome itemId={role.id} role={role} />;
  function content(diff?: Diff) {
    const addition = diff?.(undefined,null);
    return <>
      <div id={"role-summary-" + role.id} className="role-summary">
        <small>Role summary</small>
        {diff ? diff(role.id,role.summary) : <Inline
          multiline
          label="Role summary"
          value={role.summary ?? ""}
          update={(value) =>
            edit((r) => {
              r.summary = value;
            })
          }
        />}
      </div>
      <ul
        onKeyDownCapture={event => {
          const field = event.target;
          if (field instanceof HTMLTextAreaElement && event.key === "Enter" && !event.shiftKey &&
              !event.nativeEvent.isComposing && field.value.trim() !== field.defaultValue)
            keyboardEdit.current = field.closest("li")?.id;
        }}
      >
        {role.stories.map((story, index) => {
          const id = "story-" + story.id;
          const value = visibleStory(story, role.id);
          const label = "Story " + (index + 1);
          const field = diff ? diff(story.id, value) : <Inline
            multiline
            label={label}
            value={value}
            update={(next, target) => {
              if (next.length <= storyPreviewLimit &&
                  target?.closest("details.long-story > summary")?.closest("li")?.id === id)
                keyboardEdit.current = id;
              edit(r => {
                const item = r.stories[index];
                if (item.wording === item.contribution) item.contribution = next;
                item.wording = next;
                item.approved = false;
                item.detected = false;
                delete item.confirmation;
              });
            }}
          />;
          return (
            <li key={story.id} tabIndex={-1} className={checks?.active && checks.active===story.id ? "checking" : undefined} id={id}>
              {value.length > storyPreviewLimit && (!diff || field === value) ? (
                <details className="long-story" open={expanded[id] ?? false}
                  onToggle={event => toggle(id, event.currentTarget.open)}>
                  <summary>
                    {label}
                    <span>{value}</span>
                  </summary>
                  {field}
                </details>
              ) : field}
              {story.id && checks?.exclusion(story.id) && <Outcome itemId={story.id} />}
            </li>
          );
        })}
        {addition && <li>{addition}</li>}
      </ul>
    </>;
  }
  function heading(key: "title" | "team" | "dates" | "location", label: string) {
    return (
      <Inline
        label={label}
        value={role[key] ?? ""}
        update={(value) =>
          edit((r) => {
            r[key] = value;
            if (key === "dates") delete r.period;
            for (const story of r.stories) story.approved = false;
          })
        }
      />
    );
  }
  return (
    <div id={"role-" + role.id} className={checks?.active && checks.active === role.id ? "review-role checking" : "review-role"}>
      <div className="review-row">
        <div className="actions">
          {heading("title", "Role title")}
          {role.assignment?.tenure && <small>Overall tenure · {role.assignment.tenure}</small>}
          {heading("team", "Team")}
          {role.location && heading("location", "Role location")}
        </div>
        {heading("dates", "Role dates")}
      </div>
      {guide ? <RoleGuide key={guide.identity} {...guide.props} role={role} assessment={outcome}
        onPreview={setPreviewing}>{content}</RoleGuide> : outcome}
      {!previewing && content()}
      {!!role.skills?.length && (
        <>
          <small>Skills used</small>
          <div className="actions">
            {role.skills.map((value, k) => (
              <Inline
                key={k}
                tag
                label="Role skill"
                value={value}
                update={(next) =>
                  edit((r) => {
                    if (next) r.skills![k] = next;
                    else r.skills!.splice(k, 1);
                  })
                }
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Skills({ skills, change }: { skills: Recognition["template"]["skills"]; change: Change }) {
  const [adding, setAdding] = useState(false);
  const onBlur = useEditBlur(raw => {
    const value = raw.trim();
    if (value) change(d => { d.template.skills.push({ label: "", value }); });
    setAdding(false);
  });
  return (
    <div className="actions review-skills">
      {skills.map(({ label, value }, i) => {
        const tokens = skillTokens(value);
        return (
          <div key={i}>
            {label && <small>{label}</small>}
            <div className="actions">
              {tokens.map((match, k) => (
                <Inline
                  key={k}
                  tag
                  label={label || "Skill"}
                  value={match.value}
                  update={(next) =>
                    change((d) => {
                      const { start, end } = match;
                      const row = d.template.skills[i];
                      if (next) row.value = value.slice(0, start) + next + value.slice(end);
                      else if (tokens.length === 1) d.template.skills.splice(i, 1);
                      else
                        row.value = tokens
                          .filter((token) => token !== match)
                          .map((token) => token.value)
                          .join(", ");
                    })
                  }
                />
              ))}
            </div>
          </div>
        );
      })}
      {adding ? (
        <input
          aria-label="New skill"
          autoFocus
          onBlur={onBlur}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.value = "";
            if (event.key === "Escape" || event.key === "Enter") event.currentTarget.blur();
          }}
        />
      ) : (
        <button onClick={() => setAdding(true)}>Add skill</button>
      )}
    </div>
  );
}

function Fields({ document, change, part, index }: { document: ReviewDocument; change: Change; part: Section; index?: number }) {
  const { template, companies } = document;
  const checks = useContext(Checks);
  switch (part) {
    case "profile":
      return (
        <div className="review-grid">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
            <div key={key}>
              <small>{labels[key]}</small>
              <Inline
                label={labels[key]}
                value={template[key]}
                update={(value) =>
                  change((d) => {
                    d.template[key] = value;
                  })
                }
              />
            </div>
          ))}
          {(["links", "custom"] as const).flatMap((group) =>
            template[group].map(({ label, value }, i) => {
              const title = label || (group === "links" ? "Link" : "Custom field");
              return (
                <div key={group + i}>
                  <small>{title}</small>
                  <Inline
                    label={title}
                    value={value}
                    update={(next) =>
                      change((d) => {
                        d.template[group][i].value = next;
                      })
                    }
                  />
                </div>
              );
            }),
          )}
        </div>
      );
    case "summary":
      return (
        <Inline
          multiline
          label="Resume summary"
          value={template.summary}
          update={(value) =>
            change((d) => {
              d.template.summary = value;
            })
          }
        />
      );
    case "education":
      return (
        <>
          <Inline
            multiline
            label="Education"
            value={template.education}
            update={(value) =>
              change((d) => {
                d.template.education = value;
              })
            }
          />
          {template.schools?.map((school, i) => (
            <p key={i}>{Object.values(school).filter(Boolean).join(" · ")}</p>
          ))}
        </>
      );
    case "skills":
      return <Skills skills={template.skills} change={change} />;
    case "experience":
      return companies.length ? (
        companies.map(({ employer, roles, id }, i) => (
          <article className="review-company" key={id}>
            <h3>
              <Inline
                label="Company"
                value={employer}
                update={(value) =>
                  change((d) => {
                    const company = d.companies[i];
                    company.employer = value;
                    for (const role of company.roles)
                      for (const story of role.stories) story.approved = false;
                  })
                }
              />
            </h3>
            {roles.map((role, j) => (
              <Job key={role.id} role={role} edit={(fn) => change((d) => fn(d.companies[i].roles[j]))} />
            ))}
          </article>
        ))
      ) : (
        <p>No roles found. Check the original text.</p>
      );
    case "sections":
      return template.sections.map(({ label, value }, i) => (index === undefined || index === i) && (
        <div key={i} id={index === undefined ? "section-"+i : undefined}
          className={index === undefined && checks?.active==="section-"+i ? "checking" : undefined}>
          {index === undefined && <small>{label}</small>}
          <Inline
            label={label || "Other section"}
            multiline
            value={value}
            update={(next) =>
              change((d) => {
                d.template.sections[i].value = next;
              })
            }
          />
          <Outcome itemId={"section-"+i} />
        </div>
      ));
  }
}

function revealReviewTarget(target: HTMLElement) {
  const section = target.closest("section")?.querySelector<HTMLDetailsElement>(":scope > details.review-section");
  const story = target.querySelector<HTMLDetailsElement>(":scope > details.long-story");
  if (section) section.open = true;
  if (story) story.open = true;
}

function toolbarInset() {
  const header = document.querySelector("header");
  return header && ["sticky", "fixed"].includes(getComputedStyle(header).position)
    ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
}

// Track the processing section, even when the last accepted row belongs to
// the previous section. The browser clamps the requested offset at each end.
function followCard(card: HTMLElement, result?: HTMLElement | null) {
  const bar = document.querySelector(".check-bar.live");
  const top = Math.max(toolbarInset() + (bar?.getBoundingClientRect().height ?? 0), window.visualViewport?.offsetTop ?? 0);
  const bottom = window.visualViewport
    ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight;
  const height = bottom - top;
  const box = card.getBoundingClientRect();
  let delta = box.top + (box.height - height) / 2 - top;
  if (box.height > height) {
    delta = box.top - top - 12;
    if (result && result !== card && card.contains(result)) {
      const row = result.getBoundingClientRect();
      delta = Math.max(delta, row.top + Math.min(row.height / 2, height / 3) - top - height / 2);
    }
  }
  card.style.setProperty("--follow-inset", top + "px");
  if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
}

export function ResumeReview({
  name,
  rename,
  completion,
  checks,
  document,
  activity,
  status,
  change,
  save,
  children,
  original,
  footer,
  follow,
  setFollow,
}: {
  name: string;
  rename?: (value: string) => void;
  completion?: "local" | "complete" | "partial";
  checks?: ReviewChecks;
  document?: ReviewDocument;
  activity?: Activity;
  status: string;
  change?: Change;
  save?: () => void;
  children?: ReactNode;
  original?: ReactNode;
  footer?: ReactNode;
  follow: boolean;
  setFollow: (value: boolean) => void;
}) {
  const [view, setView] = useState("Structured");
  const id = useId();
  const edit = useRef<PendingEdit | undefined>(undefined);
  const tabs = !!original && !activity && !!document;
  const showOriginal = tabs && view === "Original";
  const header = useRef<HTMLDivElement>(null);
  const announced = useRef(false);
  useLayoutEffect(() => {
    if (!completion) { announced.current = false; return; }
    if (announced.current) return;
    announced.current = true;
    const node = header.current;
    if (!node || !follow) return;
    const box = node.getBoundingClientRect();
    const top = Math.max(toolbarInset(), window.visualViewport?.offsetTop ?? 0);
    const bottom = window.visualViewport
      ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight;
    if (box.top < top || box.bottom > bottom) {
      window.scrollBy({ top: box.top - top - 16, behavior: "instant" });
    } else if (window.scrollY && window.scrollY < (window.document.querySelector("header")?.offsetHeight ?? 0)) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [completion, follow]);
  const active = activity?.paused ? undefined : activity?.part;
  const pending = document?.rows.filter((row) => row.label === "Unassigned") ?? [];
  const visible = activity?.visible ?? (Object.keys(sections) as Section[]).filter(
    (key) => key !== "sections" || document?.template.sections.length,
  );
  const cards = reviewCards(visible, activity ? undefined : document);
  const target = showOriginal ? undefined : checks?.active;
  const targetSection = checks?.items.find(i=>i.itemId===target)?.section;
  const acceptedTarget = target ? (targetSection === "role" ? "role-"+target : targetSection === "roleSummary" ? "role-summary-"+target : targetSection === "experience"
    ? "story-"+target : target.startsWith("section-") ? target : "section-"+target)
    : activity?.paused ? undefined : activity?.target;
  useLayoutEffect(() => {
    if (!follow) return;
    const result = acceptedTarget ? window.document.getElementById(acceptedTarget) : null;
    const card = target ? result : active ? window.document.getElementById("section-" + active) : result?.closest("section");
    if (!card) return;
    revealReviewTarget(result && card.contains(result) ? result : card);
    const align = () => followCard(card, result);
    align();
    const observer = new ResizeObserver(align);
    observer.observe(card);
    const bar = window.document.querySelector(".check-bar.live");
    if (bar) observer.observe(bar);
    window.visualViewport?.addEventListener("resize", align);
    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener("resize", align);
    };
  }, [follow, active, acceptedTarget, target]);
  const scanning = !!activity || !!checks?.live;
  useLayoutEffect(() => {
    if (!scanning || !follow) return;
    // Listen for user intent, not scroll events caused by Follow itself.
    const manual = () => setFollow(false);
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
      if (["PageUp", "PageDown", "Home", "End", "ArrowDown", "ArrowUp"].includes(event.key)) manual();
    }
    window.addEventListener("wheel", manual, { passive: true });
    window.addEventListener("touchmove", manual, { passive: true });
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("wheel", manual);
      window.removeEventListener("touchmove", manual);
      window.removeEventListener("keydown", key);
    };
  }, [follow, scanning, setFollow]);
  return (
    <div className="resume-review" onFocusCapture={event=>{
      if ((activity && event.target.closest("section summary")) ||
          (checks?.live && event.target.closest("section, [role=tablist]"))) setFollow(false);
    }} onClickCapture={event => {
      if (event.target instanceof Element) {
        const link = event.target.closest<HTMLAnchorElement>('a[href^="#"]');
        const destination = link && window.document.getElementById(link.hash.slice(1));
        if (destination && event.currentTarget.contains(destination)) revealReviewTarget(destination);
        if (scanning && event.target.closest("section summary")) setFollow(false);
      }
      const current = edit.current;
      if (!current || !(event.target instanceof Element) || current.field === event.target ||
          event.target.closest('[role="tablist"], .review-original')) return;
      edit.current = undefined;
      current.finish(event.target);
    }}>
      <div ref={header}>
        <small>Resume workspace › {activity ? "Scan" : checks?.live ? "Evaluate" : document ? "Review" : "Scan stopped"}</small>
        <div className="review-row">
          <h1 tabIndex={-1}>{rename && document && !activity && !checks?.live && !showOriginal
            ? <Inline label="Resume name" value={name} update={rename} />
            : name}</h1>
          <div className="actions">
            {!showOriginal && checks?.button}
            <button className="main" disabled={!save || !!activity} onClick={save}>
              Save resume
            </button>
          </div>
        </div>
        <div className="review-row">
          <div role="status" aria-atomic="true" className="review-status">
            {completion && !showOriginal && !checks?.records ? (
              <div className="review-ready">
                <CircleCheck size={20} aria-hidden="true" />
                <div>
                  <strong>Resume ready to review</strong>
                  <p>{completion === "partial" ? "Check the locally extracted details before evaluating or saving." :
                    "Check the details, then evaluate or save your resume."}</p>
                </div>
              </div>
            ) : checks?.records && !showOriginal ? null : <p>{showOriginal ? "Original text · Read only" :
              activity?.paused ? "Scan paused. The provider may still be processing." : status}</p>}
          </div>
          {activity && (
            <div className="actions">
              <button aria-pressed={follow} onClick={() => setFollow(!follow)}>
                Follow {follow ? "on" : "off"}
              </button>
              {activity.togglePause && (
                <button onClick={activity.togglePause}>{activity.paused ? "Resume scan" : "Pause scan"}</button>
              )}
              {activity.stop && <button onClick={activity.stop}>Stop scan</button>}
            </div>
          )}
        </div>
      </div>
      {children}
      {!showOriginal && checks?.options}
      {checks?.status && <div className={"review-row check-bar"+(checks.live?" live":"")}>
        {checks.status}
        {checks.live && <div className="actions">
          <button aria-pressed={follow} onClick={()=>setFollow(!follow)}>Follow {follow?"on":"off"}</button>
          {checks.controls}
        </div>}
      </div>}
      {tabs && (
        <div role="tablist" aria-label="Resume view" className="input-method">
          {["Structured", "Original"].map(label => (
            <button key={label} type="button" role="tab" id={id + label}
              aria-selected={view === label} tabIndex={view === label ? 0 : -1}
              aria-controls={id + label + "-panel"}
              onPointerDown={event => event.currentTarget.focus({ preventScroll: true })}
              onClick={() => setView(label)}
              onKeyDown={event => {
                const key = event.key;
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
                event.preventDefault();
                const next = key === "Home" ? "Structured" : key === "End" ? "Original" :
                  label === "Structured" ? "Original" : "Structured";
                setView(next);
                window.document.getElementById(id + next)?.focus();
              }}>
              {label}
            </button>
          ))}
        </div>
      )}
      <Checks.Provider value={checks}>
      <Pending.Provider value={edit}>
        <div hidden={showOriginal} role={tabs ? "tabpanel" : undefined}
          id={id + "Structured-panel"} aria-labelledby={tabs ? id + "Structured" : undefined}
          onMouseDownCapture={event => {
            if (window.document.activeElement?.matches("textarea, input") &&
                event.target instanceof Element && event.target.closest(protectedClickTarget))
              event.preventDefault();
          }}
          onClickCapture={event => {
            if (event.target instanceof Element)
              event.target.closest<HTMLElement>(protectedClickTarget)?.focus({ preventScroll: true });
          }}>
          {!activity && document && (
            <nav aria-label="Resume sections" onClick={()=>{if(checks?.live)setFollow(false);}}>
              {cards.map(({ id, title }) => (
                <a key={id} href={"#" + id}>
                  {title}
                </a>
              ))}
              {!!checks?.report?.questions.length && <a href="#report-questions">Facts to confirm</a>}
            </nav>
          )}
          {!activity && document && <ReportSummary document={document} />}
          {!activity && !!pending.length && document && change && (
            <details className="section needs-review">
              <summary>
                Needs review · {pending.length} unassigned {pending.length === 1 ? "line" : "lines"}
              </summary>
              {pending.map((row) => (
                <Unassigned key={row.line} row={row} companies={document.companies} change={change} />
              ))}
            </details>
          )}
          {(activity || document) && cards.map(({ id, part: key, title, index }) => (
            <section
              tabIndex={-1}
              id={id}
              key={id}
              aria-busy={active === key}
              className={"section" + (active === key ? " running" : checks?.active && (checks.active===key || id===checks.active) ? " checking" : "")}
            >
              <details open className="review-section">
                <summary><h2>
                  {active === key && <span className="orb3 mini" aria-hidden="true" />}
                  {title} <Count part={key} itemId={index === undefined ? undefined : id} />
                </h2></summary>
                <fieldset disabled={!!activity}>
                  {document && change && (!activity || activity.completed?.has(key)) ? (
                    <Fields part={key} index={index} document={document} change={change} />
                  ) : (
                    <div className="waiting" />
                  )}
                  <Outcome itemId={key} />
                </fieldset>
              </details>
            </section>
          ))}
          {!activity && document && <ReportQuestions document={document} />}
        </div>
      </Pending.Provider>
      </Checks.Provider>
      {tabs && <div role="tabpanel" className="section review-original" id={id + "Original-panel"}
        aria-labelledby={id + "Original"} hidden={!showOriginal}>
        {showOriginal && original}
      </div>}
      {!activity && !document && original && (
        <details><summary>Show original resume</summary>{original}</details>
      )}
      {footer}
    </div>
  );
}
