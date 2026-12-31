import { useRef, useState } from "react";
import type { Workspace } from "../plan";
import { BackupError, inspect, limit, snapshot } from "./format";
import { currentDefaults } from "../LocalDate";
import { preview, restore } from "./restore";

const sizeError = "Offerbound supports up to 16 MiB. Choose a smaller backup.";
async function readFile(file: File) {
  if (file.size > limit) throw new BackupError(sizeError);
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    return inspect(JSON.parse(text));
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError("Cannot read this file. Choose a valid UTF-8 JSON backup.");
  }
}

export function Backup(workspace: Workspace) {
  const { plan, isCurrent } = workspace;
  const upload = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [review, setReview] = useState<ReturnType<typeof preview>>();
  const [exportDefaults, setExportDefaults] = useState(false);
  const [importDefaults, setImportDefaults] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  async function apply() {
    if (!review || !confirmed || busy) return;
    setBusy(true);
    setMessage("Restoring…");
    try {
      await restore(review, importDefaults);
      setMessage("Restore complete. Existing records and agent connections were kept.");
    } catch (error) {
      setMessage(error instanceof BackupError ? error.message :
        "Restore failed. Open Resume to check storage and recover any interrupted restore.");
    } finally {
      setReview(undefined);
      setBusy(false);
    }
  }

  async function run(file?: File) {
    setReview(undefined);
    setConfirmed(false);
    setImportDefaults(false);
    setBusy(true);
    setMessage(file ? "Checking backup…" : "Preparing download…");
    try {
      const incoming = file && await readFile(file);
      const current = await snapshot(plan);
      if (!isCurrent()) throw new BackupError("Workspace changed. Try again.");
      if (incoming) {
        setReview(preview(workspace, incoming, current));
        setMessage("Schema version " + incoming.source + " · Read-only preview. Nothing changed.");
      } else {
        const data = exportDefaults ? { ...current.data, defaults: currentDefaults() } : current.data;
        const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
        if (blob.size > limit) throw new BackupError("This snapshot exceeds the 16 MiB limit. No file was created.");
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = "offerbound-backup-v" + data.schemaVersion + ".json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        setMessage("Download requested. Keep this unencrypted file private.");
      }
    } catch (error) {
      setMessage(error instanceof BackupError ? error.message :
        "Cannot verify local records. Check browser storage and open Resume to review saved resumes, then retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel backup" aria-labelledby="backup-title">
      <h2 id="backup-title">Backup and restore</h2>
      <p>
        Preview before restoring. Keep this partial, unencrypted backup private.
      </p>
      <div className="actions">
        <button disabled={busy} onClick={() => run()}>Download backup</button>
        <button ref={upload} className="quiet" disabled={busy}
          onClick={() => picker.current?.click()}>
          Upload backup
        </button>
        <input hidden style={{ display: "none" }} ref={picker} type="file" accept=".json,application/json"
          aria-label="Backup file" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void run(file);
          }} />
      </div>
      <label className="check">
        <input type="checkbox" checked={exportDefaults} disabled={busy}
          onChange={e => setExportDefaults(e.target.checked)} />
        Include General defaults in the download (including any legacy time zone)
      </label>
      <details>
        <summary>What’s in a backup?</summary>
        <p>
          Includes resume drafts and saved versions, targets, watch preferences,
          private questions, practice answers, opening details, applications and interviews.
          Resumes can include work authorization and full rewrite answers.
          Includes shared Profile and Work Experience, company runbooks, assessment history,
          System Design fields, vector diagrams and feedback reports.
        </p>
        <p>
          Excludes original files, source documents, copy history, resume scans and reviews,
          Markdown runbooks, resume evaluation runbooks, diagram files and links, logos,
          opening descriptions and source links,
          watch results and dismissals, the agent usage log, public questions, connections, credentials and agent authorization.
          Authorize agents separately on a new device. Check your notes and resume text for
          sensitive information before downloading.
        </p>
        <small>Downloads version 2 · Reads versions 1 and 2 · Up to 16 MiB and 10,000 array entries across all lists, including nested lists</small>
      </details>
      <div role="status">
        {message && <p>{message}</p>}
        {review && <>
          <h3>Restore preview</h3>
          {review.incoming.data.drafts.length > 0 && <p>Resume evidence is limited to cited role and proposal blocks.
            Original documents are excluded. Unsupported citations cannot be approved.</p>}
          {review.rows.length ? <ul className="backup-summary">
            {review.rows.map(row => <li key={row.kind}>
              <strong>{row.kind} ({row.count})</strong>{" "}
              <span>{[
                row.added && row.added + " to add",
                row.identical && row.identical + " identical",
                row.conflicts && row.conflicts + (row.conflicts === 1 ? " conflict" : " conflicts"),
              ].filter(Boolean).join(" · ")}</span>
            </li>)}
          </ul> : <p>No records in this backup.</p>}
          <small>Compared by ID at inspection time. Only included fields are compared.
            A conflict means the same ID has different content.</small>
        </>}
      </div>
      {review && ("blocked" in review ? <p role="alert">{review.blocked}</p> :
        <fieldset className="restore-options" disabled={busy}>
          <legend>Restore options</legend>
          {review.incoming.data.defaults && (
            <label className="check">
              <input type="checkbox" checked={importDefaults}
                onChange={e => { setImportDefaults(e.target.checked); setConfirmed(false); }} />
              Replace General defaults with {review.incoming.data.defaults.appearance} appearance and
              {" "}{review.incoming.data.defaults.cadence} watches
              {review.incoming.data.defaults.timeZone &&
                " (also retains legacy time zone " + review.incoming.data.defaults.timeZone + ")"}
            </label>
          )}
          {review.rows.some(row => row.added) || importDefaults ? <>
            <p>Existing records stay intact. Restored watches need to be started separately.</p>
            <label className="check">
              <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
              I confirm the changes shown above
            </label>
            <button disabled={!confirmed} onClick={apply}>Restore backup</button>
          </> : <p>No changes selected.</p>}
        </fieldset>
      )}
      {review && <button className="quiet" disabled={busy} onClick={() => {
        setReview(undefined);
        setMessage("");
        upload.current?.focus();
      }}>Cancel preview</button>}
    </section>
  );
}
