import { useLayoutEffect, useRef, useState } from "react";
import type { Workspace } from "../plan";
import {
  defaults,
  evaluationFile,
  rewriteFile,
  versions,
  type Filename,
} from "./documents";

const files: { filename: Filename; name: string; usage: string }[] = [
  {
    filename: evaluationFile,
    name: "Resume evaluation",
    usage: "Used in Evaluate resume. Saved findings keep their original rules.",
  },
  {
    filename: rewriteFile,
    name: "Story rewrite",
    usage:
      "Guides role interviews, follow-up questions and proposed edits, including single-story rewrites.",
  },
];

type Props = Pick<Workspace, "plan" | "save">;
export function Runbooks({ plan, save }: Props) {
  const [open, setOpen] = useState<(typeof files)[number]>();
  const [notice, setNotice] = useState("");
  return (
    <section className="panel" aria-labelledby="runbooks-title">
      <h2 id="runbooks-title">Runbooks</h2>
      <p>Markdown guidance for resume requests. Keep personal details out.</p>
      {files.map((file) => (
        <button
          key={file.filename}
          className="runbook-row"
          aria-haspopup="dialog"
          onClick={() => {
            setNotice("");
            setOpen(file);
          }}
        >
          <span>
            <strong>{file.name}</strong>
            <code>{file.filename}</code>
            <small>{file.usage}</small>
          </span>
          <span aria-hidden="true">View ›</span>
        </button>
      ))}
      <p role="status">{notice}</p>
      {open && (
        <Editor
          file={open}
          plan={plan}
          save={save}
          close={(message) => {
            setOpen(undefined);
            setNotice(message);
          }}
        />
      )}
    </section>
  );
}

function Editor({
  file,
  plan,
  save,
  close,
}: Props & {
  file: (typeof files)[number];
  close: (message: string) => void;
}) {
  const { filename } = file;
  const dialog = useRef<HTMLDialogElement>(null);
  const [history] = useState(() => versions(plan.documents, filename));
  const [value, setValue] = useState(history.at(-1)!);
  const [notice, setNotice] = useState("");
  const conflict =
    JSON.stringify(history) !==
    JSON.stringify(versions(plan.documents, filename));
  const valid =
    !conflict &&
    !!value.trim() &&
    value !== history.at(-1) &&
    value.length <= 12000;
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector("textarea")!.focus();
  }, []);
  function load(text: string, label: string) {
    setValue(text);
    setNotice(label + " loaded. Save to apply.");
  }
  return (
    <dialog
      ref={dialog}
      className="runbook-dialog"
      aria-labelledby="book-title"
      onClose={(event) => close(event.currentTarget.returnValue)}
    >
      <div className="book-line">
        <h2 id="book-title">{file.name}</h2>
        <button className="quiet" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
      <small>
        {filename} · v{history.length}
      </small>
      <p>{file.usage}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          if (
            !save({
              ...plan,
              documents: { ...plan.documents, [filename]: [...history, value] },
            })
          ) {
            setNotice("Could not save. Check storage and try again.");
            return;
          }
          dialog.current?.close(
            filename + " saved as v" + (history.length + 1) + ".",
          );
        }}
      >
        <label>
          Markdown
          <textarea
            required
            spellCheck={false}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setNotice("");
            }}
          />
        </label>
        {value.length > 12000 && (
          <p role="alert">Use at most 12,000 characters.</p>
        )}
        {conflict && (
          <p role="alert">
            This file changed elsewhere. Copy your edits before reopening.
          </p>
        )}
        <div className="actions">
          <button className="main" disabled={!valid}>
            Save changes
          </button>
          <button
            type="button"
            className="quiet"
            onClick={() => load(defaults[filename], "Default Markdown")}
          >
            Load defaults
          </button>
        </div>
      </form>
      <details>
        <summary>Version history</summary>
        {history
          .map((text, i) => (
            <div className="book-line" key={i}>
              Version {i + 1}
              {i === history.length - 1 ? (
                " · Active"
              ) : (
                <button
                  className="quiet"
                  onClick={() => load(text, "Version " + (i + 1))}
                >
                  Load Markdown
                </button>
              )}
            </div>
          ))
          .reverse()}
      </details>
      <p role="status">{notice}</p>
    </dialog>
  );
}
