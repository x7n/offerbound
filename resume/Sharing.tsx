import { sharingFilter } from "./sharingFilter";
import { DefaultModel } from "../DefaultModel";
import type { Rubric } from "./rubric";
import { useState } from "react";
import { profileLabel, providers, type Provider } from "../agents";
import { defaultModel, modelConsentKey, type Workspace } from "../plan";
import { readTemplate, supportingKind } from "./template";
import { sourceFacts } from "./protocol";
import { bullet, safeLine, safeRoleLine } from "./roles";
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
  extractOnly?: boolean;
  input: ScanRequest;
  localBlocks: Map<string, string>;
  current: () => boolean;
  omitted: boolean;
  partial: boolean;
};
export type Entry = { approval?: Approval; message: string; warning?: boolean };

export function useScope(workspace: Workspace, intake = false, extractOnly = intake) {
  const { plan } = workspace;
  const model = defaultModel(plan);
  const key = modelConsentKey(plan, model);
  const [selection, setSelection] = useState(key);
  const [profile, setProfile] = useState(false);
  // A changed destination must not inherit the previous sharing scope.
  if (selection && selection !== key) {
    setSelection(undefined);
    setProfile(false);
  }
  const selected = selection && selection === key ? model : undefined;
  const destination: Destination | undefined = selected && {
    provider: selected.provider,
    engine: selected.engine,
    profile,
    current: workspace.isCurrent,
  };
  const controls = (
    <div className="scope">
      <DefaultModel model={model} compact />
      {model && (
        <label className="choice">
          <input type="checkbox" checked={!selected} onChange={(event) => {
            setSelection(event.target.checked ? undefined : key);
            setProfile(false);
          }} />
          Keep everything local
        </label>
      )}
      {selected ? (
        <>
          {!extractOnly && <label className="choice">
            <input
              type="checkbox"
              checked={profile}
              onChange={(e) => setProfile(e.target.checked)}
            />
            Include Profile for extraction only
            {profile && " (name, email, phone, location, work authorization and links)"}
          </label>}
          <p>
            {intake ? "Choosing a file, dropping it or scanning text sends" : "Scanning sends"} recognized
            skills, experience, education, summary, projects, awards, certifications
            and languages{profile ? " plus Profile" : ""} to {providers[selected.provider].name} to scan.
            {!profile && " Profile stays local."}
          </p>
          <small>
            Text may contain personal details. {extractOnly ? "One extraction request." :
              "Only validated experience goes to review. Up to two calls."} The file stays here.
          </small>
        </>
      ) : model && <p>Nothing is sent. Clear “Keep everything local” to scan.</p>}
    </div>
  );
  const disclosure = selected
    ? `Choosing a file, dropping it or scanning text sends recognized resume text to ${profileLabel(selected.provider, selected.profileName)} (${selected.engine}). Summary is included when present. ${profile ? "Profile included for extraction only." : "Profile stays local."}`
    : "Your resume stays on this device. Nothing is sent.";
  return { destination, controls, disclosure };
}

function scanIdentifier(value: string, skill = false) {
  const line = value.split("\n").map(row => row.replace(bullet, "")).join("\n")
    .replace(/[*`~]/g, "")
    .replace(/account[\s_\p{Pd}]+id/giu, "accountid")
    .replace(/_/g, "")
    .replace(/\buser[\s\p{Pd}]+(name|id)\b/giu, "user$1");
  if (/\b(?:handle|username|userid|account(?:id)?)\s*[:：=＝]/i.test(line)) return true;
  const fields = line.split(/[\p{Ps}\p{Pe}|·•▪◦●◆‣►▸○■✓✔,，;:：/\t\n]| {2,}|\s[+&\p{Pd}]\s/u);
  return fields.some(field => {
    const match = field.trim().match(/^(?:account|(?:handle|username|userid|accountid)(?:\s+(.+))?)$/i);
    return !!match && (skill || !match[1] || !/\s/.test(match[1]));
  });
}

export function prepare(
  text: string,
  dest?: Destination,
  detected?: ReturnType<typeof readTemplate>,
  extractOnly = false,
): Entry {
  if (!dest)
    return {
      message: "Saved locally. Choose a tested agent to scan this original.",
    };
  if (!dest.current())
    return {
      warning: true,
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
  const { blocks, partial, headlineNames, factAt } = sourceFacts(text);
  let omitted = partial;
  const filter = sharingFilter(t, headlineNames);
  const safeValue = (value: string, check = safeLine) =>
    filter(value, check) && !scanIdentifier(value);
  const eligible = (value: string) => safeValue(value) && text.includes(value);
  if (dest.profile && !extractOnly) {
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
    .filter(row => !factAt(row.text, row.offset))
    .map(row => row.text));
  for (const { text: block, scanText, offset } of blocks) {
    if (safeValue(block, safeRoleLine) && scanRole(block) && !incomplete.has(block) &&
        (scanText === block || (scanRole(scanText) && factAt(scanText, offset)))) {
      task.experience.push(scanText);
      if (scanText !== block) localBlocks.set(scanText, block);
    } else omitted = true;
  }
  for (const part of ["education", "summary"] as const) {
    if (eligible(t[part])) task[part] = t[part];
    else if (part === "summary" && safeValue(t.summary)) {
      for (const value of t.summary.split("\n").filter(line => line.trim())) {
        if (eligible(value)) task.sections.push({ label: "Summary", value });
        else omitted = true;
      }
    } else omitted = true;
  }
  let identifierContinuation = false;
  for (const part of ["skills", "sections"] as const)
    for (let i = 0; i < t[part].length; i++) {
      const pair = t[part][i];
      if (
        part === "sections" &&
        !/^(projects|awards|certifications|languages)$/.test(supportingKind(pair.label))
      )
        continue;
      if (part === "skills") {
        const next = t.skills[i + 1];
        const prefix = pair.value.replace(/[*_`~]/g, "");
        const suffix = next && (next.label || next.value).replace(/[*_`~]/g, "");
        if (suffix && ((/\buser\s*$/i.test(prefix) && /^\s*(?:id|name)\b/i.test(suffix)) ||
            (/\baccount\s*$/i.test(prefix) && /^\s*id\b/i.test(suffix)))) {
          i++;
          identifierContinuation = true;
        } else if (pair.label || !identifierContinuation)
          identifierContinuation = scanIdentifier(pair.label + ":", true) || scanIdentifier(pair.value, true);
        if (identifierContinuation) {
          omitted = true;
          continue;
        }
      }
      if (eligible(pair.label) && safeLine(pair.label + ":") && eligible(pair.value)) task[part].push(pair);
      else omitted = true;
    }
  const count = scanStoryCount(task.experience);
  if (count > scanStoryLimit)
    return {
      warning: true,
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
      warning: true,
      message:
        "Saved locally. No supported selection fits this scan. Check unassigned text, shorten the source or edit manually.",
    };
  return {
    approval: {
      extractOnly,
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
  book?: Rubric;
  start: (entry: Entry) => void;
}) {
  const { destination, controls } = useScope(workspace, false, !book);
  return (
    <section className="section resume-scan">
      <h2>Scan the saved original</h2>
      <small>
        Scanning uses the original text. Existing approved stories stay intact.
      </small>
      {controls}
      {destination && book && (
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
        onClick={() => start(prepare(source, destination, undefined, !book))}
      >
        Start scan
      </button>
    </section>
  );
}
