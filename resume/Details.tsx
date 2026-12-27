import { useLayoutEffect, useRef, type ReactNode } from "react";
import { PartialCard, active, included, type Preview } from "./Scanning";
import type { Part } from "./scan";
import { Edit } from "./Edit";
import type { Change } from "./store";
import type { Template } from "./template";

type Group = "links" | "custom" | "skills" | "sections";
const groups = {
  links: ["Links", "Link label", "URL", "link"],
  custom: ["Custom fields", "Field label", "Value", "field"],
  skills: ["Skills", "Category", "Skill", "skill"],
  sections: ["Custom sections", "Section title", "Content", "section"],
} as const;
const profile = {
  name: "Full name",
  email: "Email",
  phone: "Phone",
  location: "Location",
  authorization: "Work authorization (optional)",
};
const fields = Object.keys(profile) as (keyof typeof profile)[];

function Pairs({
  group,
  data,
  change,
}: {
  group: Group;
  data: Template;
  change: Change;
}) {
  const [title, label, value, action] = groups[group];
  const parent = useRef<HTMLDivElement>(null);
  const count = data[group].length;
  const adding = useRef(false);
  useLayoutEffect(() => {
    if (adding.current)
      parent.current
        ?.querySelector<HTMLInputElement>(".pair:last-child input")
        ?.focus();
    adding.current = false;
  }, [count]);
  return (
    <div ref={parent} className="pair-list">
      <div className="actions">
        <strong>{title}</strong>
        <button
          onClick={() => {
            adding.current = true;
            change((d) => d.template[group].push({ label: "", value: "" }));
          }}
        >
          Add {action}
        </button>
      </div>
      {data[group].map((row, i) => (
        <div key={i} className="pair">
          <label>
            {label}
            <input
              value={row.label}
              onChange={(e) =>
                change((d) => {
                  d.template[group][i].label = e.target.value;
                })
              }
            />
          </label>
          <label>
            {value}
            <textarea
              rows={group === "sections" ? 4 : 2}
              value={row.value}
              onChange={(e) =>
                change((d) => {
                  d.template[group][i].value = e.target.value;
                })
              }
            />
          </label>
          <button onClick={() => change((d) => d.template[group].splice(i, 1))}>
            Remove {action}
          </button>
        </div>
      ))}
    </div>
  );
}

function Panel({
  preview,
  part,
  title,
  hint,
  edit,
  children,
  view,
  open = false,
}: {
  preview?: Preview;
  part: Part;
  title: string;
  hint: string;
  edit: string;
  children: ReactNode;
  view: ReactNode;
  open?: boolean;
}) {
  const running = active(preview, part);
  const selected = included(preview, part);
  const panel = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (selected && panel.current) panel.current.open = true;
  }, [selected]);
  return (
    <details
      data-section={part}
      ref={panel}
      className={"section component" + (running ? " running" : "")}
      open={open}
    >
      <summary>
        <strong>{title}</strong>
        <small>{hint}</small>
      </summary>
      <PartialCard view={preview} part={part} />
      <Edit label={edit} view={selected ? null : view}>
        {children}
      </Edit>
    </details>
  );
}

export function Details({
  preview,
  data,
  change,
  children,
}: {
  preview?: Preview;
  children: ReactNode;
  data: Template;
  change: Change;
}) {
  const pairs = (key: Group) => (
    <Pairs group={key} data={data} change={change} />
  );
  const rows = (key: Group) =>
    data[key].map((row, i) => (
      <div key={i}>
        <dt>{row.label || groups[key][2]}</dt>
        <dd>{row.value}</dd>
      </div>
    ));
  return (
    <div>
      <Panel
        title="Profile"
        hint="Contact, links and additional details"
        part="profile"
        preview={preview}
        edit="profile"
        open
        view={
          <>
            <dl>
              {fields.map(
                (k) =>
                  data[k] && (
                    <div key={k}>
                      <dt>{profile[k]}</dt>
                      <dd>{data[k]}</dd>
                    </div>
                  ),
              )}
              {rows("links")}
              {rows("custom")}
            </dl>
            <small>
              Profile is excluded from evaluation. Review any detected details.
            </small>
          </>
        }
      >
        <div className="fields">
          {fields.map((k) => (
            <label key={k}>
              {profile[k]}
              <input
                type={k === "phone" ? "tel" : k === "email" ? "email" : "text"}
                value={data[k]}
                placeholder={
                  k === "authorization" ? "Use your own wording" : undefined
                }
                onChange={(e) =>
                  change((d) => {
                    d.template[k] = e.target.value;
                  })
                }
              />
            </label>
          ))}
        </div>
        {pairs("links")}
        {pairs("custom")}
      </Panel>
      <Panel
        title="Skills"
        hint="Optional skills and categories"
        part="skills"
        preview={preview}
        edit="skills"
        view={<dl>{rows("skills")}</dl>}
      >
        {pairs("skills")}
      </Panel>
      {children}
      <Panel
        title="Education"
        hint="Schools, degrees and training"
        part="education"
        preview={preview}
        edit="education"
        view={
          <>
            <p className="response">{data.education}</p>
          </>
        }
      >
        <label>
          Education
          <textarea
            rows={3}
            value={data.education}
            onChange={(e) =>
              change((d) => {
                d.template.education = e.target.value;
              })
            }
          />
        </label>
      </Panel>
      <Panel
        title="Summary"
        hint="Optional overview"
        part="summary"
        preview={preview}
        edit="summary"
        view={<p className="response">{data.summary}</p>}
      >
        <label>
          Summary
          <textarea
            rows={4}
            value={data.summary}
            onChange={(e) =>
              change((d) => {
                d.template.summary = e.target.value;
              })
            }
          />
        </label>
      </Panel>
      <Panel
        title="Other sections"
        hint="Projects, certifications and custom sections"
        part="sections"
        preview={preview}
        edit="sections"
        view={<dl>{rows("sections")}</dl>}
      >
        {pairs("sections")}
      </Panel>
    </div>
  );
}
