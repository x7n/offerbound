import { useState, useEffect, useRef } from "react";
import { prepare, useScope, type Entry } from "./Sharing";
import type { Workspace } from "../plan";
import { FileUp } from "lucide-react";
import { create, createBlank, type Recognition, type Resume } from "./store";

export default function Import({
  workspace,
  status,
  setStatus,
  onCreate,
  onCancel,
}: {
  workspace: Workspace;
  status: string;
  setStatus: (status: string) => void;
  onCreate: (r: Resume, entry?: Entry) => void;
  onCancel?: () => void;
}) {
  const { destination, controls } = useScope(workspace);
  const [paste, setPaste] = useState("");
  const [file, setFile] = useState<File>();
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
    blank = false,
  ) {
    if (
      !blank &&
      (!text.trim() || text.length > 100000 || text.includes("\0"))
    ) {
      setError("Choose readable text up to 100,000 characters.");
      return;
    }
    setStatus("Saving original");
    setError("");
    try {
      const entry = blank
        ? undefined
        : prepare(text, choice, detected?.template);
      const record = blank
        ? await createBlank()
        : await create(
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
        <span className="cap">Resume studio</span>
        <h1 tabIndex={-1}>
          Bring your <em>resume.</em>
        </h1>
        <p>Choose a file or paste text to fill your resume template.</p>
        <fieldset disabled={!!status}>{controls}</fieldset>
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
          {status ? (
            <span className="orb3" aria-hidden="true" />
          ) : (
            <span className="symbol">
              <FileUp aria-hidden="true" />
            </span>
          )}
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
          <label>
            Drop a file or paste your resume
            <textarea
              aria-label="Paste resume"
              spellCheck={false}
              placeholder="PDF, Word (.docx), Markdown or TXT"
              rows={paste ? 5 : 2}
              className="intake"
              disabled={!!status}
              value={paste}
              onPaste={(e) => {
                const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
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
          {error && <p role="alert">{error}</p>}
          {status ? (
            status !== "Saving original" && (
              <button onClick={cancel}>Cancel import</button>
            )
          ) : (
            <button
              className="main"
              disabled={paste.length > 100000 || (!!file && !paste.trim())}
              onClick={() => {
                if (paste.trim())
                  void start(paste, file, undefined, destination);
                else {
                  picker.current?.click();
                }
              }}
            >
              {paste.trim() || file
                ? destination
                  ? "Scan resume"
                  : "Review input"
                : destination
                  ? "Choose file and scan"
                  : "Choose file"}
            </button>
          )}
          <small>Up to 5 MB · 50 PDF pages · 100,000 characters</small>
        </section>
        {!paste.trim() && !file && !status && (
          <button
            className="link"
            onClick={() => start("", undefined, undefined, undefined, true)}
          >
            Start a blank resume
          </button>
        )}
        {onCancel && (
          <button className="link" disabled={!!status} onClick={onCancel}>
            Back to library
          </button>
        )}
        <details>
          <summary>File limits and privacy</summary>
          <small>
            Use a private browser. Anyone with access to it can read local
            originals and drafts. Images, hidden links and some layouts may be
            missed. Paste readable text for scans.
          </small>
        </details>
      </div>
    </div>
  );
}
