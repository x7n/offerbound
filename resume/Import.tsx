import { useState, useEffect, useRef } from "react";
import { prepare, useScope, type Entry } from "./Sharing";
import type { Workspace } from "../plan";
import { create, type Recognition, type Resume } from "./store";

export default function Import({
  workspace,
  status,
  setStatus,
  onCreate,
  onBlank,
  onCancel,
}: {
  workspace: Workspace;
  status: string;
  setStatus: (status: string) => void;
  onBlank: (() => void) | undefined;
  onCreate: (r: Resume, entry?: Entry) => void;
  onCancel?: () => void;
}) {
  const { destination, controls } = useScope(workspace, true);
  const [pasting, setPasting] = useState(false);
  const [paste, setPaste] = useState("");
  const [file, setFile] = useState<File>();
  const showPaste = pasting || !!paste || !!file || !destination;
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const active = useRef<Worker | null>(null);
  useEffect(() => () => active.current?.terminate(), []);
  function cancel() {
    active.current?.terminate();
    active.current = null;
    setStatus("");
  }
  async function start(
    text: string,
    input?: File,
    detected?: Recognition,
    choice?: typeof destination,
  ) {
    if (!text.trim() || text.length > 100000 || text.includes("\0")) {
      setError("Choose readable text up to 100,000 characters.");
      return;
    }
    setStatus("Saving original");
    setError("");
    try {
      const entry = prepare(text, choice, detected?.template);
      const record = await create(
        { name: input?.name ?? "Pasted resume", file: input, text },
        detected,
      );
      onCreate(record, entry);
    } catch {
      setPaste(text);
      setFile(input);
      setStatus("");
      setError(
        "Could not save. Check site storage and retry. Your input is still here.",
      );
    }
  }
  function extract(files: FileList | null, choice: typeof destination) {
    if (!files?.length || status) return;
    if (files.length !== 1) {
      setError("Choose one resume at a time.");
      return;
    }
    if (file || paste.trim()) {
      setError("Clear the current input before dropping another file.");
      return;
    }
    const input = files[0];
    setError("");
    if (
      !/\.(pdf|docx|txt|md|markdown)$/i.test(input.name) ||
      input.size > 5 * 1024 * 1024
    ) {
      setError(
        "Choose a PDF, DOCX, Markdown or TXT up to 5 MB, or paste text instead. Legacy .doc files are unsupported.",
      );
      return;
    }
    setStatus("Reading on this device");
    function fail() {
      cancel();
      setFile(input);
      setError(
        "No readable text found. Scans, protected files and some layouts are unsupported. Paste the text instead.",
      );
    }
    try {
      const worker = new Worker(
        new URL("./extract.worker.ts", import.meta.url),
      );
      active.current = worker;
      worker.onerror = () => {
        if (active.current === worker) fail();
      };
      let text = "",
        template: Recognition["template"] | undefined;
      worker.onmessage = ({ data }) => {
        if (active.current !== worker) return;
        if (data === null) return fail();
        if (typeof data !== "object") return;
        if ("text" in data) {
          text = data.text;
          setStatus("Finding contact details");
          worker.postMessage("profile");
        } else if ("template" in data) {
          template = data.template;
          setStatus("Matching roles and stories");
          worker.postMessage("experience");
        } else if ("companies" in data && template) {
          cancel();
          void start(
            text,
            input,
            { template, companies: data.companies },
            choice,
          );
        }
      };
      worker.postMessage(input);
    } catch {
      fail();
    }
  }
  return (
    <div className="studio">
      <div className="intake-wrap">
        <h1 tabIndex={-1}>Upload a resume</h1>
        <input
          hidden
          ref={picker}
          type="file"
          accept=".pdf,.docx,.md,.markdown,.txt"
          disabled={!!status}
          onChange={(e) => {
            extract(e.target.files, destination);
            e.target.value = "";
          }}
        />
        <section
          aria-label="Resume input"
          className={
            "section drop" + (drag ? " drag" : "") + (status ? " running" : "")
          }
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setDrag(true);
            }
          }}
          onDragLeave={(e) => {
            if (
              !(e.relatedTarget instanceof Node) ||
              !e.currentTarget.contains(e.relatedTarget)
            )
              setDrag(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            extract(e.dataTransfer.files, destination);
          }}
        >
          <h2>Drop your resume here</h2>
          <small>Text PDF, Word (.docx), Markdown or TXT</small>
          <fieldset disabled={!!status}>{controls}</fieldset>
          {status && <span className="orb3" aria-hidden="true" />}
          <div role="status">{status}</div>
          {file && (
            <>
              <p>{file.name}</p>
              <button
                disabled={!!status}
                onClick={() => {
                  setFile(undefined);
                  setError("");
                }}
              >
                Remove attachment
              </button>
            </>
          )}
          {showPaste && (
            <label>
              Resume text
              <textarea
                autoFocus={pasting}
                aria-label="Paste resume"
                spellCheck={false}
                placeholder="Paste resume text here"
                rows={paste ? 5 : 2}
                className="intake"
                disabled={!!status}
                value={paste}
                onPaste={(e) => {
                  const text = e.clipboardData
                    .getData("text/plain")
                    .replace(/\r\n?/g, "\n");
                  if (!paste && text.trim()) {
                    e.preventDefault();
                    void start(text, file, undefined, destination);
                  }
                }}
                onChange={(e) => {
                  setPaste(e.target.value);
                  setError("");
                }}
              />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {status ? (
            status !== "Saving original" && (
              <button onClick={cancel}>Cancel import</button>
            )
          ) : (
            <div className="actions">
              <button
                className="main"
                disabled={
                  paste.length > 100000 ||
                  ((!!file || pasting) && !paste.trim())
                }
                onClick={() => {
                  if (paste.trim())
                    void start(paste, file, undefined, destination);
                  else {
                    picker.current?.click();
                  }
                }}
              >
                {paste.trim() || file || pasting
                  ? destination
                    ? "Scan pasted text"
                    : "Review input"
                  : destination
                    ? "Choose file and scan"
                    : "Choose file"}
              </button>
              {!showPaste && (
                <button onClick={() => setPasting(true)}>Paste text</button>
              )}
              {pasting && (
                <button
                  onClick={() => {
                    setPaste("");
                    setPasting(false);
                    setError("");
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          )}
          <small>Up to 5 MB · 50 PDF pages · 100,000 characters</small>
        </section>
        {!paste.trim() && !file && !status && (
          <button className="link" disabled={!onBlank} onClick={onBlank}>
            Start a blank resume
          </button>
        )}
        {onCancel && (
          <button className="link" disabled={!!status} onClick={onCancel}>
            Back to library
          </button>
        )}
      </div>
    </div>
  );
}
