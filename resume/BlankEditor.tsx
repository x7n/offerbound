import { historyIndex } from "./history";
import { useRouter } from "next/router";
import { useLayoutEffect, useRef, useState } from "react";
import { Unfinished } from "./Unfinished";
import { Editor } from "./Editor";
import { DraftSharing } from "./Reuse";
import { targetText } from "./VersionText";
import {
  createBlank,
  hasResumeContent,
  insertResume,
  resumeName,
  saveVersion,
  type Change,
  type Resume,
} from "./store";

export function ResumeFields({
  record,
  change,
}: {
  record: Resume;
  change: Change;
}) {
  const { draft, source } = record;
  return (
    <>
      <label>
        Resume name
        <input
          value={draft.name ?? resumeName(record)}
          placeholder={source.name}
          onChange={(e) =>
            change((d) => {
              d.name = e.target.value;
            })
          }
        />
      </label>
      <details>
        <summary>
          {targetText(draft) || "Target company and role (optional)"}
        </summary>
        <div className="fields">
          {(["targetCompany", "targetRole"] as const).map((key) => (
            <label key={key}>
              {key === "targetCompany"
                ? "Target company"
                : "Role for this resume"}
              <input
                value={draft[key] ?? ""}
                onChange={(e) =>
                  change((d) => {
                    d[key] = e.target.value || undefined;
                  })
                }
              />
            </label>
          ))}
        </div>
      </details>
    </>
  );
}

export function BlankEditor({
  navigationPending,
  onTraverse,
  close,
  exit,
}: {
  navigationPending: boolean;
  onTraverse: () => void;
  close: (saved: Resume) => void;
  exit: (saved?: boolean, destination?: string | number) => void;
}) {
  const router = useRouter();
  const [record, setRecord] = useState(createBlank);
  const [copies, setCopies] = useState(0);
  const [unfinished, setUnfinished] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const destination = useRef<(saved?: boolean) => void>(() => {});
  const dirty = record.draft.revision > 0 || unfinished > 0;
  const blocked = saving || copies > 0 || unfinished > 0;

  const change: Change = (edit) => {
    setRecord((previous) => {
      const draft = structuredClone(previous.draft);
      edit(draft);
      draft.revision++;
      return { ...previous, draft };
    });
  };

  function leave(next: (saved?: boolean) => void) {
    if (navigationPending || saving || copies) return;
    if (!dirty) return next();
    destination.current = next;
    dialog.current?.showModal();
  }

  useLayoutEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function follow(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest("a");
      if (
        !link ||
        (link.target && link.target !== "_self") ||
        link.hasAttribute("download") ||
        link.origin !== location.origin ||
        link.getAttribute("href")?.startsWith("#")
      )
        return;
      event.preventDefault();
      leave((saved) => {
        exit(saved, link.href);
      });
    }
    if (dirty || saving || copies)
      window.addEventListener("beforeunload", warn);
    document.addEventListener("click", follow, true);
    // The Pages Router can skip beforePopState on a first traversal to
    // the same URL. Pause routing and handle the browser event directly.
    const index = historyIndex();
    const state = history.state;
    const url = location.href;
    function traverse() {
      const target = historyIndex();
      if (
        target !== undefined
          ? target === index
          : history.state?.key === state?.key
      )
        return;
      const delta =
        target !== undefined && index !== undefined ? target - index : 0;
      if (delta) history.go(-delta);
      else history.pushState(state, "", url);
      leave((saved) => {
        router.beforePopState(() => true);
        window.removeEventListener("popstate", traverse);
        exit(saved, delta || -1);
      });
    }
    if (dirty || saving || copies) {
      router.beforePopState(() => false);
      window.addEventListener("popstate", traverse);
    } else {
      router.beforePopState(() => {
        onTraverse();
        return true;
      });
    }
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", follow, true);
      window.removeEventListener("popstate", traverse);
      router.beforePopState(() => true);
    };
  });

  async function save(version: boolean, navigate = false) {
    if (blocked) return;
    setSaving(true);
    setError("");
    try {
      const saved = version
        ? await saveVersion(record, "new")
        : await insertResume(record);
      if (navigate) {
        dialog.current?.close();
        destination.current(true);
      } else close(saved);
    } catch {
      setSaving(false);
      setError(
        "Could not save. Check browser storage and try again. Your edits are still here.",
      );
    }
  }

  const hint = unfinished
    ? "Save or cancel the unfinished story or skill before saving this resume."
    : "";
  return (
    <div className="studio">
      <div className="blank-editor" inert={saving || navigationPending}>
        <div className="intro">
          <span className="cap">Blank draft</span>
          <h1 tabIndex={-1}>
            New <em>resume</em>
          </h1>
          <p>
            Save a draft to keep editing with autosave, or save a version for
            applications.
          </p>
          <div className="actions">
            <button disabled={!!copies} onClick={() => leave(exit)}>
              Back
            </button>
            <button disabled={blocked} onClick={() => save(false)}>
              Save draft
            </button>
            <button
              className="main"
              disabled={blocked || !hasResumeContent(record.draft)}
              onClick={() => save(true)}
            >
              Save version
            </button>
          </div>
          <p role="status">{saving ? "Saving…" : hint || "Not saved yet"}</p>
          {error && <p role="alert">{error}</p>}
          <ResumeFields record={record} change={change} />
        </div>
        <DraftSharing value={{ independent: true, setPendingCopies: setCopies, record: null, canShare: !saving && !navigationPending }}>
          <Unfinished value={setUnfinished}>
            <Editor record={record} change={change} />
          </Unfinished>
        </DraftSharing>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="leave-title"
        onCancel={(event) => {
          if (saving) event.preventDefault();
        }}
      >
        <h2 id="leave-title">Save this draft before leaving?</h2>
        <p>{hint || "Leaving without saving will discard your edits."}</p>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button disabled={saving} onClick={() => dialog.current?.close()}>
            Keep editing
          </button>
          <button
            className="main"
            disabled={blocked}
            onClick={() => save(false, true)}
          >
            Save draft
          </button>
          <button disabled={saving} onClick={() => destination.current()}>
            Leave without saving
          </button>
        </div>
      </dialog>
    </div>
  );
}
