import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import {
  Connections,
  AgentStatus,
  ReceiptView,
  useAgent,
} from "../AgentControls";
import { providers, type Provider, type Assessment } from "../agents";
import { questions, type Workspace } from "../plan";

export default function Assess({ plan, save }: Workspace) {
  const router = useRouter();
  const attempt = plan.attempts.find((a) => a.id === router.query.id);
  const question = questions.find((q) => q.id === attempt?.question);
  const [draft, setAnswer] = useState<string>();
  const answer = draft ?? attempt?.response ?? "";
  const [assistance, setAssistance] = useState("Unspecified");
  const [provider, setProvider] = useState<Provider | "">("");
  const [engine, setEngine] = useState("");
  const [review, setReview] = useState(false);
  const agent = useAgent();
  const destination =
    provider && plan.connections.includes(provider) ? provider : "";
  if (!attempt || !question)
    return (
      <>
        <h1 tabIndex={-1}>Attempt unavailable</h1>
        <Link href="/">Today</Link>
      </>
    );
  const evidence = {
    question: attempt.prompt,
    answer,
    rubric: question.rubric,
  };
  async function submit() {
    if (!attempt || !destination || !review || !engine) return;
    setReview(false);
    const run = await agent.send({ provider: destination, engine, evidence });
    if (!run) return;
    const record: Assessment = {
      ...run.receipt,
      evidence,
      assistance,
      feedback: run.feedback,
      version: "1",
    };
    const attempts = plan.attempts.map((a) =>
      a.id === attempt.id
        ? { ...a, assessments: [record, ...a.assessments] }
        : a,
    );
    if (!save({ ...plan, attempts }))
      agent.setMessage(
        "Could not save this result. Check browser storage. Your draft is still here.",
      );
    else if (run.feedback)
      agent.setMessage("Assessment saved. Review the feedback below.");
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
              setReview(false);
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
              setReview(false);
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
            if (e.currentTarget.open) setReview(false);
          }}
        >
          <summary>Manage connections</summary>
          <Connections
            plan={plan}
            save={save}
            agent={agent}
            onRemove={(id) => {
              if (id === provider) {
                setProvider("");
                setEngine("");
                setReview(false);
              }
            }}
          />
        </details>
        {plan.connections.length > 0 && (
          <div className="grid">
            <label>
              Connection
              <select
                value={destination}
                disabled={!!agent.running}
                onChange={(e) => {
                  setProvider(e.target.value as Provider);
                  setEngine("");
                  setReview(false);
                }}
              >
                <option value="">Choose a connection</option>
                {plan.connections.map((p) => (
                  <option key={p} value={p}>
                    {providers[p].name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Engine
              <select
                value={destination ? engine : ""}
                disabled={!destination || !!agent.running}
                onChange={(e) => {
                  setEngine(e.target.value);
                  setReview(false);
                }}
              >
                <option value="">Choose an engine</option>
                {destination &&
                  providers[destination].engines.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
              </select>
            </label>
          </div>
        )}
        {answer.length > 8000 && (
          <p role="alert">Shorten the shared answer to 8,000 characters.</p>
        )}
        {agent.running ? null : review && destination ? (
          <section className="share">
            <h2>
              Share with {providers[destination].name} · {engine}
            </h2>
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
              <button className="quiet" onClick={() => setReview(false)}>
                Cancel sharing
              </button>
            </div>
          </section>
        ) : (
          <button
            disabled={
              !destination || !engine || !answer.trim() || answer.length > 8000
            }
            onClick={() => {
              agent.setMessage("");
              setReview(true);
            }}
          >
            Select answer and review sharing
          </button>
        )}
        <AgentStatus agent={agent} />
        <Link href="/">Return to Today</Link>
      </section>
      {attempt.assessments.map((a) => (
        <article className="panel run" key={a.id}>
          <ReceiptView entry={a} task="Assessment" />
          {a.feedback && (
            <>
              <h2>Agent feedback</h2>
              <p>{a.feedback.finding}</p>
              <strong>Next exercise</strong>
              <p>{a.feedback.exercise}</p>
            </>
          )}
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
                setReview(false);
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
