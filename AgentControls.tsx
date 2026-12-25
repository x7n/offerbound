import { useEffect, useRef, useState } from "react";
import {
  ids,
  providers,
  result,
  type AgentRequest,
  type Receipt,
  type Provider,
} from "./agents";
import type { Workspace } from "./plan";

export function useAgent() {
  const current = useRef<AbortController | null>(null);
  const [running, setRunning] = useState<{
    task: "test" | "assessment";
    label: string;
  }>();
  const [message, setMessage] = useState("");
  function cancel() {
    current.current?.abort();
  }
  useEffect(() => cancel, []);
  async function send(input: AgentRequest) {
    if (current.current) return;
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
          usage: {},
          outcome: canceled ? ("Canceled" as const) : ("Failed" as const),
        },
      };
    } finally {
      current.current = null;
      setRunning(undefined);
    }
  }
  return { running, cancel, send, message, setMessage };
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

type Agent = ReturnType<typeof useAgent>;

export function AgentStatus({ agent }: { agent: Agent }) {
  return (
    <>
      {agent.running && (
        <button type="button" onClick={agent.cancel}>
          Cancel {agent.running.task} · {agent.running.label}
        </button>
      )}
      <p aria-live="polite">{agent.message}</p>
    </>
  );
}

export function Connections({
  plan,
  save,
  agent,
  onRemove,
}: Workspace & { agent: Agent; onRemove?: (id: Provider) => void }) {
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
                  disabled={!!agent.running}
                  onClick={async () => {
                    const test = await agent.send({
                      provider: id,
                      engine,
                    });
                    if (!test) return;
                    const connections =
                      test.feedback && !connected
                        ? [...plan.connections, id]
                        : plan.connections;
                    if (
                      !save({
                        ...plan,
                        connections,
                        tests: [test.receipt, ...plan.tests],
                      })
                    )
                      agent.setMessage(
                        "Could not save the connection test. Check browser storage.",
                      );
                    else if (test.feedback)
                      agent.setMessage(name + " test passed.");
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
                      const removed = save({
                        ...plan,
                        connections: plan.connections.filter((c) => c !== id),
                      });
                      if (removed) onRemove?.(id);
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
