import { useState, useEffect, useRef } from "react";
import { FileUp } from "lucide-react";
import { create, type Recognition, type Resume } from "./store";

export default function Import({
  onCreate,
  onCancel,
}: {
  onCreate: (r: Resume) => void;
  onCancel?: () => void;
}) {
  const [paste, setPaste] = useState("");
  const [originalText, setOriginalText] = useState<string>();
  const correction = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (originalText) correction.current?.focus();
  }, [originalText]);
  const [extracted, setExtracted] = useState("");
  const [template, setTemplate] = useState<Recognition["template"]>();
  const [companies, setCompanies] = useState<Recognition["companies"]>();
  const contact =
    template &&
    [
      template.name,
      template.email,
      template.phone,
      template.location,
      ...template.links.map((link) => link.value),
    ]
      .filter(Boolean)
      .join(" · ");
  const roles = companies?.flatMap((company) => company.roles);
  const stories = roles?.flatMap((role) => role.stories);
  const text = extracted || paste;
  const [file, setFile] = useState<File>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const active = useRef<Worker | null>(null);
  useEffect(() => () => active.current?.terminate(), []);
  useEffect(() => {
    const pass =
      status === "Finding contact details"
        ? "profile"
        : status === "Matching roles and stories"
          ? "experience"
          : undefined;
    if (!pass) return;
    // Yield to the browser between passes so intermediate results can paint.
    const frame = requestAnimationFrame(() =>
      active.current?.postMessage(pass),
    );
    return () => cancelAnimationFrame(frame);
  }, [status]);
  function cancel() {
    active.current?.terminate();
    active.current = null;
    setStatus("");
  }
  function clear() {
    cancel();
    setFile(undefined);
    setOriginalText(undefined);
    setTemplate(undefined);
    setCompanies(undefined);
    setExtracted("");
    setError("");
  }
  function extract(files: FileList | null) {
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
      clear();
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
      worker.onmessage = ({ data }) => {
        if (active.current !== worker) return;
        if (data === null) return fail();
        // PDF.js also sends its own worker handshake on this channel.
        if (typeof data !== "object") return;
        if ("text" in data) {
          setFile(input);
          setExtracted(data.text);
          setStatus("Finding contact details");
        } else if ("template" in data) {
          setTemplate(data.template);
          setStatus("Matching roles and stories");
        } else if ("companies" in data) {
          setCompanies(data.companies);
          cancel();
        }
      };
      worker.postMessage(input);
    } catch {
      fail();
    }
  }
  async function start(blank = false) {
    if (originalText) {
      const lines = (value: string) =>
        value
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
          .sort()
          .join("\n");
      if (lines(originalText) !== lines(text)) {
        setError(
          "Reorder whole lines only. Add or change facts in the editor after import.",
        );
        return;
      }
    }
    setStatus("Saving original");
    setError("");
    try {
      onCreate(
        await create(
          blank
            ? { blank: true, name: "Blank draft", text: "" }
            : { name: file?.name ?? "Pasted resume", file, text, originalText },
          template && companies ? { template, companies } : undefined,
        ),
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
      <div className="intake-wrap">
        <span className="cap">Resume studio</span>
        <h1 tabIndex={-1}>
          Bring your <em>resume.</em>
        </h1>
        <p>Import the version you already use, or start a new draft.</p>
        <input
          hidden
          ref={picker}
          type="file"
          accept=".pdf,.docx,.md,.markdown,.txt"
          disabled={!!status}
          onChange={(e) => {
            extract(e.target.files);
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
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            setDrag(false);
            extract(e.dataTransfer.files);
          }}
        >
          {status ? (
            <span className="orb3" aria-hidden="true" />
          ) : (
            !file && (
              <span className="symbol">
                <FileUp aria-hidden="true" />
              </span>
            )
          )}
          <div role="status">
            {status || (companies && "Local review ready · Nothing shared")}
          </div>
          {extracted && !status && (
            <button className="main" onClick={() => start()}>
              Review input
            </button>
          )}
          {extracted && (
            <div className="recognition">
              <article className={"section" + (!template ? " running" : "")}>
                <strong>
                  {!template && <span className="orb3 mini" />}Profile
                </strong>
                {template && (
                  <p>
                    {contact ||
                      "No contact details matched. Check the text and edit your profile."}
                  </p>
                )}
              </article>
              <article
                className={
                  "section" + (template && !companies ? " running" : "")
                }
              >
                <strong>
                  {template && !companies && <span className="orb3 mini" />}
                  Experience
                </strong>
                {stories &&
                  (stories.length ? (
                    <>
                      <small>
                        {roles?.length} {roles?.length === 1 ? "role" : "roles"}{" "}
                        · {stories.length}{" "}
                        {stories.length === 1 ? "story" : "stories"}
                      </small>
                      <p>
                        {[companies?.[0].employer, roles?.[0].title]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <p>{stories[0].contribution}</p>
                    </>
                  ) : (
                    <p>
                      No stories matched. Review unassigned lines in the editor
                      or correct the extracted text.
                    </p>
                  ))}
              </article>
            </div>
          )}
          {file && (
            <>
              <p>
                <strong>{file.name}</strong> · {text.length} characters
              </p>
              {extracted && (
                <details>
                  <summary>Check extracted text</summary>
                  <div className="source">{text}</div>
                </details>
              )}
              <button className="link" disabled={!!status} onClick={clear}>
                {extracted ? "Change source" : "Remove attachment"}
              </button>
              {extracted && !status && (
                <button
                  className="link"
                  onClick={() => {
                    setOriginalText(extracted);
                    setPaste(extracted);
                    setExtracted("");
                    setTemplate(undefined);
                    setCompanies(undefined);
                  }}
                >
                  Reorder text and keep file
                </button>
              )}
            </>
          )}
          {originalText && (
            <p>
              Reorder whole lines here. The editor will use this order for
              matching. The original stays available.
            </p>
          )}
          {!extracted && (
            <textarea
              ref={correction}
              aria-label="Paste resume"
              spellCheck={false}
              placeholder="Drop a file here or paste your resume"
              rows={paste ? 6 : 2}
              className="intake"
              disabled={!!status}
              value={paste}
              onChange={(e) => {
                setPaste(e.target.value);
                setError("");
              }}
            />
          )}
          {!file && (
            <small>PDF, Word (.docx), Markdown or TXT · Up to 5 MB</small>
          )}
          {text.length > 100000 && (
            <p role="alert">This resume exceeds 100,000 characters.</p>
          )}
          {error && <p role="alert">{error}</p>}

          {status && status !== "Saving original" ? (
            <button onClick={clear}>Cancel import</button>
          ) : (
            !extracted && (
              <button
                className="main"
                disabled={
                  !!status || text.length > 100000 || (!!file && !text.trim())
                }
                onClick={() =>
                  text.trim() ? start() : picker.current?.click()
                }
              >
                {text.trim() || file ? "Review input" : "Choose file"}
              </button>
            )
          )}
        </section>
        {!text.trim() && !file && !status && (
          <button className="link" onClick={() => start(true)}>
            Start a blank resume
          </button>
        )}
        {onCancel && (
          <button className="link" disabled={!!status} onClick={onCancel}>
            Back to library
          </button>
        )}
        <small>
          Original stays intact. Sharing with an agent is a separate step.
        </small>
        <details>
          <summary>File limits and privacy</summary>
          <small>
            Text PDFs up to 50 pages, DOCX and UTF-8 text up to 100,000
            characters. Paste text for scans and check extraction for missing
            content. Use a private profile. Anyone with access to it can read
            local originals and drafts until site data is cleared.
          </small>
        </details>
      </div>
    </div>
  );
}
