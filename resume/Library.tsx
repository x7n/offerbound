import { deletionChannel } from "./channels";
import { useEffect, useState } from "react";
import {
  readVersion,
  matchesVersion,
  resumeName,
  type Resume,
  type ResumeVersion,
} from "./store";

export function Library({
  records,
  open,
}: {
  records: Resume[];
  open: (id: string) => void;
}) {
  return (
    <div className="studio">
      <div className="intro">
        <span className="cap">Experience · Resume studio</span>
        <h1 tabIndex={-1}>
          Saved <em>resumes</em>
        </h1>
        <p>
          Private to this browser. Draft edits stay separate from saved
          versions.
        </p>
        <button className="main" onClick={() => open("")}>
          Upload or paste resume
        </button>
      </div>
      {records.map((record) => {
        const { draft, source } = record;
        const versions = draft.versions ?? [];
        const latest = versions.at(-1);
        return (
          <article className="section resume-row" key={record.id}>
            <div>
              <span className="cap">
                {latest
                  ? "Version " + versions.length
                  : source.blank
                    ? "Working draft"
                    : "Import draft"}
              </span>
              <h2>{resumeName(record)}</h2>
              {draft.tailoredFrom && (
                <small>Tailored from {draft.tailoredFrom.label} · Opening {draft.tailoredFrom.openingId.slice(0, 8)}</small>
              )}
              <small>
                {latest
                  ? latest.savedAt.toLocaleString() +
                    (!matchesVersion(record) ? " · Draft edited" : "")
                  : draft.baseline
                    ? draft.baseline.version + " · Findings saved"
                    : "No saved versions"}
              </small>
            </div>
            <button onClick={() => open(record.id)}>
              {latest || source.blank ? "Open and edit" : "Continue review"}
            </button>
          </article>
        );
      })}
    </div>
  );
}

export function VersionHistory({ record }: { record: Resume }) {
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
          close={() => setSelected(undefined)}
        />
      )}
    </section>
  );
}

export function Preview({
  resumeId,
  versionId,
  number,
  close,
}: {
  resumeId: string;
  versionId: string;
  number: number;
  close: () => void;
}) {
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
  if (version === null)
    return <p role="alert">Could not open this version. Close and retry.</p>;
  if (!version) return <p role="status">Opening version…</p>;
  const { template: t, companies } = version;
  return (
    <article aria-label={"Version " + number} className="card snapshot">
      <span className="cap">Version {number} · Read only</span>
      <h2>{version.name}</h2>
      <p>Saved wording may include unverified suggestions.</p>
      <h3>Profile</h3>
      <p>
        {[t.name, t.email, t.phone, t.location, t.authorization]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {[...t.links, ...t.custom].map(({ label, value }, i) => (
        <p key={i}>{[label, value].filter(Boolean).join(" · ")}</p>
      ))}
      {t.summary && (
        <>
          <h3>Summary</h3>
          <p>{t.summary}</p>
        </>
      )}
      {!!t.skills.length && (
        <>
          <h3>Skills</h3>
          <div className="actions">
            {t.skills.map(({ label, value }, i) => (
              <span className="pill" key={i}>
                {[label, value].filter(Boolean).join(" · ")}
              </span>
            ))}
          </div>
        </>
      )}
      {!!companies.length && <h3>Experience</h3>}
      {companies.map(({ id, employer, roles }) => (
        <div key={id}>
          <strong>{employer}</strong>
          {roles.map((role) => (
            <div key={role.id}>
              <p>
                {[role.title, role.team, role.dates, role.location]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {role.stories.map((story) => (
                <div key={story.id}>
                  <strong>{story.title}</strong>
                  <p>{story.wording || story.contribution}</p>
                  {(story.context ||
                    story.outcome ||
                    (story.wording &&
                      story.wording !== story.contribution)) && (
                    <details>
                      <summary>Story details</summary>
                      <p>
                        {[story.context, story.contribution, story.outcome]
                          .filter(Boolean)
                          .join("\n")}
                      </p>
                    </details>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
      {t.education && (
        <>
          <h3>Education</h3>
          <p>{t.education}</p>
        </>
      )}
      {t.sections.map(({ label, value }, i) => (
        <div key={i}>
          <h3>{label}</h3>
          <p>{value}</p>
        </div>
      ))}
      <button onClick={close}>Close preview</button>
    </article>
  );
}
