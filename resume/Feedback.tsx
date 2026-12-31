import { maskContacts, boundary } from "./rolePrivacy";
import { DefaultModel } from "../DefaultModel";
import { FollowProgress } from "./ScanFlow";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { profileLabel, type Receipt } from "../agents";
import {
  modelConsentKey,
  defaultModel,
  subscribeExternalPlan,
  type Workspace,
} from "../plan";
import { currentRevision, type Resume, type Story, type Change } from "./store";
import {
  completeReviewStory,
  completeRewriteFacts,
  isImportedStory,
  matchesSelection,
  type ReviewLink,
  type ReviewStory,
} from "./evaluation";
import { visibleStory, confirmedAnswers, supportedNumbers, storyFacts, type Confirmation } from "./protocol";
import { z } from "zod";
import { carryReport, checkEvent, validateChecks, checkRequest, type CheckRequest, type CheckRecord, type CheckTask } from "./checks";
import { checkSelection, relatedRecheck, relatedResult, rewriteCheck, type RelatedResult } from "./checkSelection";
import { privatePatterns, sharingFilter, workLine } from "./sharingFilter";
import { postResume, readResult, readEvents, terminal } from "./events";
import { compose, composeRefinement, currentBullet, composeSummary, rewriteMessage, rewriteRequest, type RewriteRequest } from "./rewrite";
import { activeDocument, rewriteFile, shareableRunbook } from "./documents";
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

export type RewriteSession = Pick<Session, "workspace" | "busy" | "setBusy" | "activeRef" | "record" | "change" | "ready">;

// The unresolved Summary finding belongs to the user to weigh before Apply.
export function RelatedSummary({ summary, unchecked, limited }: RelatedResult) {
  return <>
    {unchecked ? <p role="alert">Summary was not rechecked. {unchecked === "length"
      ? "This role and Summary are too long to check together."
      : "The reply had no verified Summary result."} Compare them yourself before applying.</p> :
      summary?.gap ? <div role="alert" className="related-summary">
        <strong>Summary needs attention</strong> · “{summary.gap.quote}”
        <p>{summary.gap.reason} {summary.gap.question}</p>
      </div> : summary && <small>Summary still matches this role.</small>}
    {limited && <small>Limited context. Some other roles or skills were too long to include.</small>}
  </>;
}

export async function runRewrite<T>(
  session: RewriteSession,
  input: RewriteRequest | CheckRequest,
  label: string,
  controller: AbortController,
  started: () => void,
  verify: (feedback: unknown, recheck: (input: CheckRequest) => Promise<CheckRecord[]>) => T | Promise<T>,
) {
  const { workspace, setBusy, activeRef, record, change } = session;
  const { signal } = controller;
  activeRef.current = controller;
  const unsubscribe = subscribeExternalPlan(() => {
    if (!workspace.isCurrent()) controller.abort();
  });
  setBusy(true);
  const receipts: (Receipt & {task: string})[] = [];
  function receipt(task: string) {
    const row: Receipt & {task: string} = {
      provider: input.provider, engine: input.engine, task,
      date: new Date().toISOString(), id: crypto.randomUUID(), usage: {}, outcome: "Failed",
    };
    receipts.push(row);
    return row;
  }
  async function check(revision = record.draft.revision) {
    if (!(await currentRevision(record, revision)) || !workspace.isCurrent()) throw Error();
    signal.throwIfAborted();
  }
  async function recheck(request: CheckRequest) {
    await check();
    if (receipts.length) receipts[0].outcome = "Completed";
    const row = receipt("Resume evaluation · " + label);
    const response = await postResume(request, signal);
    let end: z.infer<typeof terminal> | undefined;
    for await (const event of readEvents(response)) {
      if (end) throw Error();
      if (checkEvent.safeParse(event).success || z.strictObject({type: z.literal("started")}).safeParse(event).success) continue;
      end = terminal.parse(event);
    }
    if (!end) throw Error();
    row.usage = end.type === "complete" ? end.data.usage : end.usage;
    if (end.type !== "complete") throw Error();
    const result = validateChecks(request.task, end.data.feedback, true)?.records;
    if (result?.[0]?.itemId !== request.task.items[0].itemId) throw Error();
    row.outcome = "Completed";
    return result;
  }
  let saving = false;
  async function save() {
    saving = true;
    if (!(await change(d => d.receipts.push(...receipts)))) throw Error();
  }
  try {
    await check();
    if (input.task.kind === "evaluate") {
      const proposal = await verify(await recheck({...input, task:input.task}), recheck);
      await check();
      await save();
      await check(record.draft.revision + 1);
      return {proposal, requestId:receipts[0].id};
    }
    const row = receipt("Resume rewrite · " + label);
    const response = await postResume(input, signal);
    const data = await readResult(response, event => {
      if (event.type !== "started") throw Error();
      started();
    });
    row.usage = data.usage;
    const proposal = await verify(data.feedback, recheck);
    if (!proposal) throw Error();
    await check();
    row.outcome = "Completed";
    await save();
    await check(record.draft.revision + 1);
    return { proposal, requestId: receipts.at(-1)!.id };
  } catch (error) {
    if (!saving && receipts.length && (!("section" in input.task) || await currentRevision(record))) {
      if (signal.aborted) receipts.at(-1)!.outcome = "Canceled";
      await save();
    }
    throw error;
  } finally {
    unsubscribe();
    setBusy(false);
    activeRef.current = null;
  }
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
  const { workspace, busy, activeRef, record, ready } =
    session;
  const { plan } = workspace;
  const { link, excerpt, finding } = item;
  const { story } = row;
  const model = defaultModel(plan);
  const document = activeDocument(plan.documents, rewriteFile);
  const consent = JSON.stringify([modelConsentKey(plan, model), document]);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(consent);
  const [approved, setApproved] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [running, setRunning] = useState<"starting" | "drafting">();
  const [message, setMessage] = useState("");
  const [proposal, setProposal] = useState<ReturnType<typeof compose>>();
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), [proposal]);
  if (choice !== consent) {
    setChoice(consent);
    setReviewed(false);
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
        document,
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
    setReviewed(false);
    setProposal(undefined);
    setApproved(false);
    setMessage("");
  }
  async function send() {
    if (!input || "section" in input.task || !confirmed || activeRef.current || !ready) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setRunning("starting");
    setMessage("");
    const task = input.task;
    try {
      const result = await runRewrite(session, input,
        document.filename + " v" + document.version + " · " + link.rubric.version,
        controller, () => setRunning("drafting"), feedback => compose(task, feedback));
      setProposal(result.proposal);
    } catch {
      setMessage(
        signal.aborted
          ? "Canceled. Sent text cannot be recalled."
          : "No verified proposal. Check the facts, saved draft and connection, then retry.",
      );
    } finally {
      setRunning(undefined);
      request.current = null;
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
          <DefaultModel model={model} />
          {input && (
            <>
              <details>
                <summary>Review exact request</summary>
                <pre className="source" tabIndex={0}>
                  {rewriteMessage(input.task)}
                </pre>
              </details>
              <small>
                One call sends these story fields, quote, answer, pinned rubric and {document.filename} v{document.version}.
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

export function ReviewInterview({ session, task, itemId, question, advice }: {
  session: RewriteSession & {commitRewrite: (next: Resume["draft"], signal: AbortSignal) => Promise<boolean>};
  task: CheckTask;
  itemId: string;
  question: string;
  advice?: NonNullable<CheckRecord["review"]>["recommendations"][number];
}) {
  const { workspace, record, activeRef, busy, ready, commitRewrite } = session;
  const model = defaultModel(workspace.plan);
  const document = activeDocument(workspace.plan.documents, rewriteFile);
  const [answer, setAnswer] = useState("");
  const [open, setOpen] = useState(false);
  const [approved, setApproved] = useState(false);
  const [followUp, setFollowUp] = useState("");
  const [retry, setRetry] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const prompt = followUp || question;
  const [running, setRunning] = useState("");
  const [message, setMessage] = useState("");
  const [verified, setProposal] = useState<{wording: string; row: CheckRecord; related: RelatedResult; requestId: string; revision: number}>();
  const proposal = verified?.revision === record.draft.revision ? verified : undefined;
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    if (open && !running && !advice) field.current?.focus();
  }, [open,running,advice]);
  const storyId = advice?.evidence[0].storyId ?? undefined;
  const destination = { provider: model?.provider, engine: model?.engine };
  const validationRequest = (task: CheckTask) => ({ ...destination, task });
  const draftRequest = (evaluation: CheckTask) => ({
    ...destination,
    task: advice ? {kind:"resumeRewrite", section:"story", evaluation, document, recommendation:advice, answer:answer.trim()} :
      { kind: "resumeRewrite", section: "summary", evaluation, document, question: prompt, answer: answer.trim() },
  });
  const evaluation = rewriteCheck(task, itemId, draftRequest, storyId);
  const company = storyId ? record.draft.companies.find(c => c.roles.some(r => r.id === itemId)) : undefined;
  const role = company?.roles.find(r => r.id === itemId);
  const story = storyId ? role?.stories.find(s => s.id === storyId) : undefined;
  const complete = useMemo(() => story && role && company &&
    completeReviewStory(story, role, company.employer, record.source.text),
    [story, role, company, record.source.text]);
  if (!evaluation || !model) return advice ? <small className="check-result">Check this story and evaluate again to refresh its evidence.</small> : null;
  const [item] = evaluation.items;
  if (advice && !complete) return <small className="check-result">
    The full source passage could not be verified. Check <a href={"#story-" + storyId}>this story</a> against the original. Restore the complete bullet and evaluate again, or edit it manually.
  </small>;
  const original = storyId ? currentBullet(item.stories!.find(s => s.storyId === storyId)!.fields) : item.fields[0].text;
  if (story && visibleStory(story, itemId) !== original) return null;
  const profile = privatePatterns(record.draft.template);
  const filter = sharingFilter(record.draft.template);
  const shareable = (value:string) => !value.includes(boundary) && maskContacts(value, profile) === value;
  const safe = (value: string) => filter(value, workLine) && shareable(value);
  const input = open && safe(answer) && (advice || [document, task.document].every(doc => shareableRunbook(doc, shareable))) && rewriteRequest.safeParse(draftRequest(evaluation)).data;
  const label = document.filename + " v" + document.version + " · " +
    task.document.filename + " v" + task.document.version;
  function close() {
    setProposal(undefined);
    setApproved(false);
    setOpen(false);
    setFollowUp("");
    setRetry(false);
    setMessage("");
    setAnswer("");
  }
  async function send() {
    if (!input || !("section" in input.task) || input.task.section === "role" || (advice && !approved) || !ready || activeRef.current || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setRunning("Drafting");
    setRetry(false);
    setMessage("");
    const rewrite = input.task;
    try {
      const {proposal: result, requestId} = await runRewrite(session, input, label, controller,
        () => setRunning("Drafting"), async (feedback, recheck) => {
          const draft = rewrite.section === "story" ? composeRefinement(rewrite, feedback) : composeSummary(rewrite, feedback);
          if (!draft) throw Error();
          if (draft.question) {
            return {question:draft.question};
          }
          if (!draft.wording) throw Error();
          if (story) {
            const wording = draft.wording;
            if (!supportedNumbers({...story, wording, confirmation:{
              wording, answer:rewrite.answer, previousAnswers:confirmedAnswers(story),
            }})) throw Error();
          }
          setRunning("Checking " + (item.section === "summary" ? "professional positioning" : "role context"));
          const edited = rewriteCheck(task, itemId, validationRequest, storyId, draft.wording);
          if (!edited) throw Error();
          const related = relatedRecheck(checkSelection(record.draft, true, task.document), edited, storyId ? [storyId] : [], validationRequest);
          const validation = checkRequest.parse(validationRequest(related.check));
          if (new Blob([JSON.stringify(validation)]).size > 65536) throw Error();
          const [row, summary] = await recheck(validation);
          const remaining = row.review?.recommendations.find(r => r.evidence.some(e => e.storyId === storyId));
          // A sibling can still need work. In a mixed result require an
          // explicit keep for this story before making Apply available.
          if (row.state === "pass" || remaining?.action === "keep") return {wording: draft.wording, row, related: relatedResult(related, summary)};
          if (storyId) return {question: remaining?.question ?? remaining?.reason ??
            "This role still has gaps and the selected story was not verified."};
          const followUp = row.gap?.question;
          if (!followUp) throw Error();
          return {question:followUp};
        });
      if (result.wording) setProposal({wording: result.wording, row: result.row, related: result.related, requestId, revision: record.draft.revision + 1});
      else if (story) setMessage(result.question || question);
      else setFollowUp(result.question || question);
    } catch {
      setRetry(true);
      setMessage(controller.signal.aborted ? "Canceled. Sent text cannot be recalled." :
        "No verified proposal. Check the facts and connection, then retry.");
    } finally {
      setApproved(false);
      request.current = null;
      setRunning("");
    }
  }
  async function apply() {
    if (!ready || busy || !proposal || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    try {
      if (proposal.revision !== record.draft.revision || !await currentRevision(record) ||
        !workspace.isCurrent() || controller.signal.aborted) throw Error();
      const d = structuredClone(record.draft);
      const prior = d.evaluation!;
      if (storyId) {
        const target = d.companies.flatMap(c => c.roles).find(r => r.id === itemId)?.stories.find(s => s.id === storyId);
        if (!target) throw Error();
        const previousAnswers = confirmedAnswers(target);
        target.wording = proposal.wording;
        target.confirmation = {roleId:itemId, wording:target.wording, answer:answer.trim(), previousAnswers};
        if (target.detected) target.detected = false;
        target.approved = false;
        if (!supportedNumbers(target)) throw Error();
      } else d.template.summary = proposal.wording;
      const {task: next, missingContributions} = checkSelection(d, true, task.document);
      (d.earlierEvaluations ??= []).push(prior);
      // A role change affects its stories' context and the career overview.
      // Never transfer a pass to changed evidence.
      const sameRules = prior.version === task.version && JSON.stringify(prior.document) === JSON.stringify(task.document);
      const records = sameRules
        ? prior.records.filter(r => r.itemId !== itemId && r.roleId !== itemId && r.itemId !== "summary")
        : [];
      if (JSON.stringify(rewriteCheck(next, itemId, validationRequest, storyId)) !== JSON.stringify(rewriteCheck(task, itemId, validationRequest, storyId, proposal.wording))) throw Error();
      const { summary, unchecked } = proposal.related;
      records.push(proposal.row, ...(summary ? [summary] : []));
      d.evaluation = {
        requestId: proposal.requestId, revision: d.revision, snapshot: JSON.stringify(next),
        rewriteDocument: document,
        validatedRewrite: proposal.row.state === "pass" ? {itemId, storyId, document} : undefined,
        records, report: sameRules ? carryReport(prior.report, task, next) : undefined, summary: true,
        guideId: next.guideId, version: next.version, rubric: next.rubric, document: next.document,
        status: !missingContributions.size && !unchecked && records.length === next.items.length ? "complete" : "partial",
      };
      if (item.section === "role" && d.baseline) d.baseline.changed = true;
      if (!await commitRewrite(d, controller.signal)) throw Error();
      close();
    } catch {
      setMessage("Draft or connection changed. Reopen and check again.");
      setProposal(undefined);
    } finally {
      request.current = null;
    }
  }
  if (!open) return <button disabled={!ready}
    aria-label={story ? "Help me rewrite Story " + (role!.stories.indexOf(story) + 1) : undefined}
    onClick={() => setOpen(true)}>{story ? "Help me rewrite" :
      "Guide me through this summary"}</button>;
  if (!story) return <div className="summary-rewrite focused-guide">
    {message && <p role="status">{message}</p>}
    {running ? <div className="actions">
      <p role="status">{running}…</p>
      <button onClick={()=>request.current?.abort()}>Stop</button>
    </div> : proposal ? <>
      <strong>Proposed wording</strong>
      <div className="role-diff"><del>{original}</del><ins>{proposal.wording}</ins></div>
      <RelatedSummary {...proposal.related} />
      <div className="actions">
        <button className="main" disabled={!ready} onClick={apply}>Apply to working draft</button>
        <button onClick={()=>setProposal(undefined)}>Edit answer</button>
        <button onClick={close}>Cancel</button>
      </div>
    </> : <>
      <blockquote>{original}</blockquote>
      <label>{prompt}
        <textarea ref={field} rows={3} maxLength={1500} value={answer} onChange={e=>{
          setAnswer(e.target.value);setRetry(false);setMessage("");
        }}/>
      </label>
      <small>Use a complete sentence. Keep any qualifications.</small>
      {answer.trim() && !input && <p role="alert">Check the length and remove private details from your answer or rules.</p>}
      <small>Send this summary, your answer, rules, career evidence and skills to {profileLabel(model.provider,model.profileName)} for drafting and checking. Profile stays local. Other evaluated text may contain personal details. Up to two calls may incur charges.</small>
      <div className="actions">
        <button className="main" disabled={!ready || !input} onClick={send}>{retry ? "Retry" : "Confirm and continue"}</button>
        <button onClick={close}>Cancel</button>
        <details><summary>Details</summary><small>{model.engine} · {label}</small>
          {input && <pre className="source" tabIndex={0}>{rewriteMessage(input.task)}</pre>}
        </details>
      </div>
    </>}
  </div>;
  return <div className="summary-rewrite">
    {!running && !proposal && JSON.stringify(record.draft.evaluation?.document) !== JSON.stringify(task.document) &&
      <small>This earlier finding will be checked against {task.document.filename} v{task.document.version}.</small>}
    {message && <p role="status">{message}</p>}
    {running ? <>
      <p role="status">{running} · {label}</p>
      <button onClick={() => request.current?.abort()}>Cancel rewrite</button>
    </> : proposal ? <>
      <strong>Current wording</strong><p>{original}</p>
      <strong>Proposed wording</strong><p>{proposal.wording}</p>
      <small>Checked against {label}</small>
      <RelatedSummary {...proposal.related} />
      <div className="actions">
        <button className="main" disabled={!ready} onClick={apply}>{proposal.related.unchecked || proposal.related.summary?.gap ? "Apply anyway" : "Apply to working draft"}</button>
        <button onClick={close}>Dismiss proposal</button>
      </div>
    </> : <>
      <strong>Current wording</strong><p>{original}</p>
      <label>{advice?.question ? "Your answer" : question}
        <textarea aria-label={advice?.question ? "Your answer · " + question : undefined}
          rows={3} maxLength={1500} value={answer} onChange={e => {setAnswer(e.target.value); setApproved(false);}} />
      </label>
      <small>Add a complete, verifiable sentence. Include any qualifications that still apply.</small>
      <DefaultModel model={model} />
      {input ? <>
        <details><summary>Review exact request</summary>
          <pre className="source" tabIndex={0}>{rewriteMessage(input.task)}</pre>
        </details>
        <small>Up to two calls send this recommendation, confirmed answer, this role’s evidence and {label}. The second checks the proposed text with the same evidence, plus Summary with other roles and skills when the resume has one. Profile stays local. Other evaluated text may contain personal details. Usage may incur charges.</small>
        <label className="choice"><input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} />
          I confirm these facts and reviewed the selected evidence, including the original story and its qualifications</label>
      </> : answer.trim() && <p role="alert">Remove private details or shorten the evidence before sharing.</p>}
      <div className="actions">
        <button disabled={!ready || !approved || !input} onClick={send}>Approve and draft rewrite</button>
        <button onClick={close}>Cancel</button>
      </div>
    </>}
  </div>;
}
