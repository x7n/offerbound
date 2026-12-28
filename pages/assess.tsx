import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import {
  Connections,
  profilesFor,
  Feedback,
  AgentStatus,
  ReceiptView,
  type Agent,
} from "../AgentControls";
import { profileLabel, providers, type Assessment } from "../agents";
import {
  matchesProfile,
  notifyPlanChange,
  questions,
  readWorkspace,
  subscribeExternalPlan,
  testedModels,
  type Workspace,
} from "../plan";

export default function Assess({
  plan,
  save,
  isCurrent,
  agent,
}: Workspace & { agent: Agent }) {
  const router = useRouter();
  const attempt = plan.attempts.find((a) => a.id === router.query.id);
  const question = questions.find((q) => q.id === attempt?.question);
  const [draft, setAnswer] = useState<string>();
  const answer = draft ?? attempt?.response ?? "";
  const [assistance, setAssistance] = useState("Unspecified");
  const saved = profilesFor(plan);
  // Preserve the original select values for the first connection per CLI.
  const profiles = saved.map((p) => ({
    ...p,
    value:
      saved.find((item) => item.provider === p.provider) === p
        ? p.provider
        : p.id,
  }));
  const [destination, setDestination] = useState<{ id: string; engine?: string }>({
    id: plan.defaultProfile ?? "",
  });
  const selected = profiles.find((p) => p.id === destination.id);
  const provider = selected?.provider;
  const engine = destination.engine ?? selected?.engine ?? "";
  const [review, setReview] = useState<Pick<Workspace, "isCurrent">>();
  const [stale, setStale] = useState(false);
  function clearDestination() {
    setDestination({ id: "" });
    setReview(undefined);
  }
  useEffect(() => subscribeExternalPlan(() => setReview(undefined)), []);
  const invalidDefault = selected && destination.engine === undefined &&
    (selected.id !== plan.defaultProfile ||
      !testedModels(plan).some((test) => matchesProfile(test, selected)));
  if (destination.id && (!selected || invalidDefault)) {
    clearDestination();
    return null;
  }
  if (!attempt || !question)
    return (
      <>
        <h1 tabIndex={-1}>Attempt unavailable</h1>
        <AgentStatus agent={agent} />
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
      else clearDestination();
      setStale(true);
      return;
    }
    const run = await agent.send({ provider, engine, evidence });
    if (!run) return;
    const record: Assessment = {
      ...run.receipt,
      profileId: selected?.id,
      profileName: selected?.name,
      evidence,
      assistance,
      feedback: run.feedback,
      version: question.version,
    };
    agent.store({ assessment: record, attemptId: attempt.id });
  }
  return (
    <>
      <span className="caption">Practice · {question.title}</span>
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
        <details
          open={!plan.connections.length}
          onToggle={(e) => {
            if (e.currentTarget.open) setReview(undefined);
          }}
        >
          <summary>Manage connections</summary>
          <Connections
            plan={plan}
            save={save}
            agent={agent}
            onManage={() => setReview(undefined)}
          />
        </details>
        {plan.connections.length > 0 && (
          <div className="grid">
            <label>
              Connection
              <select
                value={selected?.value ?? ""}
                disabled={!!agent.running}
                onChange={(e) => {
                  const next = profiles.find((p) => p.value === e.target.value);
                  setReview(undefined);
                  setStale(false);
                  setDestination({
                    id: next?.id ?? "",
                    engine: next && providers[next.provider].engines.includes(next.engine)
                      ? next.engine
                      : "",
                  });
                }}
              >
                <option value="">Choose a connection</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.value}>
                    {profileLabel(p.provider, p.name)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Engine
              <select
                value={engine}
                disabled={!provider || !!agent.running}
                onChange={(e) => {
                  setDestination({ ...destination, engine: e.target.value });
                  setReview(undefined);
                }}
              >
                <option value="">Choose an engine</option>
                {provider &&
                  providers[provider].engines.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
              </select>
            </label>
          </div>
        )}
        {answer.length > 8000 && (
          <p role="alert">Shorten the shared answer to 8,000 characters.</p>
        )}
        {agent.running || agent.pending ? null : review && provider ? (
          <section className="share">
            <h2>
              Share with {providers[provider].name} · {engine}
            </h2>
            <p>Connection · {selected?.name}</p>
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
        <AgentStatus agent={agent} attemptId={attempt.id} />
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
