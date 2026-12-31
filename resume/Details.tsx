import { Unfinished, useUnfinished } from "./Unfinished";
import { CopyProfile } from "./Reuse";
import { useContext, useState, useLayoutEffect, useRef, type ReactNode } from "react";
import { PartialCard, active, included, type Preview } from "./Scanning";
import type { Part } from "./scan";
import { Edit, Field } from "./Edit";
import type { Change } from "./store";
import { removeSection, type Template } from "./template";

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
          <button onClick={() => change((d) => {
            if (group === "sections") removeSection(d.template, i);
            else d.template[group].splice(i, 1);
          })}>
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
  beforeEdit,
  children,
  view,
  open = false,
}: {
  preview?: Preview;
  part: Part;
  title: string;
  hint: string;
  edit: string;
  beforeEdit?: () => boolean;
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
      <Edit label={edit} beforeEdit={beforeEdit} view={selected ? null : view}>
        {children}
      </Edit>
    </details>
  );
}

type Props = {
  preview?: Preview;
  data: Template;
  change: Change;
  shared?: boolean;
};
export function Profile({ data, change, preview, shared }: Props) {
  return (
    <Panel
      title="Profile"
      hint="Contact, links and additional details"
      part="profile"
      preview={preview}
      edit="profile"
      open
      view={
        <>
          <div className="fields">
            {fields.map((k) => (
              <Field
                key={k}
                label={profile[k]}
                value={data[k]}
                update={(value) =>
                  change((d) => {
                    d.template[k] = value;
                  })
                }
              />
            ))}
            {(["links", "custom"] as const).map((group) =>
              data[group].map((row, i) => (
                <Field
                  multiline
                  key={group + i}
                  label={row.label || groups[group][2]}
                  value={row.value}
                  update={(value) =>
                    change((d) => {
                      d.template[group][i].value = value;
                    })
                  }
                />
              )),
            )}
          </div>
          {!shared && <CopyProfile change={change} data={data} />}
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
      <Pairs group="links" data={data} change={change} />
      <Pairs group="custom" data={data} change={change} />
    </Panel>
  );
}

function Skills({ data, change, edited, setEdited }: Props & {
  edited: boolean;
  setEdited: (edited: boolean) => void;
}) {
  const [active, setActive] = useState<number>();
  const transient = useContext(Unfinished);
  const unfinished = active !== undefined && edited;
  useUnfinished(unfinished);
  function editTag(index: number) {
    if (active === index) return;
    if (unfinished && !confirm("Discard the unfinished skill?")) return;
    setEdited(false);
    setActive(index);
  }
  const tags = data.skills.flatMap(({ label, value }, row) => {
    const tokens = Array.from(value.matchAll(/[^,;，、；\n]+/g))
      .filter(([part]) => part.trim())
      .map(({ 0: part, index }) => ({
        start: index + part.length - part.trimStart().length,
        end: index + part.trimEnd().length,
        value: part.trim(),
      }));
    if (!tokens.length && label.trim())
      tokens.push({ start: 0, end: value.length, value: "" });
    return tokens.map((token, i) => ({
      ...token,
      label,
      row,
      before: tokens[i - 1]?.end,
      after: tokens[i + 1]?.start,
    }));
  });

  function updateTag(index: number, next?: Template["skills"][number]) {
    const tag = tags[index];
    change(({ template: { skills } }) => {
      if (!tag) {
        if (next) skills.push(next);
        return;
      }
      const { row, label, start, end, before, after } = tag;
      const source = skills[row];
      const { value } = source;
      if (next && next.label === label) {
        source.value = value.slice(0, start) + next.value + value.slice(end);
        return;
      }
      const left = before === undefined ? [] : [{ label, value: value.slice(0, before) }];
      const right = after === undefined ? [] : [{ label, value: value.slice(after) }];
      if (!next && left.length && right.length) {
        source.value = value.slice(0, start) + value.slice(after);
      } else {
        skills.splice(row, 1, ...left, ...(next ? [next] : []), ...right);
      }
    });
    setEdited(false);
    setActive(undefined);
  }
  return (
    <>
      <div className="actions">
        {tags.map(({ label, value }, i) => (
          <span className="pill" key={i}>
            <button onClick={() => editTag(i)}>
              {label && <small>{label}</small>}
              <span>{value}</span>
            </button>
            <button
              disabled={unfinished}
              aria-label={"Remove " + (value || label)}
              onClick={() => updateTag(i)}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <button onClick={() => editTag(tags.length)}>Add skill</button>
      {active !== undefined && (
        <form
          key={active}
          onChange={transient ? () => setEdited(true) : undefined}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const value = String(form.get("value")).trim();
            if (!value || !value.replace(/[,;，、；\s]/g, "")) return;
            updateTag(active, {
              value,
              label: String(form.get("label")).trim(),
            });
          }}
        >
          <label>
            Skill
            <input required name="value" defaultValue={tags[active]?.value} />
          </label>
          <label>
            Category (optional)
            <input name="label" defaultValue={tags[active]?.label} />
          </label>
          <button>Save skill</button>
          <button type="button" onClick={() => { setEdited(false); setActive(undefined); }}>
            Cancel
          </button>
        </form>
      )}
    </>
  );
}

const schoolFields = {
  school: "School",
  degree: "Degree",
  subject: "Field of study",
  dates: "Dates",
  location: "School location",
  details: "Details",
};
function Education({ data, change }: Props) {
  return (
    <>
      <Field
        label="Education"
        multiline
        hideEmpty
        value={data.education}
        update={(value) =>
          change((d) => {
            d.template.education = value;
          })
        }
      />
      {data.schools?.map((school, i) => (
        <div className="card" key={i}>
          <div className="fields">
            {(Object.keys(schoolFields) as (keyof typeof schoolFields)[]).map(
              (key) => (
                <Field
                  key={key}
                  label={schoolFields[key]}
                  value={school[key]}
                  multiline={key === "details"}
                  update={(value) =>
                    change((d) => {
                      d.template.schools![i][key] = value;
                    })
                  }
                />
              ),
            )}
          </div>
          <button
            onClick={() =>
              change((d) => {
                d.template.schools!.splice(i, 1);
                if (!d.template.schools!.length) delete d.template.schools;
              })
            }
          >
            Remove education
          </button>
        </div>
      ))}
      <button
        onClick={() =>
          change((d) => {
            (d.template.schools ??= []).push({
              school: "",
              degree: "",
              subject: "",
              dates: "",
              location: "",
              details: "",
            });
          })
        }
      >
        Add education
      </button>
    </>
  );
}

export function Details({
  preview,
  data,
  change,
  children,
  blank,
}: {
  preview?: Preview;
  children: ReactNode;
  blank: boolean;
  data: Template;
  change: Change;
}) {
  const [skillEdited, setSkillEdited] = useState(false);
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
      <Profile {...{ data, change, preview }} />
      <Panel
        title="Skills"
        hint="Optional skills and categories"
        part="skills"
        preview={preview}
        edit="skills"
        open={blank}
        beforeEdit={() => {
          if (skillEdited && !confirm("Discard the unfinished skill?")) return false;
          setSkillEdited(false);
          return true;
        }}
        view={<Skills data={data} change={change} edited={skillEdited} setEdited={setSkillEdited} />}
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
        open={blank}
        view={<Education data={data} change={change} />}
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
