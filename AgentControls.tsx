import { useEffect, useRef, useState } from "react";
import {
  failedResult,
  ids,
  providers,
  result,
  type AgentRequest,
  type Assessment,
  type Receipt,
  type Provider,
} from "./agents";
import { readWorkspace, type Plan, type usePlan, type Workspace } from "./plan";

type Pending =
  | { assessment: Assessment; attemptId: string }
  | { test: Receipt; connect: boolean; previousSuccess?: string };

function lastSuccessfulTest(plan: Plan, provider: Provider) {
  return plan.tests.find(
    (test) => test.provider === provider && test.outcome === "Completed",
  )?.id;
}

export function useAgent(workspace: ReturnType<typeof usePlan>) {
  const [pending, setPending] = useState<Pending>();
  const current = useRef<AbortController | null>(null);
  const [running, setRunning] = useState<{
    task: "test" | "assessment";
    label: string;
  }>();
  const [message, setMessage] = useState("");
  function store(entry: Pending) {
    const target = pending ? readWorkspace() : workspace;
    if (!target || typeof target === "string") {
      setMessage("Could not read the plan. Check browser storage and retry saving.");
      return;
    }
    const { plan, save } = target;
    const next: Plan = { ...plan };
    if ("assessment" in entry) {
      const attempt = plan.attempts.find((a) => a.id === entry.attemptId);
      if (!attempt) {
        setMessage("The original attempt is missing. This result is still unsaved.");
        return;
      }
      next.attempts = plan.attempts.map((a) =>
        a === attempt
          ? { ...a, assessments: [entry.assessment, ...a.assessments] }
          : a,
      );
    } else {
      next.tests = [entry.test, ...plan.tests];
      const id = entry.test.provider;
      if (
        entry.connect &&
        !plan.connections.includes(id) &&
        lastSuccessfulTest(plan, id) === entry.previousSuccess
      )
        next.connections = [...plan.connections, id];
    }
    if (!save(next)) {
      setPending(entry);
      return;
    }
    setPending(undefined);
    if (pending) setMessage("Receipt saved.");
    if ("assessment" in entry) {
      if (entry.assessment.feedback)
        setMessage("Assessment saved.");
    } else if (entry.test.outcome === "Completed") {
      const name = providers[entry.test.provider].name;
      setMessage(
        next.connections.includes(entry.test.provider)
          ? name + " test passed."
          : name + " remains disconnected. Successful test receipt saved.",
      );
    }
  }
  function cancel() {
    current.current?.abort();
  }
  useEffect(() => cancel, []);
  async function send(input: AgentRequest) {
    if (current.current || pending) return;
    if (typeof workspace === "string" || !workspace.isCurrent()) {
      setMessage("Nothing sent. Check your saved plan and try again.");
      return;
    }
    const controller = new AbortController();
    current.current = controller;
    const { provider, engine } = input;
    setRunning({
      task: input.evidence ? "assessment" : "test",
      label: providers[provider].name + " · " + engine,
    });
    setMessage("");
    const base = {
      id: crypto.randomUUID(),
      date: new Date().toISOString(),
      provider,
      engine,
    };
    let usage: Receipt["usage"] = {};
    try {
      if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
        throw Error();
      const response = await fetch("/local-assessment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: controller.signal,
        redirect: "error",
        credentials: "omit",
      });
      if (response.status === 502)
        usage = failedResult.parse(await response.json()).usage;
      if (!response.ok) throw Error();
      const data = result.parse(await response.json());
      controller.signal.throwIfAborted();
      return {
        receipt: { ...base, usage: data.usage, outcome: "Completed" as const },
        feedback: data.feedback,
      };
    } catch {
      const canceled = controller.signal.aborted;
      setMessage(
        canceled
          ? "Canceled. Already sent text cannot be recalled."
          : "Request failed. Check the local server, CLI login and engine access, then retry or continue manually.",
      );
      return {
        receipt: {
          ...base,
          usage,
          outcome: canceled ? ("Canceled" as const) : ("Failed" as const),
        },
      };
    } finally {
      current.current = null;
      setRunning(undefined);
    }
  }
  return { running, cancel, send, message, setMessage, pending, store };
}

export function ReceiptView({ entry, task }: { entry: Receipt; task: string }) {
  const { input, output, cost, cacheRead, cacheWrite } = entry.usage;
  return (
    <div className="receipt">
      <strong>
        {task} · {entry.outcome}
      </strong>
      <small>
        {providers[entry.provider].name} · Requested {entry.engine} ·{" "}
        {new Date(entry.date).toLocaleString()} · {entry.id.slice(0, 8)}
      </small>
      <small>
        Input {input ?? "Unreported"} · Output {output ?? "Unreported"} tokens
        {(input === undefined) !== (output === undefined) && " (partial)"}
      </small>
      {(cacheRead !== undefined || cacheWrite !== undefined) && (
        <small>
          Cache read {cacheRead ?? "Unreported"} · Cache write{" "}
          {cacheWrite ?? "Unreported"}
        </small>
      )}
      <small>
        Cost {cost === undefined ? "Unreported" : "$" + cost} · Remaining usage
        unavailable
      </small>
    </div>
  );
}

export type Agent = ReturnType<typeof useAgent>;

export function Feedback({ feedback }: Pick<Assessment, "feedback">) {
  return feedback && (
    <>
      <h2>Agent feedback</h2>
      <p>{feedback.finding}</p>
      <strong>Next exercise</strong>
      <p>{feedback.exercise}</p>
    </>
  );
}

export function AgentStatus({
  agent,
  attemptId,
}: {
  agent: Agent;
  attemptId?: string;
}) {
  const { pending } = agent;
  return (
    <>
      {agent.running && (
        <button type="button" onClick={agent.cancel}>
          Cancel {agent.running.task} · {agent.running.label}
        </button>
      )}
      <p aria-live="polite">{agent.message}</p>
      {pending && (
        <section className="panel">
          <p role="alert">
            Unsaved result. Check browser storage and retry before closing or
            reloading this tab. Saving again will not contact the provider.
          </p>
          {"assessment" in pending ? (
            <>
              <ReceiptView entry={pending.assessment} task="Assessment" />
              {attemptId === pending.attemptId && (
                <Feedback feedback={pending.assessment.feedback} />
              )}
            </>
          ) : (
            <ReceiptView entry={pending.test} task="Connection test" />
          )}
          <button type="button" onClick={() => agent.store(pending)}>
            Retry saving
          </button>
        </section>
      )}
    </>
  );
}

export function Connections({
  plan,
  save,
  agent,
  onManage,
}: Pick<Workspace, "plan" | "save"> & { agent: Agent; onManage?: () => void }) {
  const [selected, setSelected] = useState<Partial<Record<Provider, string>>>(
    {},
  );
  return (
    <>
      <p>
        Use the account currently signed in to each CLI on this Mac. Connecting
        or testing sends a sample about pausing a rollout and may use your plan
        allowance.
      </p>
      <div className="grid">
        {ids.map((id) => {
          const connected = plan.connections.includes(id);
          const { name, engines } = providers[id];
          const engine = selected[id] ?? engines[0];
          const last = plan.tests.find((t) => t.provider === id);
          return (
            <section className="panel" key={id}>
              <h2>{name}</h2>
              <p>
                {connected ? "Saved connection" : "Not connected"}
                {last && (
                  <small>
                    Last test · {last.engine} · {last.outcome}
                  </small>
                )}
              </p>
              <label>
                {name} test model
                <select
                  value={engine}
                  disabled={!!agent.running}
                  onChange={(e) =>
                    setSelected({ ...selected, [id]: e.target.value })
                  }
                >
                  {engines.map((model) => (
                    <option key={model}>{model}</option>
                  ))}
                </select>
              </label>
              <div className="actions">
                <button
                  type="button"
                  disabled={!!agent.running || !!agent.pending}
                  onClick={async () => {
                    onManage?.();
                    const test = await agent.send({
                      provider: id,
                      engine,
                    });
                    if (!test) return;
                    agent.store({
                      test: test.receipt,
                      connect: !!test.feedback && !connected,
                      previousSuccess: lastSuccessfulTest(plan, id),
                    });
                  }}
                >
                  {connected ? "Test" : "Connect"} {name}
                </button>
                {connected && (
                  <button
                    type="button"
                    className="quiet"
                    disabled={!!agent.running}
                    onClick={() => {
                      onManage?.();
                      const removed = save({
                        ...plan,
                        connections: plan.connections.filter((c) => c !== id),
                      });
                      agent.setMessage(
                        removed
                          ? name + " removed. History and CLI login kept."
                          : "Could not remove connection.",
                      );
                    }}
                  >
                    Remove {name}
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <small>
        Removing a connection stops future sharing from this plan. Your CLI
        stays signed in.
      </small>
      {!!plan.tests.length && (
        <details>
          <summary>Connection test receipts</summary>
          {plan.tests.map((t) => (
            <ReceiptView key={t.id} entry={t} task="Connection test" />
          ))}
        </details>
      )}
    </>
  );
}
