import { useState, useEffect, useRef } from "react";
import { create, type Resume } from "./store";

export default function Import({
  onCreate,
  onCancel,
}: {
  onCreate: (r: Resume) => void;
  onCancel?: () => void;
}) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const active = useRef<Worker | null>(null);
  useEffect(() => () => active.current?.terminate(), []);
  function cancel() {
    active.current?.terminate();
    active.current = null;
    setStatus("");
  }
  function extract(input: File) {
    setError("");
    if (
      !/\.(pdf|docx|txt)$/i.test(input.name) ||
      input.size > 5 * 1024 * 1024
    ) {
      setError(
        "Choose a PDF, DOCX or UTF-8 TXT under 5 MB, or paste text instead.",
      );
      return;
    }
    setStatus("Reading on this device");
    function fail() {
      cancel();
      setError(
        "No readable text found. Scans, protected files and some layouts are unsupported. Paste the text instead.",
      );
    }
    try {
      const worker = new Worker(
        new URL("./extract.worker.ts", import.meta.url),
      );
      active.current = worker;
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        if (active.current !== worker) return;
        if (data === null) return fail();
        if (typeof data !== "string") return;
        cancel();
        setFile(input);
        setText(data);
      };
      worker.postMessage(input);
    } catch {
      fail();
    }
  }
  async function start() {
    setStatus("Saving original");
    setError("");
    try {
      onCreate(
        await create({ name: file?.name ?? "Pasted resume", file, text }),
      );
    } catch {
      setStatus("");
      setError(
        "Could not save. Check site storage and retry. Your input is still here.",
      );
    }
  }
  return (
    <div className="studio">
      <div className="intro">
        <span className="cap">Resume workspace</span>
        <h1 tabIndex={-1}>
          See your experience <em>take shape.</em>
        </h1>
        <p>
          Keep the original, build stories by company and review the wording you
          want to reuse.
        </p>
      </div>
      <section className={status ? "section running" : "section"}>
        <h2>Import a resume</h2>
        <p>
          Use a private browser profile. Originals and drafts stay in this
          profile until you clear site data. Anyone using it can read them.
          Nothing goes to an agent without approval.
        </p>
        {!text && (
          <label>
            Choose a local file
            <input
              disabled={!!status}
              type="file"
              accept=".pdf,.docx,.txt"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) extract(f);
              }}
            />
          </label>
        )}
        <small>
          Text PDF up to 50 pages, DOCX or UTF-8 TXT · 5 MB · 100,000
          characters. Scans need pasted text. Check extraction for missing
          sections or reading order errors.
        </small>
        {file ? (
          <>
            <p>
              {file.name} · {text.length} characters
            </p>
            <details>
              <summary>Check extracted text</summary>
              <div className="source">{text}</div>
            </details>
            <button
              disabled={!!status}
              onClick={() => {
                setFile(undefined);
                setText("");
              }}
            >
              Choose another source
            </button>
          </>
        ) : (
          <label>
            Paste resume
            <textarea
              disabled={!!status}
              rows={7}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError("");
              }}
            />
          </label>
        )}
        {text.length > 100000 && (
          <p role="alert">This resume exceeds 100,000 characters.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {status && (
          <p role="status">
            <span className="orb3 mini" />
            {status}
          </p>
        )}
        <div className="actions">
          <button
            className="main"
            disabled={!!status || !text.trim() || text.length > 100000}
            onClick={start}
          >
            Save original and continue
          </button>
          {status === "Reading on this device" ? (
            <button onClick={cancel}>Cancel import</button>
          ) : (
            onCancel && (
              <button disabled={!!status} onClick={onCancel}>
                Back to library
              </button>
            )
          )}
        </div>
      </section>
    </div>
  );
}
