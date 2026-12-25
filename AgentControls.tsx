import { useEffect, useRef, useState } from "react";
import {
  ids,
  providers,
  result,
  type AgentRequest,
  type Receipt,
} from "./agents";
import type { Workspace } from "./plan";

export function useAgent() {
  const current = useRef<AbortController | null>(null);
  const [running, setRunning] = useState("");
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
    setRunning(providers[provider].name + " · " + engine);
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
      setRunning("");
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
        {providers[entry.provider].name} · {entry.engine} ·{" "}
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

export function Connections({ plan, save }: Workspace) {
  const agent = useAgent();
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
          return (
            <section className="panel" key={id}>
              <h2>{name}</h2>
              <p>
                {connected ? "Connected" : "Not connected"} ·{" "}
                {engines.join(" / ")}
              </p>
              <div className="actions">
                <button
                  type="button"
                  disabled={!!agent.running}
                  onClick={async () => {
                    const test = await agent.send({
                      provider: id,
                      engine: engines[0],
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
                      agent.setMessage(
                        save({
                          ...plan,
                          connections: plan.connections.filter((c) => c !== id),
                        })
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
      {agent.running && (
        <button type="button" onClick={agent.cancel}>
          Cancel test · {agent.running}
        </button>
      )}
      <p aria-live="polite">{agent.message}</p>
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
