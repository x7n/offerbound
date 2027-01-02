import { usePracticeContext } from "../floating/context";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import {
  Feedback,
  AgentStatus,
  ReceiptView,
  type Agent,
} from "../AgentControls";
import { DefaultModel } from "../DefaultModel";
import { providers, type Assessment } from "../agents";
import {
  defaultModel,
  notifyPlanChange,
  questions,
  readWorkspace,
  subscribeExternalPlan,
  type Workspace,
} from "../plan";

export default function Assess({
  plan,
  isCurrent,
  agent,
  showStatus,
}: Workspace & { agent: Agent; showStatus: boolean }) {
  const router = useRouter();
  const attempt = plan.attempts.find((a) => a.id === router.query.id);
  const question = questions.find((q) => q.id === attempt?.question);
  usePracticeContext(attempt?.company ?? undefined, attempt?.role,
    attempt && question ? { id: question.id, prompt: attempt.prompt } : undefined);
  const [draft, setAnswer] = useState<string>();
  const answer = draft ?? attempt?.response ?? "";
  const [assistance, setAssistance] = useState("Unspecified");
  const selected = defaultModel(plan);
  const provider = selected?.provider;
  const engine = selected?.engine;
  const [review, setReview] = useState<Pick<Workspace, "isCurrent">>();
  const [stale, setStale] = useState(false);
  useEffect(() => subscribeExternalPlan(() => setReview(undefined)), []);
  if (review && review.isCurrent !== isCurrent) setReview(undefined);
  if (!attempt || !question)
    return (
      <>
        <h1 tabIndex={-1}>Attempt unavailable</h1>
        {showStatus && <AgentStatus agent={agent} />}
        <Link href="/">Today</Link>
      </>
    );
  const evidence = {
    question: attempt.prompt,
    answer,
    rubric: question.rubric,
  };
  async function submit() {
    if (!attempt || !question || !provider || !review || !engine) return;
    setReview(undefined);
    if (!review.isCurrent()) {
      if (readWorkspace()) notifyPlanChange();
      setStale(true);
      return;
    }
    const run = await agent.send({ provider, engine, evidence });
    if (!run) return;
    const record: Assessment = {
      ...run.receipt,
      profileId: selected?.profileId,
      profileName: selected?.profileName,
      evidence,
      assistance,
      feedback: run.feedback,
      version: question.version,
    };
    agent.store({ assessment: record, attemptId: attempt.id });
  }
  return (
    <>
      <span className="caption">Question Bank · {question.title}</span>
      <h1 tabIndex={-1}>Assess this attempt</h1>
      <p>Your saved answer stays unchanged. Each run adds a separate review.</p>
      <section className="panel">
        <h2>Question</h2>
        <p>{attempt.prompt}</p>
        <label>
          Answer for assessment
          <textarea
            rows={5}
            value={answer}
            disabled={!!agent.running}
            onChange={(e) => {
              setReview(undefined);
              setAnswer(e.target.value);
            }}
          />
        </label>
        <label>
          Assistance before feedback (kept here)
          <select
            value={assistance}
            disabled={!!agent.running}
            onChange={(e) => {
              setReview(undefined);
              setAssistance(e.target.value);
            }}
          >
            {["Unspecified", "Independent", "With assistance"].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <DefaultModel model={selected} />
        {answer.length > 8000 && (
          <p role="alert">Shorten the shared answer to 8,000 characters.</p>
        )}
        {agent.running || agent.pending ? null : review && provider ? (
          <section className="share">
            <h2>
              Share with {providers[provider].name} · {engine}
            </h2>
            <p>Connection · {selected?.profileName}</p>
            <p>
              Only these three items go to the provider through your current CLI
              account. Usage may apply.
            </p>
            {Object.entries(evidence).map(([key, value]) => (
              <div key={key}>
                <strong>{key}</strong>
                <p className="response" dir="auto">
                  {value}
                </p>
              </div>
            ))}
            <div className="actions">
              <button onClick={submit}>Approve and send</button>
              <button className="quiet" onClick={() => setReview(undefined)}>
                Cancel sharing
              </button>
            </div>
          </section>
        ) : (
          <button
            disabled={
              !provider || !engine || !answer.trim() || answer.length > 8000
            }
            onClick={() => {
              agent.setMessage("");
              setStale(false);
              setReview({ isCurrent });
            }}
          >
            Select answer and review sharing
          </button>
        )}
        {stale && (
          <p role="alert">
            Nothing sent. Check your saved plan and review sharing again.
          </p>
        )}
        {showStatus && <AgentStatus agent={agent} attemptId={attempt.id} />}
        <Link href="/">Return to Today</Link>
      </section>
      {attempt.assessments.map((a) => (
        <article className="panel run" key={a.id}>
          <ReceiptView entry={a} task="Assessment" />
          <Feedback feedback={a.feedback} />
          <details>
            <summary>Submitted work · {a.assistance}</summary>
            <small>Prompt, competency and rubric v{a.version}</small>
            <p>{a.evidence.question}</p>
            <p className="response">{a.evidence.answer}</p>
            <p>{a.evidence.rubric}</p>
            <button
              disabled={!!agent.running}
              onClick={() => {
                setAnswer(a.evidence.answer);
                setAssistance(a.assistance);
                setReview(undefined);
                document.querySelector("textarea")?.focus();
              }}
            >
              Reuse answer
            </button>
          </details>
        </article>
      ))}
    </>
  );
}
