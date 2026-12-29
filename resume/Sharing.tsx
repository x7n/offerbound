import type { Rubric } from "./rubric";
import Link from "next/link";
import { useState } from "react";
import { providers, type Provider } from "../agents";
import { modelConsentKey, testedModels, type Workspace } from "../plan";
import { segmentExperience, readTemplate } from "./template";
import { factAt, sourceMetrics } from "./protocol";
import { safeLine } from "./roles";
import {
  scanFieldLimit,
  scanStoryCount,
  scanStoryLimit,
  scanRole,
  scanRequest,
  type ScanRequest,
  type ScanTask,
} from "./scan";

export const labels = {
  name: "Full name",
  email: "Email",
  phone: "Phone",
  location: "Location",
  authorization: "Work authorization",
};
type Destination = {
  provider: Provider;
  engine: string;
  profile: boolean;
  current: () => boolean;
};
export type Approval = {
  input: ScanRequest;
  localBlocks: Map<string, string>;
  current: () => boolean;
  omitted: boolean;
  partial: boolean;
};
export type Entry = { approval?: Approval; message: string };

export function useScope(workspace: Workspace) {
  const { plan } = workspace;
  const verified = testedModels(plan, "scan");
  const [selection, setSelection] = useState(() => modelConsentKey(plan, verified[0]));
  const [profile, setProfile] = useState(false);
  const selected = verified.find((t) => modelConsentKey(plan, t) === selection);
  // Once the UI falls back to local, a later change in another tab must
  // never silently restore sharing or the previous Profile opt-in.
  if (selection && !selected) {
    setSelection(undefined);
    setProfile(false);
  }
  const destination: Destination | undefined = selected && {
    provider: selected.provider,
    engine: selected.engine,
    profile,
    current: workspace.isCurrent,
  };
  const controls = (
    <div className="scope">
      <label>
        Scan agent and model
        <select
          value={selected?.id ?? ""}
          onChange={(e) => {
            setSelection(modelConsentKey(plan, verified.find((t) => t.id === e.target.value)));
            setProfile(false);
          }}
        >
          {verified.map((t) => (
            <option key={t.id} value={t.id}>
              {providers[t.provider].name} · {t.engine}
            </option>
          ))}
          <option value="">Keep everything local</option>
        </select>
      </label>
      {selected ? (
        <>
          <label className="choice">
            <input
              type="checkbox"
              checked={profile}
              onChange={(e) => setProfile(e.target.checked)}
            />
            Include Profile for extraction only (name, email, phone, location,
            work authorization and links)
          </label>
          <p>
            Choosing, dropping or pasting a resume, or starting a saved scan,
            sends recognized skills, experience, education, summary and
            projects, awards, certifications and languages
            {profile ? " plus Profile" : ""} to{" "}
            {providers[selected.provider].name}.{" "}
            {profile ? "" : "Profile stays local. "}Personal details within
            these sections may also be sent.
          </p>
          <small>
            Baseline · Local scope and impact checks, then one overall agent
            review of validated experience only. Unrecognized experience may
            be omitted. Up to two calls may use your allowance.
            Original file stays here.
          </small>
        </>
      ) : (
        <p>
          Nothing is sent.{" "}
          {verified.length ? (
            "Choose a tested model to scan."
          ) : (
            <>
              <Link href="/agents" target="_blank" rel="noopener">
                Connect or test an agent
              </Link>{" "}
              to scan now or later.
            </>
          )}
        </p>
      )}
    </div>
  );
  return { destination, controls };
}

export function prepare(
  text: string,
  dest?: Destination,
  detected?: ReturnType<typeof readTemplate>,
): Entry {
  if (!dest)
    return {
      message: "Saved locally. Choose a tested agent to scan this original.",
    };
  if (!dest.current())
    return {
      message: "Connection changed. Review your agent and start again.",
    };
  const t = detected ?? readTemplate(text);
  const task: ScanTask = {
    kind: "scan",
    profile: [],
    skills: [],
    experience: [],
    sections: [],
    education: "",
    summary: "",
  };
  const { blocks, partial, headlineNames, roleBoundaries } = segmentExperience(text);
  const metrics = sourceMetrics(text, roleBoundaries);
  let omitted = partial;
  const privateValues = [
    ...headlineNames,
    t.name,
    t.email,
    t.phone,
    t.location,
    t.authorization,
    ...t.links.map((r) => r.value),
    ...t.custom.map((r) => r.value),
  ].filter((value) => value && value.length <= scanFieldLimit).map((value) =>
    new RegExp(
      String.raw`(?<![\p{L}\p{N}\p{M}])` +
        value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
        String.raw`(?![\p{L}\p{N}\p{M}])`,
      "iu",
    ),
  );
  function eligible(value: string) {
    return (
      value.length <= scanFieldLimit &&
      text.includes(value) &&
      value.split("\n").every(safeLine) &&
      !privateValues.some((pattern) => pattern.test(value))
    );
  }
  if (dest.profile) {
    for (const field of Object.keys(labels) as (keyof typeof labels)[]) {
      const value = t[field];
      if (!value) continue;
      if (value.length <= scanFieldLimit && text.includes(value))
        task.profile.push({ field, value });
      else omitted = true;
    }
    for (const { value } of t.links)
      if (value && text.includes(value) && value.length <= scanFieldLimit)
        task.profile.push({ field: "links", value });
      else omitted = true;
  }
  const localBlocks = new Map<string, string>();
  const incomplete = new Set(blocks
    .filter(row => !factAt(text, row.text, metrics, row.offset))
    .map(row => row.text));
  for (const { text: block, scanText, offset } of blocks) {
    if (eligible(block) && scanRole(block) && !incomplete.has(block) &&
        (scanText === block || (scanRole(scanText) && factAt(text, scanText, metrics, offset)))) {
      task.experience.push(scanText);
      if (scanText !== block) localBlocks.set(scanText, block);
    } else omitted = true;
  }
  for (const part of ["education", "summary"] as const) {
    if (eligible(t[part])) task[part] = t[part];
    else omitted = true;
  }
  for (const part of ["skills", "sections"] as const)
    for (const pair of t[part]) {
      if (
        part === "sections" &&
        !/^(projects|awards|certifications|languages)$/i.test(pair.label)
      )
        continue;
      if (eligible(pair.label) && eligible(pair.value)) task[part].push(pair);
      else omitted = true;
    }
  const count = scanStoryCount(task.experience);
  if (count > scanStoryLimit)
    return {
      message:
        "Saved locally. This resume has " +
        count +
        " stories. Scan at most " +
        scanStoryLimit +
        " stories at once or use individual excerpts below.",
    };
  const input = scanRequest.safeParse({
    provider: dest.provider,
    engine: dest.engine,
    task,
  }).data;
  if (!input || new Blob([JSON.stringify(input)]).size > 65536)
    return {
      message:
        "Saved locally. No supported selection fits this scan. Check unassigned text, shorten the source or edit manually.",
    };
  return {
    approval: {
      input,
      localBlocks,
      current: dest.current,
      omitted,
      partial: partial || blocks.length !== task.experience.length,
    },
    message: "",
  };
}

export function ResumeScan({
  workspace,
  source,
  book,
  start,
}: {
  workspace: Workspace;
  source: string;
  book: Rubric;
  start: (entry: Entry) => void;
}) {
  const { destination, controls } = useScope(workspace);
  return (
    <section className="section resume-scan">
      <h2>Scan the saved original</h2>
      <small>
        Scanning uses the original text. Existing approved stories stay intact.
      </small>
      {controls}
      {destination && (
        <div>
          <strong>Overall review · {book.version}</strong>
          {Object.entries(book.criteria).map(([name, rule]) => (
            <p key={name}>{name} · {rule}</p>
          ))}
        </div>
      )}
      <button
        className="main"
        disabled={!destination}
        onClick={() => start(prepare(source, destination))}
      >
        Start scan
      </button>
    </section>
  );
}
