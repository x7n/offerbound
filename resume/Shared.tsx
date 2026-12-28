import { useEffect, useState, useSyncExternalStore } from "react";
import { sharedRecords, type Change, type Draft } from "./store";
import { Profile } from "./Details";
import { Work } from "./Editor";

type Tab = "Saved resumes" | "Work Experience" | "Profile";

export function ExperienceTabs({ children }: { children: React.ReactNode }) {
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
      {tab !== "Saved resumes" && <Shared profile={tab === "Profile"} />}
    </>
  );
}

// Keep pending edits across client navigation. Only the last successful write
// advances the expected revision, even when more edits arrive during a write.
let pending: { draft: Draft; expected: number; failed: boolean } | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function notify() {
  for (const listener of listeners) listener();
}
async function flush() {
  while (pending) {
    const saving = pending;
    try {
      await sharedRecords(saving.draft, saving.expected);
      pending =
        pending === saving
          ? undefined
          : { ...pending, expected: saving.draft.revision };
    } catch {
      pending = { ...(pending ?? saving), failed: true };
      notify();
      return;
    }
    notify();
  }
}

function Shared({ profile }: { profile: boolean }) {
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState(false);
  const saving = useSyncExternalStore(
    subscribe,
    () => pending,
    () => undefined,
  );
  useEffect(() => {
    let active = true;
    (pending ? Promise.resolve(pending.draft) : sharedRecords())
      .then((value) => {
        if (active) setDraft(value);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    if (saving) window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);
  const change: Change = (edit) => {
    const previous = pending?.draft ?? draft!;
    const next = structuredClone(previous);
    edit(next);
    next.revision++;
    setDraft(next);
    const idle = !pending;
    pending = {
      draft: next,
      expected: pending?.expected ?? previous.revision,
      failed: pending?.failed ?? false,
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
                pending = { ...saving, failed: false };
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
