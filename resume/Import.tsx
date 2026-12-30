import { useState, useEffect, useRef } from "react";
import { normalizeImport, profilePreview, reviewSections } from "./recognition";
import { ResumeReview } from "./ResumeReview";
import { prepare, useScope, type Entry } from "./Sharing";
import type { Workspace } from "../plan";
import { create, type Recognition, type Resume } from "./store";

export default function Import({
  follow, setFollow,
  workspace,
  status,
  setStatus,
  onCreate,
  onBlank,
  onCancel,
}: {
  follow: boolean;
  setFollow: (value: boolean) => void;
  workspace: Workspace;
  status: string;
  setStatus: (status: string) => void;
  onBlank: (() => void) | undefined;
  onCreate: (r: Resume, entry?: Entry) => void;
  onCancel?: () => void;
}) {
  const { destination, controls, disclosure } = useScope(workspace, true);
  const [preview, setPreview] = useState<ReturnType<typeof profilePreview>>();
  const [matching, setMatching] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [paste, setPaste] = useState("");
  const [file, setFile] = useState<File>();
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const active = useRef<Worker | null>(null);
  useEffect(() => () => active.current?.terminate(), []);
  function cancel() {
    active.current?.terminate();
    active.current = null;
    setPreview(undefined);
    setMatching(false);
    setStatus("");
  }
  async function start(text: string, input?: File, detected?: Recognition, choice?: typeof destination) {
    if (!text.trim() || text.length > 100000 || text.includes("\0")) {
      setError("Choose readable text up to 100,000 characters.");
      return;
    }
    setFilename(input?.name ?? "");
    setStatus("Saving original");
    setError("");
    try {
      const { fields, matches } = normalizeImport(text, detected);
      const entry = prepare(text, choice, fields.template, true);
      const record = await create(
        { name: input?.name ?? "Pasted resume", file: input, text, matches },
        fields,
      );
      onCreate(record, entry);
    } catch {
      setPreview(undefined);
      setMatching(false);
      setPasting(true);
      setPaste(text);
      setFile(input);
      setStatus("");
      setError("Could not save. Check site storage and retry. Your input is still here.");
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
    if (!/\.(pdf|docx|txt|md|markdown)$/i.test(input.name) || input.size > 5 * 1024 * 1024) {
      setError(
        "Choose a PDF, DOCX, Markdown or TXT up to 5 MB, or paste text instead. Legacy .doc files are unsupported.",
      );
      return;
    }
    setPreview(undefined);
    setMatching(false);
    setFilename(input.name);
    setStatus("Reading on this device");
    function fail() {
      cancel();
      setFile(input);
      setPasting(true);
      setError(
        "No readable text found. Scans, protected files and some layouts are unsupported. Paste the text instead.",
      );
    }
    try {
      const worker = new Worker(new URL("./extract.worker.ts", import.meta.url));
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
          const local = profilePreview(data.template);
          if (!choice) {
            local.template.summary = data.template.summary;
            local.template.skills = data.template.skills;
            setMatching(data.hasWork);
          }
          setPreview(local);
          setStatus("Checking resume structure on this device");
          worker.postMessage("experience");
        } else if ("companies" in data && template) {
          worker.terminate();
          active.current = null;
          void start(text, input, { template, companies: data.companies }, choice);
        }
      };
      worker.postMessage(input);
    } catch {
      fail();
    }
  }
  if (status) {
    const ready = preview ? reviewSections(preview) : [];
    return (
      <div className="studio">
        <ResumeReview follow={follow} setFollow={setFollow} document={preview} change={() => {}}
          name={filename || "Pasted resume"}
          status={status}
          activity={{
            stop: status === "Saving original" ? undefined : cancel,
            visible: matching ? [...ready, "experience"] : preview ? ready : ["profile"],
            completed: new Set(ready),
            part: matching ? "experience" : !preview || ready.includes("profile") ? "profile" : undefined,
          }}
        />
      </div>
    );
  }
  return (
    <div className="studio">
      <div className="intake-wrap resume-workspace">
        <div className="workspace-heading">
          <h1 tabIndex={-1}>
            Import a <em>resume</em>
          </h1>
          <p>Upload a file or paste resume text.</p>
        </div>
        <input
          hidden
          ref={picker}
          type="file"
          accept=".pdf,.docx,.md,.markdown,.txt"
          onChange={(e) => {
            extract(e.target.files, destination);
            e.target.value = "";
          }}
        />
        <section
          aria-label="Resume input"
          className={"section intake-panel" + (drag ? " drag" : "")}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setDrag(true);
            }
          }}
          onDragLeave={(e) => {
            if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
              setDrag(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            extract(e.dataTransfer.files, destination);
          }}
        >
          <div className="input-method" role="group" aria-label="Resume input method">
            <button
              aria-pressed={!pasting}
              onClick={() => {
                if (!pasting) return;
                if ((paste.trim() || file) && !confirm("Discard the current input and switch to upload?"))
                  return;
                setPaste("");
                setFile(undefined);
                setPasting(false);
                setError("");
              }}
            >
              Upload file
            </button>
            <button
              aria-pressed={pasting}
              onClick={() => {
                if (pasting) return;
                setPasting(true);
                setError("");
              }}
            >
              Paste text
            </button>
          </div>
          <div className={pasting ? "paste-area" : "drop"}>
            {!pasting && (
              <>
                <h2>Drop your resume here</h2>
                <small>Text PDF, Word (.docx), Markdown or TXT</small>
              </>
            )}
            {file && (
              <>
                <p>{file.name}</p>
                <button
                  onClick={() => {
                    setFile(undefined);
                    setError("");
                  }}
                >
                  Remove attachment
                </button>
              </>
            )}
            {pasting && (
              <label>
                Resume text
                <textarea
                  autoFocus
                  aria-label="Paste resume"
                  spellCheck={false}
                  placeholder="Paste resume text here"
                  rows={4}
                  className="intake"
                  value={paste}
                  onChange={(e) => {
                    setPaste(e.target.value);
                    setError("");
                  }}
                />
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              <button
                className="main"
                disabled={paste.length > 100000 || (pasting && !paste.trim())}
                onClick={() => {
                  if (pasting) void start(paste, file, undefined, destination);
                  else picker.current?.click();
                }}
              >
                {pasting ? "Scan text" : "Choose file and scan"}
              </button>
            </div>
          </div>
          <p className="intake-disclosure">{disclosure}</p>
          <details>
            <summary>Scan options and limits</summary>
            <fieldset>{controls}</fieldset>
            <small>Up to 5 MB · 50 PDF pages · 100,000 characters</small>
          </details>
        </section>
        {!paste.trim() && !file && (
          <button className="link" disabled={!onBlank} onClick={onBlank}>
            Start a blank resume
          </button>
        )}
        {onCancel && (
          <button className="link" onClick={onCancel}>
            Back to library
          </button>
        )}
      </div>
    </div>
  );
}
