import { useRef, useState } from "react";
import type { Workspace } from "../plan";
import { BackupError, compare, inspect, limit, snapshot } from "./format";

const sizeError = "Version 1 supports up to 16 MiB. Choose a smaller backup.";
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

export function Backup({ plan, isCurrent }: Pick<Workspace, "plan" | "isCurrent">) {
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<ReturnType<typeof compare>>();

  async function run(file?: File) {
    setPreview(undefined);
    setBusy(true);
    setMessage(file ? "Checking backup…" : "Preparing download…");
    try {
      const incoming = file && await readFile(file);
      const current = await snapshot(plan);
      if (!isCurrent()) throw new BackupError("Workspace changed. Try again.");
      if (incoming) {
        setPreview(compare(incoming, current.records));
        setMessage("Schema version 1 · Read-only preview. Nothing changed.");
      } else {
        const blob = new Blob([JSON.stringify(current.data)], { type: "application/json" });
        if (blob.size > limit) throw new BackupError("This snapshot exceeds the 16 MiB limit. No file was created.");
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = "offerbound-backup-v1.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        setMessage("Download requested. Keep this unencrypted file private.");
      }
    } catch (error) {
      setMessage(error instanceof BackupError ? error.message :
        "Cannot verify local records. Check browser storage and open Experience to review saved resumes, then retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="backup-title">
      <h2 id="backup-title">Backup &amp; Restore</h2>
      <p>
        Download a partial snapshot from this browser or inspect a file locally.
        Restore is unavailable. The JSON file is unencrypted and may contain personal information.
      </p>
      <p>
        Includes resume drafts and saved versions, targets, watch preferences,
        private questions, practice answers, opening details, applications and interviews.
        For System Design, it includes only saved answer text and private question focus
        areas with their checks, priorities and level-specific guidance.
        It omits diagrams, structured design fields, and feedback reports.
      </p>
      <details>
        <summary>What stays out of the backup?</summary>
        <p>
          Shared Profile and Work Experience records stored separately from resumes are excluded.
          The backup also omits original files and source documents, copy history, reviews and assessments,
          runbook signals, reuse links, logos, opening descriptions and source links,
          watch results and dismissals, public questions, connections, credentials and device settings.
          Check your own notes and resume text for sensitive information before downloading.
        </p>
      </details>
      <p><small>Schema version 1 · Up to 16 MiB and 10,000 array entries across all lists, including nested lists</small></p>
      <div className="actions">
        <button disabled={busy} onClick={() => run()}>Download backup</button>
        <button className="quiet" disabled={busy}
          onClick={() => picker.current?.click()}>
          Inspect backup
        </button>
        <input hidden style={{ display: "none" }} ref={picker} type="file" accept=".json,application/json"
          aria-label="Backup file" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void run(file);
          }} />
      </div>
      <div role="status">
        {message && <p>{message}</p>}
        {preview && <>
          {preview.length ? <ul>
            {preview.map(row => <li key={row.kind}>
              <strong>{row.kind} ({row.count})</strong>{" "}
              {[
                row.added && row.added + " to add",
                row.identical && row.identical + " identical",
                row.conflicts && row.conflicts + (row.conflicts === 1 ? " conflict" : " conflicts"),
              ].filter(Boolean).join(" · ")}
            </li>)}
          </ul> : <p>No records in this backup.</p>}
          <small>Compared by ID at inspection time. Only included fields are compared.
            A conflict means the same ID has different content.</small>
        </>}
      </div>
    </section>
  );
}
