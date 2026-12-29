import { FollowProgress } from "./ScanFlow";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import Link from "next/link";
import { providers, type Receipt } from "../agents";
import {
  modelConsentKey,
  testedModels,
  subscribeExternalPlan,
  type Workspace,
} from "../plan";
import { currentRevision, type Resume, type Story, type Change } from "./store";
import {
  completeRewriteFacts,
  isImportedStory,
  matchesSelection,
  type ReviewLink,
  type ReviewStory,
} from "./evaluation";
import { confirmedAnswers, storyFacts, type Confirmation } from "./protocol";
import { readResult } from "./events";
import { compose, rewriteInstructions, rewriteRequest } from "./rewrite";
import { criteria, sameRunbook, type Rubric } from "./rubric";

type Finding = {
  finding: string;
  excerpt: string;
  link: ReviewLink;
  requestId: string;
};
type Session = {
  record: Resume;
  rows: ReviewStory[];
  findings: Finding[];
  busy: boolean;
  setBusy: (busy: boolean) => void;
  activeRef: RefObject<AbortController | null>;
  workspace: Workspace;
  change: (edit: Parameters<Change>[0]) => Promise<boolean>;
  applyRewrite: (id: string, confirmation: Confirmation, signal: AbortSignal) => Promise<boolean>;
  answers: Record<string, string>;
  setAnswer: (id: string, answer: string) => void;
  book: Rubric;
  ready: boolean;
  stale: boolean;
  pending?: { ids: string[]; label: string; text?: string };
};
export const Evaluation = createContext<Session | undefined>(undefined);

function Evidence({ link, finding, excerpt }: Finding) {
  return (
    <>
      <small>
        {link.criterion} · {link.rubric.version} · Draft revision{" "}
        {link.revision}
      </small>
      <p>Feedback · {finding}</p>
      <q>{excerpt}</q>
    </>
  );
}

export function EarlierFinding({ item, answer }: { item: Finding; answer?: string }) {
  return (
    <details open={!!answer}>
      <summary>
        Earlier {item.link.criterion} finding · {item.link.rubric.version}
      </summary>
      <Evidence {...item} />
      {answer && (
        <label>
          Your answer
          <textarea readOnly rows={3} value={answer} />
        </label>
      )}
    </details>
  );
}

export function Feedback({ story }: { story: Story }) {
  const session = useContext(Evaluation);
  const row = session?.rows.find((r) => r.story === story);
  if (!session || !row) return null;
  const { findings, pending, book, answers } = session;
  const matches = findings.filter((f) => f.link.storyId === row.id);
  return (
    <>
      {pending?.ids.includes(row.id) && (
        <div className="section" role="status">
          <span className="orb3 mini" aria-hidden="true" />
          {pending.label} · {book.version}
          {pending.text && <p>Unverified preview · {pending.text}</p>}
        </div>
      )}
      {matches.map((item) => {
        const { link, requestId } = item;
        const current =
          !session.stale &&
          sameRunbook(link.rubric, book) &&
          matchesSelection(link, session.rows);
        return current ? (
          <div className="story-feedback" key={requestId}>
            <Evidence {...item} />
            <Interview
              session={session}
              answer={answers[requestId] ?? ""}
              setAnswer={(value) => session.setAnswer(requestId, value)}
              row={row}
              item={item}
            />
          </div>
        ) : (
          <EarlierFinding key={requestId} item={item} answer={answers[requestId]} />
        );
      })}
    </>
  );
}

function Interview({
  session,
  item,
  answer,
  setAnswer,
  row,
}: {
  session: Session;
  item: Finding;
  answer: string;
  setAnswer: (value: string) => void;
  row: ReviewStory;
}) {
  const { workspace, busy, setBusy, activeRef, record, change, ready } =
    session;
  const { plan } = workspace;
  const { link, excerpt, finding } = item;
  const { story } = row;
  const models = testedModels(plan, "scan");
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<string>();
  const [approved, setApproved] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [running, setRunning] = useState<"starting" | "drafting">();
  const [message, setMessage] = useState("");
  const [proposal, setProposal] = useState<ReturnType<typeof compose>>();
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), [proposal]);
  const model = models.find((m) => modelConsentKey(plan, m) === choice);
  if (choice && !model) {
    setChoice(undefined);
    setApproved(false);
    setProposal(undefined);
  }
  if (open && !completeRewriteFacts(story, record.source.text, row.sourceBlock))
    return (
      <div className="section">
        <p role="alert">
          {record.source.text
            ? "Check the original. Use complete source passages for the contribution, context and outcome, then rerun evaluation. If the original is incomplete, add a new story with facts you can verify."
            : "The full original is unavailable after restore. Check your original document and add a new story with complete facts you can verify."}
        </p>
        <button onClick={close}>Cancel</button>
      </div>
    );
  const previousAnswers = confirmedAnswers(story);
  const facts = storyFacts(story);
  const wording = story.wording.trim();
  const reviewWording = !previousAnswers.length && !!wording &&
    !facts.includes(wording) && wording !== facts.join(" ");
  const imported = isImportedStory(story, row.sourceBlock);
  const needsReview = reviewWording || imported;
  const confirmed = approved && (!needsReview || reviewed);
  const input =
    open &&
    model &&
    rewriteRequest.safeParse({
      provider: model.provider,
      engine: model.engine,
      task: {
        kind: "resumeRewrite",
        rubric: link.rubric,
        criterion: link.criterion,
        role: link.role,
        level: link.level,
        excerpt,
        answer: answer.trim(),
        previousAnswers: previousAnswers.length ? previousAnswers : undefined,
        contribution: story.contribution,
        outcome: story.outcome,
        context: story.context,
        wording: story.wording,
      },
    }).data;
  function close() {
    setOpen(false);
    setChoice(undefined);
    setReviewed(false);
    setProposal(undefined);
    setApproved(false);
    setMessage("");
  }
  async function send() {
    if (!input || !confirmed || activeRef.current || !ready) return;
    const controller = new AbortController();
    activeRef.current = request.current = controller;
    const { signal } = controller;
    const unsubscribe = subscribeExternalPlan(() => {
      if (!workspace.isCurrent()) controller.abort();
    });
    setRunning("starting");
    setBusy(true);
    setMessage("");
    const receipt: Receipt = {
      provider: input.provider,
      engine: input.engine,
      date: new Date().toISOString(),
      id: crypto.randomUUID(),
      usage: {},
      outcome: "Failed",
    };
    function saveReceipt() {
      return change((d) => d.receipts.push({ ...receipt, task: "Resume rewrite" }));
    }
    async function check(revision = record.draft.revision) {
      if (
        !(await currentRevision(record, revision)) ||
        !workspace.isCurrent()
      )
        throw Error();
      signal.throwIfAborted();
    }
    try {
      if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
        throw Error();
      await check();
      const response = await fetch("/local-resume", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
        },
        signal,
        redirect: "error",
        credentials: "omit",
        body: JSON.stringify(input),
      });
      if (!response.ok) throw Error();
      const data = await readResult(response, (event) => {
        if (event.type !== "started") throw Error();
        setRunning("drafting");
      });
      receipt.usage = data.usage;
      const result = compose(input.task, data.feedback);
      if (!result) throw Error();
      await check();
      receipt.outcome = "Completed";
      if (!(await saveReceipt())) throw Error();
      await check(record.draft.revision + 1);
      setProposal(result);
    } catch {
      if (receipt.outcome !== "Completed") {
        if (signal.aborted) receipt.outcome = "Canceled";
        await saveReceipt();
      }
      setMessage(
        signal.aborted
          ? "Canceled. Sent text cannot be recalled."
          : "No verified proposal. Check the facts, saved draft and connection, then retry.",
      );
    } finally {
      unsubscribe();
      setRunning(undefined);
      setBusy(false);
      request.current = activeRef.current = null;
    }
  }
  async function apply() {
    if (!ready || !proposal || !input || busy || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const applied = await session.applyRewrite(
      row.id, proposal.confirmation, controller.signal,
    );
    if (request.current === controller) request.current = null;
    if (applied) {
      setAnswer("");
      close();
    } else if (!controller.signal.aborted) {
      setMessage("Could not apply the rewrite. Check the draft, connection and storage.");
    }
  }
  if (!open)
    return (
      <button
        disabled={busy}
        onClick={() => setOpen(true)}
      >
        Help me rewrite
      </button>
    );
  return (
    <div className={running ? "section running" : "section"}>
      {message && <p role="status">{message}</p>}
      {running ? (
        <>
          <p role="status">
            <span className="orb3 mini" aria-hidden="true" />{" "}
            {running === "starting" ? "Starting rewrite" : "Drafting and checking"} against {link.rubric.version}
          </p>
          <FollowProgress label="rewrite" progress={running} />
          <button onClick={() => request.current?.abort()}>
            Cancel rewrite
          </button>
        </>
      ) : proposal ? (
        <>
          <strong>Current wording</strong>
          <p>{story.wording || story.contribution}</p>
          <strong>Proposed wording</strong>
          <p>{proposal.wording}</p>
          <small>Checked against {link.rubric.version}</small>
          {criteria.options.map((key) => (
            <p key={key}>
              <strong>{key}</strong> · {proposal.result.checks[key]}
            </p>
          ))}
          <button className="main" disabled={!ready || busy} onClick={apply}>
            Apply to working draft
          </button>
          <button onClick={close}>Dismiss proposal</button>
        </>
      ) : (
        <>
          {imported && (
            <p>
              Open <strong>Show original resume</strong> above to check the full import locally.
              Include any missing qualifications in your answer or correct the story before continuing.
            </p>
          )}
          {reviewWording && (
            <div>
              <strong>Current wording</strong>
              <p className="response">{story.wording}</p>
              <p>Include any qualifications that still apply in your answer. The rewrite will replace this wording.</p>
            </div>
          )}
          {previousAnswers.length > 0 && (
            <div>
              <strong>Earlier confirmed answers included in this request</strong>
              {previousAnswers.map((text, index) => <p key={index} className="response">{text}</p>)}
            </div>
          )}
          <label>
            {finding.endsWith("?")
              ? "Your answer about “" + excerpt + "”"
              : "For “" +
                excerpt +
                "”, " +
                (link.criterion === "Scope"
                  ? "what did you personally decide or own?"
                  : "what changed and how did you verify it?")}
            <textarea
              rows={3}
              maxLength={1500}
              value={answer}
              onChange={(e) => {
                setAnswer(e.target.value);
                setReviewed(false);
                setApproved(false);
              }}
            />
          </label>
          <small>
            Write a complete, verifiable sentence. Include only facts you can
            confirm.
          </small>
          {models.length ? (
            <label>
              Rewrite agent and model
              <select
                value={choice ?? ""}
                onChange={(e) => {
                  setChoice(e.target.value);
                  setApproved(false);
                }}
              >
                <option value="">Choose a tested model</option>
                {models.map((m) => (
                  <option key={m.id} value={modelConsentKey(plan, m)}>
                    {providers[m.provider].name} · {m.engine}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <Link href="/agents" target="_blank" rel="noopener">
              Connect or test an agent
            </Link>
          )}
          {input && (
            <>
              <details>
                <summary>Review exact request</summary>
                <pre className="source" tabIndex={0}>
                  {rewriteInstructions + "\n" + JSON.stringify(input.task)}
                </pre>
              </details>
              <small>
                One call sends these story fields, quote, answer and runbook.
                Profile stays local. Usage may incur charges.
              </small>
              {needsReview && (
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />
                  {imported && "I reviewed the original resume and confirm these facts are accurate on their own. "}
                  {reviewWording && "I reviewed the current wording and included all applicable qualifications in my answer."}
                </label>
              )}
              <label className="choice">
                <input
                  type="checkbox"
                  checked={approved}
                  onChange={(e) => setApproved(e.target.checked)}
                />
                I confirm these facts
              </label>
            </>
          )}
          {model && answer.trim() && !input && (
            <p role="alert">
              Check the story and shorten the selected evidence.
            </p>
          )}
          <button
            disabled={!input || !confirmed || busy || !ready}
            onClick={send}
          >
            Approve and draft rewrite
          </button>
          <button onClick={close}>Cancel</button>
        </>
      )}
    </div>
  );
}
