import { FollowProgress } from "./ScanFlow";
import { Runbook } from "./Runbook";
import { isImportedStory, linkFinding, reviewStories } from "./evaluation";
import { readResult, type StreamEvent } from "./events";
import { Live, type Scan } from "./Live";
import { useEffect, useRef, type RefObject, useState, useMemo } from "react";
import Link from "next/link";
import {
  failedResult,
  providers,
  type Provider,
  type Receipt,
} from "../agents";
import { profilesFor } from "../AgentControls";
import type { Workspace } from "../plan";
import {
  clearRole,
  criteria,
  prompt,
  checkedRoleBlocks,
  resumeRequest,
  runbook,
  validateOutput,
  type ResumeRequest,
  type Task,
} from "./protocol";
import { experienceBlocks } from "./template";
import {
  sourceChecks,
  currentRevision,
  appendSection,
  type Resume,
  type Change,
} from "./store";

const requestBatch = resumeRequest.array().min(1).max(12);

export function Requests({
  stale,
  ready,
  record,
  savedRecord,
  change,
  workspace,
  busy,
  setBusy,
  activeRef,
  scan,
  setScan,
}: {
  stale: boolean;
  ready: boolean;
  scan?: Scan;
  setScan: (scan?: Scan) => void;
  activeRef: RefObject<AbortController | null>;
  record: Resume;
  savedRecord: () => Resume | undefined;
  change: (edit: Parameters<Change>[0]) => Promise<boolean>;
  workspace: Workspace;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const [mode, setMode] = useState<"import" | "review">(
    record.source.blank ? "review" : "import",
  );
  const [selection, setSelection] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [role, setRole] = useState("");
  const [level, setLevel] = useState("");
  const [destination, setDestination] = useState("");
  const [preview, setPreview] = useState<{
    revision: number;
    requests: ResumeRequest[];
    profileIds: string[];
    testIds: string;
  }>();
  const panel = useRef<HTMLElement>(null);
  const [status, setStatus] = useState("");
  useEffect(() => () => activeRef.current?.abort(), [activeRef]);
  const { plan } = workspace;
  const { source, draft } = record;
  const importing = mode === "import";
  const excerpts = useMemo(() => importing ? experienceBlocks(source.text) : [], [importing, source.text]);
  const history = draft.runbooks ?? [];
  const book = history.at(-1) ?? runbook;
  const rows = useMemo(() => {
    if (importing) return [];
    const { contains } = sourceChecks(source);
    return reviewStories(draft.companies).filter(({ story, sourceBlock }) => {
      const block = story.origin?.block ?? sourceBlock;
      return !block || !isImportedStory(story, sourceBlock) || contains(block);
    });
  }, [importing, draft.companies, source]);
  const choices = importing ? excerpts : rows.map((row) => row.text);
  const keys = choices.map((text, i) =>
    importing ? JSON.stringify([i, text]) : rows[i].snapshot,
  );
  const selected = rows.filter((row) => selection.includes(row.snapshot));
  const chosen = choices.filter((_, i) => selection.includes(keys[i]));
  if (importing && custom.trim()) chosen.push(custom);
  const [provider, engine] = destination.split("/") as [Provider, string];
  const profileIds = profilesFor(plan)
    .filter((profile) => profile.provider === provider)
    .map((profile) => profile.id);
  const connected = profileIds.length > 0;
  const testIds = plan.tests
    .filter((test) => test.provider === provider && test.engine === engine)
    .map((test) => test.id)
    .join("/");
  if (
    preview &&
    (preview.revision !== draft.revision ||
      preview.testIds !== testIds ||
      !profileIds.some((id) => preview.profileIds.includes(id)))
  ) {
    setPreview(undefined);
  }
  const tasks: Task[] = importing
    ? chosen.map((text) => ({ kind: "import", text }))
    : criteria.options.map((criterion) => ({
        kind: "review",
        text: selected.map(row => row.fields),
        role,
        level,
        criterion,
        version: book.version,
        rubric: history.at(-1),
      }));
  const requests = requestBatch.safeParse(
    tasks.map((task) => ({ provider, engine, task })),
  ).data;
  const checks = sourceChecks(source);
  const valid =
    connected &&
    requests?.every(
      (request) =>
        new Blob([JSON.stringify(request)]).size <= 65536 &&
        validTask(request.task),
    );
  function validTask(task: Task) {
    return (
      task.kind === "review" ||
      (checks.contains(task.text) &&
        checkedRoleBlocks(task.text).every(({ block, complete }) =>
          complete && clearRole(block) && checks.contains(block)))
    );
  }
  const confirmed =
    valid &&
    preview &&
    JSON.stringify(preview.requests) === JSON.stringify(requests);
  function reset() {
    setPreview(undefined);
    setSelection([]);
    setDestination("");
    setCustom("");
    setStatus("");
  }
  async function send() {
    if (!ready || stale || !confirmed || activeRef.current) return;
    const controller = new AbortController();
    activeRef.current = controller;
    setBusy(true);
    if (importing) panel.current?.scrollIntoView({ block: "start" });
    reset();
    let completed = 0;
    let stories = 0;
    try {
      for (const input of preview.requests) {
        const { task, provider, engine } = input;
        if (controller.signal.aborted || !workspace.isCurrent()) {
          setStatus(
            "Stopped before the next call. Review your connection and selection again.",
          );
          return;
        }
        const label =
          task.kind === "import"
            ? "Import section " + (completed + 1)
            : task.criterion + " review";
        setStatus(
          label +
            " · " +
            (completed + 1) +
            " of " +
            preview.requests.length +
            " · " +
            providers[provider].name,
        );
        const view: Scan = {
          label,
          importing,
          started: false,
          streaming: provider === "claude",
          cards: [],
          storyIds: importing ? undefined : selected.map((row) => row.id),
        };
        function show(event: StreamEvent) {
          if (event.type === "field" || event.type === "fit") throw Error();
          if (controller.signal.aborted || !workspace.isCurrent()) return;
          if (event.type === "started") {
            view.started = true;
            view.cards = [];
          } else {
            if ((event.type === "story") !== importing || provider !== "claude")
              throw Error();
            const i = event.type === "story" ? event.index : 0;
            view.cards = [...view.cards];
            view.cards[i] = event;
          }
          setScan({ ...view });
        }
        setScan({ ...view });
        const receipt: Receipt = {
          id: crypto.randomUUID(),
          date: new Date().toISOString(),
          provider,
          engine,
          outcome: "Failed",
          usage: {},
        };
        try {
          if (
            location.hostname !== "127.0.0.1" ||
            location.protocol !== "http:"
          )
            throw Error();
          const current = savedRecord();
          if (!current || (!importing && current.draft.revision !== preview.revision + completed) ||
              !await currentRevision(current).catch(() => false) || current !== savedRecord()) {
            setStatus("Stopped before sending. Check saved changes and reopen the draft.");
            return;
          }
          controller.signal.throwIfAborted();
          if (!workspace.isCurrent()) throw Error();
          const res = await fetch("/local-resume", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/x-ndjson",
            },
            body: JSON.stringify(input),
            signal: controller.signal,
            redirect: "error",
            credentials: "omit",
          });
          if (res.status === 502)
            receipt.usage = failedResult.parse(await res.json()).usage;
          if (!res.ok) throw Error();
          const data = await readResult(res, show);
          receipt.usage = data.usage;
          if (!importing && !await currentRevision(record, preview.revision + completed))
            throw Error("Stale review");
          controller.signal.throwIfAborted();
          if (!workspace.isCurrent()) throw Error();
          const output = validateOutput(task, data.feedback);
          if (!output) throw Error();
          receipt.outcome = "Completed";
          const saved = await change((d) => {
            if (task.kind === "import" && "stories" in output)
              appendSection(d, output, task.text, checks);
            else if (task.kind === "review" && "finding" in output) {
              if (d.revision !== preview.revision + completed)
                throw Error("Stale review");
              d.findings.push({
                ...output,
                link: linkFinding(
                  task,
                  selected,
                  output.excerpt,
                  preview.revision,
                ),
                criterion: task.criterion,
                target: [task.level, task.role, task.version].join(" · "),
                selection: chosen.join("\n\n").trim(),
                requestId: receipt.id,
              });
            }
            d.receipts.push({ ...receipt, task: label });
          });
          if (!saved) {
            setStatus("Stopped before continuing. Check the draft save status and retry any unsaved changes.");
            return;
          }
          if ("stories" in output) stories += output.stories.length;
          completed++;
        } catch {
          receipt.outcome = controller.signal.aborted ? "Canceled" : "Failed";
          change((d) => d.receipts.push({ ...receipt, task: label }));
          setStatus(
            receipt.outcome === "Canceled"
              ? "Canceled. Sent text cannot be recalled. Completed results remain."
              : "Request failed. Check saved changes, the local server, agent login and selected evidence. Completed results remain.",
          );
          return;
        }
      }
      setStatus(
        (importing ? "Import" : "Review") +
          " complete · " +
          completed +
          (completed === 1 ? " call. " : " calls. ") +
          (importing && !stories
            ? "No stories returned. Try a narrower excerpt or add a story manually."
            : "Check the results against your source."),
      );
    } finally {
      setScan();
      activeRef.current = null;
      setBusy(false);
    }
  }
  return (
    <>
      <Runbook
        history={history}
        save={(book) => {
          setPreview(undefined);
          change((d) => (d.runbooks ??= []).push(book));
        }}
        disabled={busy || stale}
        rerun={() => {
          reset();
          setMode("review");
          setRole(role.trim() || "General resume");
          setLevel(level.trim() || "Unspecified");
          panel.current?.scrollIntoView({ block: "start" });
        }}
      />
      <section
        hidden={busy && !scan}
        ref={panel}
        className={busy ? "section requests running" : "section requests"}
      >
        <div className="actions">
          {busy && <span className="orb3" aria-hidden="true" />}
          <h2>{importing ? "Import experience" : "Whole-resume review"}</h2>
          {busy && (
            <button onClick={() => activeRef.current?.abort()}>
              Cancel request
            </button>
          )}
        </div>
        <p role="status">
          {busy
            ? status
            : confirmed
              ? "Review before sharing · Nothing sent yet"
              : status}
        </p>
        {scan && <Live scan={scan} />}
        {scan && !importing && <FollowProgress label="review" progress={scan} />}
        {busy && (
          <small>
            Each completed request adds its verified{" "}
            {importing ? "section" : "finding"} immediately. You can keep
            editing above.
          </small>
        )}
        {!busy && (
          <>
            <div className="actions">
              {!source.blank && (
                <button
                  aria-pressed={importing}
                  onClick={() => {
                    reset();
                    setMode("import");
                  }}
                >
                  Extract stories
                </button>
              )}
              <button
                aria-pressed={!importing}
                onClick={() => {
                  reset();
                  setMode("review");
                }}
              >
                Evaluate with runbook
              </button>
            </div>
            {!importing && (
              <>
                <p>
                  {book.version} · Review the selected stories together.
                  Unselected material stays outside the review.
                </p>
                <div className="grid">
                  <label>
                    Target role
                    <input
                      value={role}
                      onChange={(e) => {
                        setRole(e.target.value);
                        setPreview(undefined);
                      }}
                    />
                  </label>
                  <label>
                    Level
                    <input
                      value={level}
                      onChange={(e) => {
                        setLevel(e.target.value);
                        setPreview(undefined);
                      }}
                    />
                  </label>
                </div>
                {Object.entries(book.criteria).map(([k, v]) => (
                  <p key={k}>
                    <strong>{k}</strong> · {v}
                  </p>
                ))}
              </>
            )}
            {!plan.connections.length ? (
              <p>
                <Link href="/agents" target="_blank" rel="noopener">
                  Connect a personal agent (opens in a new tab)
                </Link>{" "}
                for optional help, or edit manually above.
              </p>
            ) : (
              <>
                <label>
                  Destination
                  <select
                    value={connected ? destination : ""}
                    onChange={(e) => {
                      if (importing) reset();
                      else setPreview(undefined);
                      setDestination(e.target.value);
                    }}
                  >
                    <option value="">Choose an agent and model</option>
                    {plan.connections.map((id) =>
                      providers[id].engines.map((model) => (
                        <option value={id + "/" + model} key={model}>
                          {providers[id].name} · {model}
                        </option>
                      )),
                    )}
                  </select>
                </label>
                <details open={!importing || !!selection.length || !!custom}>
                  <summary>
                    {importing
                      ? "Choose experience excerpts"
                      : "Choose stories"}
                  </summary>
                  <p>
                    Check your selection for contact details and private
                    material. Filtering can miss them.
                  </p>
                  {importing && (
                    <p>
                      Select a role and its contributions. Check the source
                      matches above for any unassigned text. Use a narrower
                      excerpt for ambiguous roles.
                    </p>
                  )}
                  {choices.map((text, i) => (
                    <label className="choice" key={i}>
                      <input
                        type="checkbox"
                        checked={selection.includes(keys[i])}
                        onChange={(e) => {
                          setPreview(undefined);
                          setSelection(
                            e.target.checked
                              ? [...selection, keys[i]]
                              : selection.filter((n) => n !== keys[i]),
                          );
                        }}
                      />
                      <span className="response">{text}</span>
                    </label>
                  ))}
                  {importing ? (
                    <label>
                      Additional exact excerpt from original
                      <textarea
                        value={custom}
                        onChange={(e) => {
                          setPreview(undefined);
                          setCustom(e.target.value);
                        }}
                      />
                    </label>
                  ) : (
                    !choices.length && (
                      <p>Add a contribution before requesting a review.</p>
                    )
                  )}
                </details>
                {chosen.length > 0 && !valid && connected && (
                  <p role="alert">
                    {importing
                      ? "Keep the heading and contribution on separate lines and include complete numbers."
                      : "Enter the target role and level."}{" "}
                    Select up to 12 sections of 8,000 characters each or 14,000
                    characters total for review.
                  </p>
                )}
                {confirmed ? (
                  <>
                    <h3>
                      {providers[provider].name} · {engine} ·{" "}
                      {preview.requests.length} calls
                    </h3>
                    <p>
                      {provider === "claude"
                        ? "Claude may preview unverified fields as they arrive."
                        : "Codex returns text at request completion."}{" "}
                      Only validated results are saved. The CLI adds its own
                      system context and output schema. Editing during the run
                      stops an outdated review. Provider usage may incur
                      charges.
                    </p>
                    {preview.requests.map((r, i) => (
                      <div key={i}>
                        <strong>Call {i + 1}</strong>
                        <pre tabIndex={0} className="source">
                          {prompt(r.task)}
                        </pre>
                      </div>
                    ))}
                    <div className="actions">
                      <button className="main" disabled={!ready || stale} onClick={send}>
                        Approve and send
                      </button>
                      <button onClick={reset}>Cancel sharing</button>
                    </div>
                  </>
                ) : (
                  <button
                    disabled={stale || !valid}
                    onClick={() =>
                      requests &&
                      setPreview({
                        revision: draft.revision,
                        requests,
                        profileIds,
                        testIds,
                      })
                    }
                  >
                    Preview requests
                  </button>
                )}
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}
