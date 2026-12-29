import { useEffect, useState, useSyncExternalStore } from "react";
import { sharedRecords, type Change, type Draft } from "./store";
import { sharedWrites } from "./sharedWrites";
import { Profile } from "./Details";
import { Work } from "./Editor";

type Tab = "Saved resumes" | "Work Experience" | "Profile";

export function ExperienceTabs({ children, busy, restoreId }: {
  children: React.ReactNode;
  busy: boolean;
  restoreId?: string;
}) {
  const [tab, setTab] = useState<Tab>("Saved resumes");
  return (
    <>
      <div
        className="actions experience-views"
        role="group"
        aria-label="Experience views"
      >
        {(["Saved resumes", "Work Experience", "Profile"] as const).map(
          (name) => (
            <button
              key={name}
              disabled={busy}
              aria-pressed={tab === name}
              className={tab === name ? "main" : "quiet"}
              onClick={() => setTab(name)}
            >
              {name}
            </button>
          ),
        )}
      </div>
      <div hidden={tab !== "Saved resumes"}>{children}</div>
      {tab !== "Saved resumes" && <Shared restoreId={restoreId} profile={tab === "Profile"} />}
    </>
  );
}

// Keep pending edits across client navigation. Only the last successful write
// advances the expected revision, even when more edits arrive during a write.

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function warn(event: BeforeUnloadEvent) {
  event.preventDefault();
}
function notify() {
  if (sharedWrites.pending) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
  for (const listener of listeners) listener();
}
async function flush() {
  while (sharedWrites.pending) {
    const saving = sharedWrites.pending;
    try {
      await sharedRecords(saving.draft, saving.expected);
      sharedWrites.pending =
        sharedWrites.pending === saving
          ? undefined
          : { ...sharedWrites.pending, expected: saving.draft.revision };
    } catch {
      sharedWrites.pending = {
        ...(sharedWrites.pending ?? saving),
        failed: true,
      };
      notify();
      return;
    }
    notify();
  }
}

function Shared({ profile, restoreId }: { profile: boolean; restoreId?: string }) {
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState(false);
  const saving = useSyncExternalStore(
    subscribe,
    () => sharedWrites.pending,
    () => undefined,
  );
  const hasRecords = !!draft?.revision;
  useEffect(() => {
    if (hasRecords) return;
    let active = true;
    (sharedWrites.pending
      ? Promise.resolve(sharedWrites.pending.draft)
      : sharedRecords()
    )
      .then((value) => {
        if (!active) return;
        setError(false);
        setDraft((current) => current?.revision ? current : value);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [hasRecords, restoreId]);
  const change: Change = (edit) => {
    const previous = sharedWrites.pending?.draft ?? draft!;
    const next = structuredClone(previous);
    edit(next);
    next.revision++;
    setDraft(next);
    const idle = !sharedWrites.pending;
    sharedWrites.pending = {
      draft: next,
      expected: sharedWrites.pending?.expected ?? previous.revision,
      failed: sharedWrites.pending?.failed ?? false,
    };
    notify();
    if (idle) void flush();
  };
  return (
    <div className="studio">
      <div className="intro">
        <h1>{profile ? "Profile" : "Work Experience"}</h1>
        <p>
          Shared in this browser. Changes here leave your resumes and
          submissions untouched.
        </p>
        {error ? (
          <p role="alert">
            Cannot load shared records. Check storage and reload.
          </p>
        ) : saving?.failed ? (
          <div role="alert">
            Save failed. Copy your edits before reloading to check other tabs.
            <button
              onClick={() => {
                sharedWrites.pending = { ...saving, failed: false };
                notify();
                void flush();
              }}
            >
              Retry save
            </button>
          </div>
        ) : (
          <small role="status">
            {saving
              ? "Saving…"
              : draft
                ? "Saved in this browser"
                : "Opening shared records…"}
          </small>
        )}
      </div>
      {draft &&
        (profile ? (
          <Profile data={draft.template} change={change} shared />
        ) : (
          <Work
            draft={draft}
            source={{ name: "Shared", text: "", blank: true }}
            change={change}
            shared
          />
        ))}
    </div>
  );
}
