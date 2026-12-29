import { DefaultModel } from "../DefaultModel";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ReceiptView } from "../AgentControls";
import { profileLabel, type Receipt } from "../agents";
import { defaultModel, modelConsentKey, readWorkspace, usePlan, type Workspace } from "../plan";
import { openings } from "../postings";
import { deletionChannel } from "./channels";
import { readResult } from "./events";
import {
  fitFieldLimit,
  fitRequest,
  validateFit,
  validFitRows,
  type Check,
  type FitRequest,
  type FitTask,
} from "./fit";
import { supportedNumbers } from "./protocol";
import {
  confirmedStories,
  library,
  readVersion,
  saveTailored,
  type Resume,
  type ResumeVersion,
} from "./store";

type Opening = ReturnType<typeof openings>[number]["opening"];
type FitReceipt = Receipt & { resumeId: string; label: string };
type TailoringDraft = { id: string; checks: Check[]; input: FitRequest };
type Choice = { version: ResumeVersion; number: number; record: Resume };

export function useFit(opening: Opening) {
  const [open, setOpen] = useState(false);
  const controls = opening.description && (
    <div>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Close fit review" : "Check resume fit"}
      </button>
      {open && <Picker opening={opening} />}
    </div>
  );
  return { open, controls };
}

function Picker({ opening }: { opening: Opening }) {
  const workspace = usePlan();
  const restoreId = typeof workspace === "string" ? undefined : workspace.plan.restoreId;
  const [{ records, receipts }, setLibrary] = useState<{
    records?: Resume[];
    receipts: FitReceipt[];
  }>({ receipts: [] });
  const [selected, setSelected] = useState("");
  const [choice, setChoice] = useState<Choice>();
  const [message, setMessage] = useState("");
  useEffect(() => {
    const channel = new BroadcastChannel(deletionChannel);
    channel.onmessage = ({ data }) => {
      setLibrary(({ records, receipts }) => ({
        records: records?.filter((r) => r.id !== data),
        receipts: receipts.filter((entry) => entry.resumeId !== data),
      }));
      setChoice((c) => (c?.record.id === data ? undefined : c));
    };
    library()
      .then((rows) => setLibrary(({ records, receipts }) => ({
        records: rows.map(row => records?.find(r => r.id === row.id) ?? row),
        receipts,
      })))
      .catch(() => setMessage("Cannot read resumes. Close and retry."));
    return () => channel.close();
  }, [restoreId]);
  const versions = records?.flatMap(record =>
    record.draft.versions?.map((header, i) => ({
      key: JSON.stringify([record.id, header.versionId]), record, header, number: i + 1,
    })) ?? [],
  );
  const selectedVersion = versions?.find(v => v.key === selected);
  const record = selectedVersion?.record;
  const versionId = selectedVersion?.header.versionId;
  const number = selectedVersion?.number;
  useEffect(() => {
    let active = true;
    if (record && versionId && number) {
      readVersion(record.id, versionId)
        .then((version) => {
          if (!active) return;
          if (!version) throw Error();
          setChoice({ version, number, record });
        })
        .catch(() => {
          if (active) setMessage("Version unavailable. Close and retry.");
        });
    }
    return () => {
      active = false;
    };
  }, [record, versionId, number]);
  if (typeof workspace === "string") return <p>Waiting for your local plan.</p>;
  const agent = defaultModel(workspace.plan);
  function selectVersion(key: string) {
    setChoice(undefined);
    setSelected(key);
  }
  const options = versions?.map(({ key, record, header, number }) => (
    <option key={key} value={key}>
      {header.name ??
        (choice?.record === record && choice.version.versionId === header.versionId
          ? choice.version.name
          : record.latestVersion?.name + " history")}{" "}
      · Version {number} · {header.versionId.slice(0, 8)}
    </option>
  ));
  return (
    <section className="studio fit">
      <span className="cap">Resume fit · {opening.title}</span>
      {message && <p role="status">{message}</p>}
      {!!options?.length && (
        <label>
          Saved resume version
          <select
            value={selected}
            onChange={(e) => {
              setMessage("");
              selectVersion(e.target.value);
            }}
          >
            <option value="">Choose a version</option>
            {options}
          </select>
        </label>
      )}
      {options && !options.length && (
        <p>
          Save a version with verified stories in{" "}
          <Link href="/experience">Experience</Link>.
        </p>
      )}
      <DefaultModel model={agent} />
      {choice && choice.record === record && choice.version.versionId === versionId && (
        <Review
          key={JSON.stringify([selected, opening])}
          choice={choice}
          workspace={workspace}
          opening={opening}
          agent={agent}
          report={(entry) =>
            setLibrary((state) =>
              state.records?.some((r) => r.id === entry.resumeId)
                ? { ...state, receipts: [entry, ...state.receipts] }
                : state,
            )
          }
          saved={(copy, current) => {
            setLibrary((state) => ({
              ...state,
              records: [copy, ...(state.records ?? [])],
            }));
            if (!current) return;
            selectVersion(JSON.stringify([copy.id, copy.latestVersion.versionId]));
            setMessage(
              "Tailored version saved in Experience. Review the evidence before sending again.",
            );
          }}
        />
      )}
      {receipts.map((entry) => (
        <ReceiptView key={entry.id} entry={entry} task={"Fit · " + entry.label} />
      ))}
    </section>
  );
}

function Review({
  choice,
  workspace,
  opening,
  agent,
  report,
  saved,
}: {
  choice: Choice;
  workspace: Workspace;
  opening: Opening;
  agent?: Receipt;
  report: (entry: FitReceipt) => void;
  saved: (
    record: Awaited<ReturnType<typeof saveTailored>>,
    current: boolean,
  ) => void;
}) {
  const { version, record, number } = choice;
  const label =
    version.name +
    " · Version " +
    number +
    " · " +
    version.versionId.slice(0, 8);
  const stories = useMemo(
    () => confirmedStories(version.companies, record.source),
    [version, record.source],
  );
  // Keep local wording edits with the version, separate from the approval
  // and streamed feedback for a specific model test.
  const [draft, setDraft] = useState<TailoringDraft>();
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return (
    <>
      {agent && (
        <CheckFit
          key={modelConsentKey(workspace.plan, agent)}
          choice={choice}
          workspace={workspace}
          opening={opening}
          agent={agent}
          stories={stories}
          label={label}
          report={report}
          complete={setDraft}
        />
      )}
      {draft && (
        <Tailor
          key={draft.id}
          checks={draft.checks}
          stories={stories}
          input={draft.input}
          save={async (edits, retainEvidence) => {
            const copy = await saveTailored(
              {
                openingId: opening.id,
                resumeId: record.id,
                versionId: version.versionId,
                label,
              },
              record.draft.lifetime,
              opening.title + " (tailored)",
              edits,
              retainEvidence,
            );
            saved(copy, mounted.current);
          }}
        />
      )}
    </>
  );
}

function CheckFit({
  choice, workspace, opening, agent, stories, label, report, complete,
}: {
  choice: Choice;
  workspace: Workspace;
  opening: Opening;
  agent: Receipt;
  stories: ReturnType<typeof confirmedStories>;
  label: string;
  report: (entry: FitReceipt) => void;
  complete: (draft: TailoringDraft) => void;
}) {
  const { version, record } = choice;
  const { provider, engine } = agent;
  const task = useMemo<FitTask>(
    () => ({
      kind: "fit",
      posting: opening.description!,
      evidence: stories.map(
        ({ wording, contribution, context, outcome }) => ({
          wording,
          contribution,
          context,
          outcome,
        }),
      ),
    }),
    [stories, opening.description],
  );
  const { evidence } = task;
  const input = useMemo(
    () => fitRequest.safeParse({ provider, engine, task }).data,
    [provider, engine, task],
  );
  const preview = useMemo(() => JSON.stringify(task, null, 2), [task]);
  const [rows, setRows] = useState<Partial<Check>[]>([]);
  const [result, setResult] = useState<Check[]>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => active.current?.abort(), []);
  async function send() {
    if (active.current || !input) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    let receipt: FitReceipt | undefined;
    setRows([]);
    setResult(undefined);
    setRunning(true);
    setError("");
    const consent = modelConsentKey(workspace.plan, agent);
    let latest = workspace;
    function current() {
      signal.throwIfAborted();
      if (latest.isCurrent()) return;
      const next = readWorkspace();
      if (!next) throw Error();
      const posting = openings(next.plan).find(
        (item) => item.opening.id === opening.id,
      );
      if (
        JSON.stringify(posting?.opening) !== JSON.stringify(opening) ||
        modelConsentKey(next.plan, defaultModel(next.plan)) !== consent
      )
        throw Error();
      latest = next;
    }
    try {
      if (
        location.hostname !== "127.0.0.1" ||
        location.protocol !== "http:" ||
        !(await readVersion(record.id, version.versionId))
      )
        throw Error();
      current();
      receipt = {
        id: crypto.randomUUID(),
        resumeId: record.id,
        date: new Date().toISOString(),
        provider,
        engine,
        profileId: agent.profileId,
        profileName: agent.profileName,
        label,
        outcome: "Failed",
        usage: {},
      };
      const response = await fetch("/local-resume", {
        method: "POST",
        body: JSON.stringify(input),
        signal,
        credentials: "omit",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
        },
      });
      if (!response.ok) throw Error();
      const data = await readResult(response, (event) => {
        current();
        if (event.type === "started") setRows([]);
        else if (event.type === "fit" && validFitRows(task, event.checks))
          setRows(event.checks);
        else throw Error();
      });
      receipt.usage = data.usage;
      current();
      const checked = validateFit(task, data.feedback);
      if (!checked) throw Error();
      receipt.outcome = "Completed";
      setResult(checked.checks);
      complete({ id: receipt.id, checks: checked.checks, input });
    } catch {
      if (receipt && signal.aborted) receipt.outcome = "Canceled";
      setRows([]);
      setError(
        signal.aborted
          ? "Canceled. Already sent text cannot be recalled."
          : "Could not verify this review. Check the local agent, version and connection, then retry.",
      );
    } finally {
      if (receipt) report(receipt);
      active.current = null;
      setRunning(false);
    }
  }
  if (!evidence.length)
    return (
      <p>
        No verified stories in {label}. {record.source.blocks && "Check restored imports against your original document. "}
        Approve wording in{" "}
        <Link href="/experience">Experience</Link> and save a new version.
      </p>
    );
  if (!input)
    return (
      <p>
        The description or verified evidence exceeds the request limit. Nothing
        sent.
      </p>
    );
  const cards =
    result ?? (running && !rows.length ? [{} as Partial<Check>] : rows);
  const priority =
    result?.find((c) => c.status === "Evidence missing") ??
    result?.find((c) => c.status === "Partial evidence");
  const points = result?.reduce(
    (sum, c) =>
      sum +
      (c.status === "Supported"
        ? 1
        : c.status === "Partial evidence"
          ? 0.5
          : 0),
    0,
  );
  return (
    <>
      <h3>{label}</h3>
      <p>
        One call to {profileLabel(agent.provider, agent.profileName)} · {engine} sends the job
        description and verified wording and facts from this version only.
        Personal details in that text may be shared. Provider usage may apply.
      </p>
      <details>
        <summary>
          Preview exact evidence ({evidence.length}{" "}
          {evidence.length === 1 ? "story" : "stories"})
        </summary>
        <pre className="response">{preview}</pre>
      </details>
      {error && <p role="alert">{error}</p>}
      {running ? (
        <button onClick={() => active.current?.abort()}>Cancel check</button>
      ) : (
        !result && (
          <button className="main" onClick={send}>
            {error ? "Retry" : "Approve and send"}
          </button>
        )
      )}
      {running && (
        <p role="status">
          Checking requirement {cards.length} · Waiting for validation
        </p>
      )}
      {result && points !== undefined && (
        <div role="status" className="section">
          <h2>
            {Math.round((100 * points) / result.length)}% evidence coverage
          </h2>
          <p>
            {points} of {result.length} points across extracted requirements.
            Supported earns 1, partial ½, missing 0. Only verified resume
            wording counts. This is not a hiring prediction.
          </p>
          {priority && (
            <>
              <strong>What to improve first</strong>
              <p>
                {priority.status === "Evidence missing"
                  ? "First requirement with missing evidence"
                  : "First requirement with partial evidence"} · {priority.requirement}
              </p>
              <p>{priority.recommendation}</p>
            </>
          )}
        </div>
      )}
      {cards.map((row, i) => {
        const busy = running && i === cards.length - 1;
        const resume = evidence[row.resume ?? -1];
        const facts = evidence[row.experience ?? -1];
        return (
          <article key={i} className={"section" + (busy ? " running" : "")}>
            <div className="actions">
              {busy && <span aria-hidden className="orb3 mini" />}
              <strong>
                {row.requirement || "Reading posting requirements…"}
              </strong>
            </div>
            {row.status && <span className="pill">{row.status}</span>}
            {resume && <p>Resume · “{resume.wording}”</p>}
            {facts && (
              <p>
                Work Experience ·{" "}
                {[facts.context, facts.contribution, facts.outcome]
                  .filter(Boolean)
                  .join(" ")}
              </p>
            )}
            <p>{row.recommendation}</p>
          </article>
        );
      })}
    </>
  );
}

function Tailor({
  checks,
  stories,
  input,
  save,
}: {
  checks: Check[];
  stories: ReturnType<typeof confirmedStories>;
  input: FitRequest;
  save: (edits: Map<number, string>, retainEvidence: number[]) => Promise<void>;
}) {
  const { evidence } = input.task;
  const [edits, setEdits] = useState(() => {
    const seen = new Set<number>();
    return checks.flatMap(({ experience, resume, requirement }) => {
      const i = experience >= 0 ? experience : resume;
      if (i < 0 || seen.has(i)) return [];
      seen.add(i);
      const { contribution, outcome } = evidence[i];
      return [
        {
          i,
          requirement,
          selected: false,
          wording: [contribution, outcome].filter(Boolean).join(" "),
        },
      ];
    });
  });
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const selected = new Map(
    edits.filter((e) => e.selected).map((e) => [e.i, e.wording.trim()]),
  );
  const retain = evidence.flatMap((story, i) =>
    !selected.has(i) && !supportedNumbers(story) ? [i] : [],
  );
  const retention = retain.map(i => {
    const confirmation = stories[i].confirmation;
    return confirmation && "metrics" in confirmation ? "restored metrics" : "confirmed answers";
  });
  const evidenceTypes = [...new Set(retention)].join(" and ");
  const [consent, setConsent] = useState<number[]>([]);
  const confirmed = retain.every(i => consent.includes(i));
  const tooLarge =
    selected.size > 0 &&
    !fitRequest.safeParse({
      ...input,
      task: {
        ...input.task,
        evidence: evidence.map((story, i) => ({
          ...story,
          wording: selected.get(i) ?? story.wording,
        })),
      },
    }).success;
  if (!edits.length) return <p>No related verified stories to tailor.</p>;
  return (
    <section className="section">
      <h2>Suggested wording</h2>
      <p>
        Start with confirmed facts. Edit and confirm each change for a separate
        copy. Your original and draft stay unchanged. The copy keeps the
        original text in this browser when available. Restored resumes keep
        only saved source blocks. The uploaded file is never copied.
      </p>
      {edits.map((edit) => {
        const { i, wording } = edit;
        const story = evidence[i];
        const valid =
          wording.length <= fitFieldLimit &&
          !!wording.trim() &&
          wording.trim() !== story.wording.trim() &&
          supportedNumbers({ ...story, wording });
        function change(patch: Partial<typeof edit>) {
          setEdits(edits.map((e) => (e === edit ? { ...e, ...patch } : e)));
        }
        return (
          <div key={i}>
            <strong>{edit.requirement}</strong>
            <p>Current wording · {story.wording}</p>
            <p>
              Confirmed facts ·{" "}
              {[story.context, story.contribution, story.outcome]
                .filter(Boolean)
                .join(" ")}
            </p>
            <label>
              Proposed wording
              <textarea
                rows={3}
                disabled={saving}
                value={wording}
                maxLength={fitFieldLimit}
                onChange={(e) =>
                  change({ wording: e.target.value, selected: false })
                }
              />
            </label>
            {!valid && (
              <small>
                {wording.length > fitFieldLimit
                  ? `Shorten this wording to ${fitFieldLimit} characters or fewer.`
                  : "Enter different wording using only verified numbers."}
              </small>
            )}
            <label className="choice">
              <input
                type="checkbox"
                checked={edit.selected}
                disabled={!valid || saving}
                onChange={(e) => change({ selected: e.target.checked })}
              />
              I verified this change. Include it.
            </label>
          </div>
        );
      })}
      {retain.length > 0 && (
        <div>
          <p>These unchanged stories need the following evidence to stay approved.</p>
          <ul>{retain.map((i, index) => (
            <li key={i}>{evidence[i].wording} ({retention[index]})</li>
          ))}</ul>
          <label className="choice">
            <input type="checkbox" disabled={saving} checked={confirmed}
              onChange={e => setConsent(e.target.checked ? retain : [])} />
            Keep these {evidenceTypes} in the private tailored copy.
          </label>
        </div>
      )}
      {tooLarge && (
        <p role="alert">
          These changes exceed the recheck limit. Shorten the wording or
          include fewer changes.
        </p>
      )}
      {failed && (
        <p role="alert">
          Could not save. Check storage and the original version, then retry.
        </p>
      )}
      <button
        className="main"
        disabled={!selected.size || !confirmed || tooLarge || saving}
        onClick={async () => {
          setSaving(true);
          try {
            await save(selected, retain);
          } catch {
            setFailed(true);
            setSaving(false);
          }
        }}
      >
        Save tailored version
      </button>
    </section>
  );
}
