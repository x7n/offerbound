import { download } from "./download";
import { paragraphs } from "./formatted";
import { useEffect, useRef, useState } from "react";
import { deletionChannel } from "./channels";
import {
  create,
  deleteResume,
  readVersion,
  matchesVersion,
  resumeName,
  save,
  submissions,
  type Resume,
  type ResumeVersion,
  type Change,
} from "./store";
import { readWorkspace, type Plan } from "../plan";
import { targetText, versionSections, versionText } from "./VersionText";

export function DeleteResume({
  record,
  linked,
  disabled,
  remove,
}: {
  record: Resume;
  linked: boolean;
  disabled?: boolean;
  remove: () => void;
}) {
  const [confirm, setConfirm] = useState<{
    draft: Resume["draft"];
    status: "unavailable" | "linked" | "clear";
  }>();
  if (confirm?.draft !== record.draft)
    return (
      <button
        disabled={disabled}
        onClick={() => {
          const current = readWorkspace();
          setConfirm({
            draft: record.draft,
            status: !current
              ? "unavailable"
              : submissions(current.plan, record.id).size ? "linked" : "clear",
          });
        }}
      >
        Delete resume
      </button>
    );
  return (
    <div className="card" role="group" aria-label="Confirm deletion">
      <strong>Delete {resumeName(record)}?</strong>
      <p>
        {confirm.status === "unavailable"
          ? "Could not check submitted versions. Check browser storage access, cancel and try again."
          : linked || confirm.status === "linked"
          ? "A submitted version is linked to an application. Archive this resume to keep the submission accessible."
          : "Permanently remove this original, draft, all saved versions, findings, receipts and export history from this browser. Active requests will stop and other tabs will lose unsaved edits. Shared records, other resumes and downloads stay intact. Sent requests cannot be recalled."}
      </p>
      <div className="actions">
        <button onClick={() => setConfirm(undefined)}>Cancel</button>
        {!linked && confirm.status === "clear" && (
          <button disabled={disabled} onClick={remove}>
            Delete permanently
          </button>
        )}
      </div>
    </div>
  );
}

export function Library({
  records,
  busy,
  setBusy,
  open,
  onBlank,
  plan,
  removed,
}: {
  records: Resume[];
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onBlank: (() => void) | undefined;
  open: (id: string | null, message?: string) => void;
  plan: Plan;
  removed: (id: string) => void;
}) {
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError(
        "Could not update the library. Check storage, submitted versions and changes in other tabs, then reload.",
      );
    } finally {
      setBusy(false);
    }
  }
  function row(record: Resume) {
    const { id, draft, source } = record;
    const versions = draft.versions ?? [];
    const latest = versions.at(-1);
    const linked = submissions(plan, id);
    return (
      <article className="section resume-row" key={id}>
        <div>
          <span className="cap">
            {latest
              ? "Version " + versions.length
              : source.blank
                ? "Working draft"
                : "Import draft"}
          </span>
          <h2>{resumeName(record)}</h2>
          <small>{targetText(draft)}</small>
          {draft.tailoredFrom && (
            <small>
              Tailored from {draft.tailoredFrom.label} · Opening{" "}
              {draft.tailoredFrom.openingId.slice(0, 8)}
            </small>
          )}
          <small>
            {latest
              ? latest.savedAt.toLocaleString() +
                (!matchesVersion(record) ? " · Draft edited" : "")
              : draft.baseline
                ? draft.baseline.version + " · Findings saved"
                : "No saved versions"}
          </small>
          {versions.map(
            ({ versionId }, index) =>
              linked.has(versionId) && (
                <small key={versionId}>Submitted · Version {index + 1}</small>
              ),
          )}
        </div>
        <div className="actions">
          {!draft.archived && (
            <button onClick={() => open(id)}>
              {source.blank ? "Open and edit" : latest ? "Open resume" : "Continue review"}
            </button>
          )}
          <button
            onClick={() =>
              run(async () => {
                await save(
                  id,
                  {
                    ...draft,
                    archived: !draft.archived,
                    revision: draft.revision + 1,
                    metadataWrites: (draft.metadataWrites ?? 0) + 1,
                  },
                  draft.revision,
                );
                open(
                  null,
                  draft.archived ? "Resume restored." : "Resume archived.",
                );
              })
            }
          >
            {draft.archived ? "Restore resume" : "Archive"}
          </button>
          <DeleteResume
            record={record}
            linked={!!linked.size}
            remove={() =>
              run(async () => {
                await deleteResume(record);
                removed(id);
              })
            }
          />
        </div>
      </article>
    );
  }
  const archived = records.filter((r) => r.draft.archived);
  return (
    <div className="studio" inert={busy}>
      <div className="intro">
        <span className="cap">Experience · Resume studio</span>
        <h1 tabIndex={-1}>
          Saved <em>resumes</em>
        </h1>
        <p>
          Private to this browser. Draft edits stay separate from saved
          versions.
        </p>
        <div className="actions">
          <button className="main" onClick={() => open("")}>
            Import resume
          </button>
          <button disabled={!onBlank} onClick={onBlank}>
            Start blank
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      {records.filter((r) => !r.draft.archived).map(row)}
      {!!archived.length && (
        <details className="section">
          <summary>Archived resumes ({archived.length})</summary>
          {archived.map(row)}
        </details>
      )}
    </div>
  );
}

type Actions = {
  record: Resume;
  restore: Change;
  duplicate: (copy: Resume, active: boolean) => void;
  disabled: boolean;
};

export function VersionHistory({
  linked,
  ...actions
}: Actions & { linked: Set<string> }) {
  const { record } = actions;
  const versions = record.draft.versions ?? [];
  const [selected, setSelected] = useState<string>();
  if (!versions.length) return null;
  return (
    <section className="section">
      <h2>Version history</h2>
      <div className="actions">
        {versions
          .map(({ versionId, savedAt }, i) => (
            <button
              key={versionId}
              aria-expanded={selected === versionId}
              onClick={() =>
                setSelected(selected === versionId ? undefined : versionId)
              }
            >
              Version {i + 1} · {savedAt.toLocaleString()}
              {linked.has(versionId) && " · Submitted"}
            </button>
          ))
          .reverse()}
      </div>
      {selected && (
        <Preview
          key={selected}
          resumeId={record.id}
          versionId={selected}
          number={versions.findIndex((v) => v.versionId === selected) + 1}
          actions={actions}
          close={() => setSelected(undefined)}
        />
      )}
    </section>
  );
}

function useVersion(resumeId: string, versionId: string) {
  const [version, setVersion] = useState<ResumeVersion | null>();
  useEffect(() => {
    const channel = new BroadcastChannel(deletionChannel);
    let active = true;
    channel.onmessage = ({ data }) => {
      if (data !== resumeId) return;
      active = false;
      setVersion(null);
    };
    readVersion(resumeId, versionId)
      .catch(() => null)
      .then((value) => {
        if (active) setVersion(value ?? null);
      });
    return () => {
      active = false;
      channel.close();
    };
  }, [resumeId, versionId]);
  return version;
}

function storyFacts({ companies }: ResumeVersion) {
  return companies.flatMap(({ employer, roles }, company) =>
    roles.flatMap(({ title, team, stories }, role) =>
      stories.flatMap((story, index) => {
        const { context, contribution, outcome } = story;
        if (!context.trim() && !contribution.trim() && !outcome.trim()) return [];
        return [{
          position: [company, role, index],
          heading: [employer, title, team, story.title || "Story " + (index + 1)]
            .filter(Boolean)
            .join(" · "),
          context,
          contribution,
          outcome,
        }];
      }),
    ),
  );
}

function StoryDetails({ facts, open = false }: {
  facts: ReturnType<typeof storyFacts>;
  open?: boolean;
}) {
  if (!facts.length) return null;
  return (
    <details open={open}>
      <summary>Story details</summary>
      {facts.map(({ position, heading, context, contribution, outcome }) => (
        <div key={position.join("-")}>
          <strong>{heading}</strong>
          {context && <p>Context: {context}</p>}
          {contribution && <p>Contribution: {contribution}</p>}
          {outcome && <p>Outcome: {outcome}</p>}
        </div>
      ))}
    </details>
  );
}

function Comparison({
  version,
  other,
  number,
  index,
}: {
  version: ResumeVersion;
  other: string;
  number: number;
  index: number;
}) {
  const compare = useVersion(version.resumeId, other);
  if (!compare)
    return compare === null ? (
      <p role="alert">Version unavailable.</p>
    ) : (
      <p>Loading…</p>
    );
  const facts = [storyFacts(version), storyFacts(compare)];
  const sameFacts = JSON.stringify(facts[0]) === JSON.stringify(facts[1]);
  return sameFacts &&
    version.name === compare.name &&
    version.targetCompany === compare.targetCompany &&
    version.targetRole === compare.targetRole &&
    versionText(version) === versionText(compare) ? (
    <p>Same resume text and name.</p>
  ) : (
    <div className="fields">
      {[version, compare].map((v, i) => (
        <div key={v.versionId}>
          <h3>Version {i ? index + 1 : number}</h3>
          <p className="response">
            {[v.name, targetText(v), versionText(v)].filter(Boolean).join("\n")}
          </p>
          <StoryDetails facts={facts[i]} open={!sameFacts} />
        </div>
      ))}
    </div>
  );
}

function VersionActions({
  version,
  number,
  close,
  actions,
}: {
  version: ResumeVersion;
  number: number;
  close: () => void;
  actions: Actions;
}) {
  const { record, restore, duplicate, disabled } = actions;
  const versions = record.draft.versions ?? [];
  const [mode, setMode] = useState("");
  const [index, setIndex] = useState(
    number === versions.length ? 0 : versions.length - 1,
  );
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="card" inert={busy}>
      <div className="actions">
        {versions.length > 1 && (
          <button onClick={() => setMode("compare")}>Compare versions</button>
        )}
        <button onClick={() => setMode("duplicate")}>
          Duplicate for a role
        </button>
        <button onClick={() => setMode("restore")}>Restore as draft</button>
      </div>
      {mode === "compare" && (
        <>
          <label>
            Compare with
            <select
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {versions.map(
                (v, i) =>
                  i + 1 !== number && (
                    <option value={i} key={v.versionId}>
                      Version {i + 1}
                    </option>
                  ),
              )}
            </select>
          </label>
          <Comparison
            key={index}
            version={version}
            other={versions[index].versionId}
            number={number}
            index={index}
          />
        </>
      )}
      {mode === "restore" && (
        <>
          <p>
            Replace your working draft with version {number}? Unsaved draft
            changes will be lost. Saved versions and submissions stay intact.
          </p>
          <button
            disabled={disabled}
            onClick={() => {
              restore((d) => {
                d.template = structuredClone(version.template);
                d.companies = structuredClone(version.companies);
                d.name = version.name;
                d.targetCompany = version.targetCompany;
                d.targetRole = version.targetRole;
              });
              close();
            }}
          >
            Replace working draft
          </button>
        </>
      )}
      {mode === "duplicate" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            const get = (key: string) => String(data.get(key) ?? "").trim();
            if (disabled || !get("name")) return;
            setError(false);
            setBusy(true);
            try {
              const copy = await create(record.source, version, {
                from: record,
                fields: {
                  name: get("name"),
                  targetCompany: get("company") || undefined,
                  targetRole: get("role") || undefined,
                },
              });
              duplicate(copy, form.isConnected);
              setMode("");
            } catch {
              setError(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          <p>Copy version {number} and its original into a separate draft.</p>
          <label>
            New resume name
            <input
              name="name"
              required
              pattern=".*\S.*"
              defaultValue={version.name + " copy"}
            />
          </label>
          <div className="fields">
            <label>
              Target company
              <input name="company" />
            </label>
            <label>
              Target role
              <input name="role" />
            </label>
          </div>
          <button disabled={disabled}>Create draft</button>
          {error && (
            <p role="alert">Could not create draft. Check browser storage.</p>
          )}
        </form>
      )}
      {mode && <button onClick={() => setMode("")}>Cancel</button>}
    </div>
  );
}

function FormattedDownloads({ version, number }: { version: ResumeVersion; number: number }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function saveFile(format: "PDF" | "Word") {
    setBusy(format);
    setError("");
    try {
      const lines = paragraphs(version);
      const file = format === "PDF"
        ? await (await import("./pdfExport")).pdf(lines)
        : await (await import("./word")).word(lines);
      if (active.current)
        download(file, `Offerbound-resume-v${number}.${format === "PDF" ? "pdf" : "docx"}`);
    } catch {
      setError(`Could not create ${format}. Retry or choose another format.`);
    } finally {
      setBusy("");
    }
  }

  return <>
    {(["PDF", "Word"] as const).map(format => (
      <button key={format} type="button" aria-describedby="resume-download-warning"
        aria-disabled={!!busy} onClick={() => !busy && void saveFile(format)}>
        {format === "PDF" ? "Download PDF" : "Download Word (.docx)"}
      </button>
    ))}
    {busy && <span role="status">Preparing {busy}…</span>}
    {error && <span role="alert">{error}</span>}
  </>;
}

export function Preview({
  resumeId,
  versionId,
  number,
  close,
  actions,
}: {
  resumeId: string;
  versionId: string;
  number: number;
  close: () => void;
  actions?: Actions;
}) {
  const version = useVersion(resumeId, versionId);
  if (version === null)
    return <p role="alert">Could not open this version. Close and retry.</p>;
  if (!version) return <p role="status">Opening version…</p>;
  const sections = versionSections(version);
  return (
    <>
      <article aria-label={"Version " + number} className="card snapshot">
        <span className="cap">Version {number} · Read only</span>
        <h2>{version.name}</h2>
        <small>{targetText(version)}</small>
        {sections.map(([title, body], i) => (
          <div key={i}>
            <h3>{title}</h3>
            <p>{body}</p>
          </div>
        ))}
        <StoryDetails facts={storyFacts(version)} />
        {!sections.length && (
          <p>This saved version has no resume wording to export as PDF or Word. The TXT file will be empty.</p>
        )}
        <p id="resume-download-warning">
          This download may include private information and unverified wording.
          Downloading does not approve stories.
        </p>
        <div className="actions">
          <button
            aria-describedby="resume-download-warning"
            onClick={() =>
              download(
                new Blob([versionText(version)], {
                  type: "text/plain;charset=utf-8",
                }),
                version.name + " - v" + number + ".txt",
              )
            }
          >
            Download full resume (.txt)
          </button>
          {sections.length > 0 && (
            <FormattedDownloads version={version} number={number} />
          )}
          <button onClick={close}>Close preview</button>
        </div>
      </article>
      {actions && <VersionActions {...{ version, number, close, actions }} />}
    </>
  );
}
