import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { recoverTargetMigration } from "../resume/store";
import { exportTargets, importTargets, MigrationError, previewTargets } from "./workspace";

function count(total: number, singular: string, plural = singular + "s") {
  return total + " " + (total === 1 ? singular : plural);
}

type Review = Awaited<ReturnType<typeof previewTargets>>;

export function TargetMigration() {
  const picker = useRef<HTMLInputElement>(null);
  const [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    let active = true;
    void recoverTargetMigration().catch(() => {
      if (active) setError("Could not recover an interrupted restore.");
    }).finally(() => {
      if (active) setRecovering(false);
    });
    return () => { active = false; };
  }, []);

  async function run(action: () => Promise<void>, progress: string, failure: string) {
    if (busy) return;
    setReview(undefined);
    setBusy(true);
    setMessage(progress);
    setError("");
    try {
      await action();
    } catch (reason) {
      setMessage("");
      setError(reason instanceof MigrationError ? reason.message : failure);
    } finally {
      setBusy(false);
    }
  }

  function download() {
    void run(async () => {
      const file = await exportTargets();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = "offerbound-targets.offerbound-export";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setMessage("Download requested. Keep this unencrypted archive private.");
    }, "Preparing target archive…", "Could not export the saved targets.");
  }

  function inspect(file: File) {
    void run(async () => {
      const next = await previewTargets(file);
      setReview(next);
      setMessage("Preview ready. The workspace has not changed.");
    }, "Checking target archive…", "Could not check the destination workspace.");
  }

  function confirm() {
    if (!review) return;
    void run(async () => {
      await importTargets(review);
      setRestored(true);
      setMessage("Target import complete.");
    }, "Importing targets…", "Could not finish importing targets. Reopen Settings to recover.");
  }

  return (
    <section className="panel backup" aria-labelledby="target-migration-title" aria-busy={recovering}>
      <h2 id="target-migration-title">Mac target migration test</h2>
      <p>Move saved targets, setup and history to an empty workspace using an unencrypted archive.</p>
      <div className="actions">
        <button type="button" onClick={download} disabled={busy}>Download target archive</button>
        <button type="button" className="quiet" onClick={() => picker.current?.click()} disabled={busy}>
          Preview target archive
        </button>
        <input hidden ref={picker} type="file" accept=".offerbound-export,application/zip"
          aria-label="Target archive file" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) inspect(file);
          }} />
      </div>
      {review && (
        <div>
          <p>{count(review.data.records.companies.length, "company", "companies")}, {count(review.data.records.roles.length, "role")}, {count(review.data.records.goals.length, "goal")}</p>
          {review.data.setup && <p>Saved setup included. Source companion {review.data.setup.currentCompanion}. Archived history {review.data.setup.companion.status}.</p>}
          <ul>{review.data.records.companies.map(company => <li key={company.id}>{company.name}</li>)}</ul>
          <button type="button" onClick={confirm}>Import targets</button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {restored && <Link href="/targets">Open imported targets</Link>}
    </section>
  );
}
