import Link from "next/link";
import { useMemo, useState } from "react";
import { providers, type Provider } from "../agents";
import type { Workspace } from "../plan";
import { experienceBlocks, type Template } from "./template";
import {
  scanFieldLimit,
  scanStoryCount,
  scanStoryLimit,
  scanRole,
  scanRequest,
  scanInstructions,
  type ScanRequest,
  type ScanTask,
} from "./scan";

export type Approval = { input: ScanRequest; current: () => boolean };
export const labels = {
  name: "Full name",
  email: "Email",
  phone: "Phone",
  location: "Location",
  authorization: "Work authorization",
};
type ContactField = ScanTask["profile"][number]["field"];
function choices(source: string, t: Template) {
  const rows: {
    group: keyof Omit<ScanTask, "kind">;
    field: ContactField;
    label: string;
    pairLabel?: string;
    value: string;
  }[] = [];
  function add(
    group: (typeof rows)[number]["group"],
    label: string,
    value: string,
    field: ContactField = "unassigned",
  ) {
    if (value.trim() && source.includes(value))
      rows.push({ group, label, value, field });
  }
  for (const [key, label] of Object.entries(labels))
    add(
      "profile",
      label,
      t[key as keyof typeof labels],
      key as keyof typeof labels,
    );
  for (const field of ["links", "custom"] as const)
    for (const row of t[field])
      add("profile", row.label || "Profile", row.value, field);
  function pairs(group: "skills" | "sections", label: string) {
    for (const row of t[group])
      if (
        row.value.trim() &&
        source.includes(row.label) &&
        source.includes(row.value)
      )
        rows.push({
          group,
          label,
          pairLabel: row.label,
          value: row.value,
          field: "unassigned",
        });
  }
  pairs("skills", "Skills");
  const blocks = experienceBlocks(source);
  const roles = blocks.filter(scanRole);
  for (const text of roles) add("experience", "Experience", text);
  add("education", "Education", t.education);
  add("summary", "Summary", t.summary);
  pairs("sections", "Other sections");
  return { rows, skipped: blocks.length > roles.length };
}

export function Sharing({
  workspace,
  source,
  template,
  approve,
}: {
  workspace: Workspace;
  source: string;
  template: Template;
  approve: (a: Approval) => void;
}) {
  const { connections } = workspace.plan;
  const [dest, setDest] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const { rows, skipped } = useMemo(
    () => choices(source, template),
    [source, template],
  );
  const [provider, engine] = dest.split("/") as [Provider, string];
  const task: ScanTask = {
    kind: "scan",
    profile: [],
    experience: [],
    skills: [],
    sections: [],
    education: "",
    summary: "",
  };
  const key = (i: number) => JSON.stringify([i, rows[i]]);
  for (const [i, { group, value, field, pairLabel }] of rows.entries())
    if (selected.includes(key(i))) {
      if (group === "education" || group === "summary") task[group] = value;
      else if (group === "profile") task.profile.push({ field, value });
      else if (group === "experience") task.experience.push(value);
      else task[group].push({ label: pairLabel ?? "", value });
    }
  const duplicate = task.profile.some((row) => row.value === extra.trim());
  if (extra.trim())
    task.profile.push({ field: "unassigned", value: extra.trim() });
  const invalid = !!extra.trim() && !source.includes(extra.trim());
  const storyCount = scanStoryCount(task.experience);
  const overLimit = storyCount > scanStoryLimit;
  const input = scanRequest.safeParse({ provider, engine, task }).data;
  const valid =
    input &&
    connections.includes(provider) &&
    !invalid &&
    new Blob([JSON.stringify(input)]).size <= 65536;
  return (
    <section className="section sharing" aria-label="Sharing preview">
      <h2>Sharing preview</h2>
      {!connections.length ? (
        <p>
          <Link href="/agents" target="_blank" rel="noopener">
            Connect an agent
          </Link>{" "}
          to scan this resume, or review locally without sharing.
        </p>
      ) : (
        <>
          <label>
            Scan agent and model
            <select
              value={dest}
              onChange={(e) => {
                setDest(e.target.value);
                setSelected([]);
                setExtra("");
              }}
            >
              <option value="">Select a connection</option>
              {connections.map((id) =>
                providers[id].engines.map((model) => (
                  <option key={model} value={id + "/" + model}>
                    {providers[id].name} · {model}
                  </option>
                )),
              )}
            </select>
          </label>
          <p>
            Choose the exact text to send once. Leave Profile unchecked to keep
            it local. Check every excerpt for personal details. Evaluation
            excludes Profile.
          </p>
          {rows.map(({ group, label, value, pairLabel }, i) => (
            <label className="choice" key={i}>
              <input
                type="checkbox"
                disabled={value.length > scanFieldLimit}
                checked={selected.includes(key(i))}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, key(i)]
                      : selected.filter((k) => k !== key(i)),
                  )
                }
              />
              <span>
                <strong>
                  {group === "profile" ? "Profile · " : ""}
                  {label}
                </strong>
                {pairLabel && <span className="excerpt">{pairLabel}</span>}
                <span className="excerpt">{value}</span>
                {value.length > scanFieldLimit && (
                  <small>
                    Kept local. Scan fields are limited to {scanFieldLimit} characters.
                  </small>
                )}
              </span>
            </label>
          ))}
          <label>
            Additional Profile value to share (optional)
            <input
              value={extra}
              placeholder="Exact text from your file"
              onChange={(e) => setExtra(e.target.value)}
            />
          </label>
          {duplicate && (
            <small>This value is already selected. Clear the additional value.</small>
          )}
          {invalid && (
            <small>Copy one exact value from the extracted text.</small>
          )}
          {(skipped || !rows.some((r) => r.group === "experience")) && (
            <p>
              {skipped ? "Unclear roles stay local." : "No clear role excerpts."}{" "}
              Review unassigned text locally or correct the source.
            </p>
          )}
          <details>
            <summary>Exact request and instructions</summary>
            <p>{scanInstructions}</p>
            <div className="source">
              {JSON.stringify({ provider, engine, task }, null, 2)}
            </div>
          </details>
          <p>
            {task.profile.length
              ? task.profile.length + " Profile fields selected."
              : "Profile stays local."}{" "}
            By scanning, you agree to send these values once to the selected
            provider. This may use your allowance.
          </p>
          {overLimit && (
            <small>
              You selected {storyCount} stories. Select at most {scanStoryLimit}{" "}
              stories across all roles per scan.
            </small>
          )}
          {dest && !valid && !invalid && !duplicate && !overLimit &&
            selected.length > 0 && (
              <small>
                Selection too large or unsupported. Select fewer excerpts.
              </small>
            )}
          <button
            className="main"
            disabled={!valid}
            onClick={() => {
              if (valid && workspace.isCurrent())
                approve({ input, current: workspace.isCurrent });
            }}
          >
            Scan with {provider ? providers[provider].name : "selected agent"}
          </button>
        </>
      )}
    </section>
  );
}
