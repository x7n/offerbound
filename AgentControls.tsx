import { useEffect, useRef, useState } from "react";
import { normalizeName } from "./NameLookup";
import { matches } from "./postings";
import {
  failedResult,
  ids,
  profileLabel,
  providers,
  result,
  type AgentRequest,
  type Assessment,
  type Receipt,
  type Provider,
  type Profile,
} from "./agents";
import {
  matchesProfile,
  readWorkspace,
  receiptIdentity,
  testedModels,
  type Plan,
  type usePlan,
  type Workspace,
} from "./plan";

type Pending =
  | { assessment: Assessment; attemptId: string }
  | {
      test: Receipt;
      connect?: Profile;
      previousSuccess?: string;
      previousIds: string[];
    };

function canAdd(profiles: Profile[], candidate: Profile) {
  return !profiles.some(
    (p) => p.id === candidate.id || matches(p.name, candidate.name),
  );
}

function lastSuccessfulTest(plan: Plan, provider: Provider) {
  return plan.tests.find(
    (test) => test.provider === provider && test.outcome === "Completed",
  );
}

// Reuse the provider ID so legacy receipts still identify the original shortcut.
export function profilesFor(plan: Plan): Profile[] {
  return plan.connections.flatMap((provider) => {
    const saved = plan.profiles?.filter((p) => p.provider === provider);
    if (saved?.length) return saved;
    const { name, engines } = providers[provider];
    const last = lastSuccessfulTest(plan, provider);
    return [
      { id: provider, name, provider, engine: last?.engine ?? engines[0] },
    ];
  });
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
      setMessage(
        "Could not read the plan. Check browser storage and retry saving.",
      );
      return;
    }
    const { plan, save } = target;
    const next: Plan = { ...plan };
    if ("assessment" in entry) {
      const attempt = plan.attempts.find((a) => a.id === entry.attemptId);
      if (!attempt) {
        setMessage(
          "The original attempt is missing. This result is still unsaved.",
        );
        return;
      }
      next.attempts = plan.attempts.map((a) =>
        a === attempt
          ? { ...a, assessments: [entry.assessment, ...a.assessments] }
          : a,
      );
    } else {
      next.tests = [entry.test, ...plan.tests];
      const { connect, previousSuccess, previousIds } = entry;
      const profiles = profilesFor(plan);
      if (
        connect &&
        (previousIds.length
          ? profiles.some((p) => previousIds.includes(p.id))
          : lastSuccessfulTest(plan, connect.provider)?.id === previousSuccess) &&
        canAdd(profiles, connect)
      ) {
        next.profiles = [...profiles, connect];
        if (!plan.connections.includes(connect.provider))
          next.connections = [...plan.connections, connect.provider];
      }
    }
    if (!save(next)) {
      setPending(entry);
      return;
    }
    setPending(undefined);
    if (pending) setMessage("Receipt saved.");
    if ("assessment" in entry) {
      if (entry.assessment.feedback) setMessage("Assessment saved.");
    } else if (entry.test.outcome === "Completed") {
      const name =
        entry.test.profileName ?? providers[entry.test.provider].name;
      setMessage(
        profilesFor(next).some(
          (p) => p.id === receiptIdentity(entry.test) && p.name === name,
        )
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
        {profileLabel(entry.provider, entry.profileName)} · Requested {entry.engine} ·{" "}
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
  return (
    feedback && (
      <>
        <h2>Agent feedback</h2>
        <p>{feedback.finding}</p>
        <strong>Next exercise</strong>
        <p>{feedback.exercise}</p>
      </>
    )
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
  const profiles = profilesFor(plan);
  const models = testedModels(plan);
  const busy = !!agent.running || !!agent.pending;
  function update(next: Plan, message: string) {
    onManage?.();
    agent.setMessage(
      save(next)
        ? message
        : "Could not save. Check browser storage and try again.",
    );
  }
  async function test(profile: Profile, add: boolean) {
    onManage?.();
    const { id, provider, engine, name } = profile;
    if (add && !canAdd(profiles, profile)) {
      agent.setMessage("Choose a different name for this connection.");
      return;
    }
    const run = await agent.send({ provider, engine });
    if (!run) return;
    agent.store({
      test: { ...run.receipt, profileId: id, profileName: name },
      connect: add && run.feedback ? profile : undefined,
      previousSuccess: lastSuccessfulTest(plan, provider)?.id,
      previousIds: profiles
        .filter((p) => p.provider === provider)
        .map((p) => p.id),
    });
  }
  return (
    <>
      <p>
        Each provider uses its current CLI login on this Mac. Names are local
        shortcuts for engines. Connecting or testing sends a sample about
        pausing a rollout and may use your plan allowance.
      </p>
      {profiles.map((profile) => {
        const { id, name, provider, engine } = profile;
        const last = plan.tests.find((t) => receiptIdentity(t) === id);
        const supported = providers[provider].engines.includes(engine);
        const remaining = profiles.filter((p) => p.id !== id);
        const isDefault = plan.defaultProfile === id;
        const eligible = models.some((test) => matchesProfile(test, profile));
        return (
          <section key={id} className="connection" aria-label={name}>
            <div>
              <strong>{name}</strong>
              {isDefault && <span className="caption"> · Default</span>}
              <small>
                {providers[provider].name} · {engine}
              </small>
              {!supported && (
                <small>
                  Engine unavailable. Choose another for assessment.
                </small>
              )}
              <small>
                {last
                  ? `Last test · ${last.engine} · ${last.outcome}`
                  : "Saved · No test recorded"}
              </small>
            </div>
            <div className="actions">
              <button
                type="button"
                disabled={busy || !supported}
                onClick={() => test(profile, false)}
              >
                Test {name}
              </button>
              <button
                type="button"
                className="quiet"
                disabled={busy || (!isDefault && !eligible)}
                onClick={() =>
                  update(
                    {
                      ...plan,
                      profiles,
                      defaultProfile: isDefault ? undefined : id,
                    },
                    isDefault
                      ? "Default cleared."
                      : name + " selected for new assessments.",
                  )
                }
              >
                {isDefault ? "Clear default" : "Set as default"}
              </button>
              <button
                type="button"
                className="quiet"
                disabled={!!agent.running}
                onClick={() =>
                  update(
                    {
                      ...plan,
                      profiles: remaining,
                      connections: plan.connections.filter((c) =>
                        remaining.some((p) => p.provider === c),
                      ),
                      defaultProfile: isDefault
                        ? undefined
                        : plan.defaultProfile,
                    },
                    name + " removed. History and CLI login kept.",
                  )
                }
              >
                Remove {name}
              </button>
            </div>
          </section>
        );
      })}
      <div className="grid">
        {ids.map((id) => {
          const connected = plan.connections.includes(id);
          const add = (
            <AddConnection
              profiles={profiles}
              provider={id}
              busy={busy}
              connected={connected}
              test={test}
              last={plan.tests.find((t) => t.provider === id)}
            />
          );
          return connected ? (
            <details key={id}>
              <summary>Add another {providers[id].name}</summary>
              {add}
            </details>
          ) : (
            <div key={id}>{add}</div>
          );
        })}
      </div>
      <small className="disconnect-note">
        Removing the last connection for a provider disconnects it here. History
        and CLI logins stay intact.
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

function AddConnection({
  profiles,
  provider,
  connected,
  busy,
  test,
  last,
}: {
  profiles: Profile[];
  provider: Provider;
  connected: boolean;
  busy: boolean;
  test: (profile: Profile, add: boolean) => void;
  last?: Receipt;
}) {
  const { name, engines } = providers[provider];
  const [label, setLabel] = useState(connected ? "" : name);
  const [submitted, setSubmitted] = useState<string>();
  // Only saving this draft should reset it, including a successful retry.
  if (submitted && profiles.some((p) => p.id === submitted)) {
    setSubmitted(undefined);
    setLabel("");
  }
  const profileName = normalizeName(label);
  const [engine, setEngine] = useState(
    last && engines.includes(last.engine) ? last.engine : engines[0],
  );
  return (
    <div className="add-agent">
      <strong>{name}</strong>
      {!connected && last && (
        <small>
          Last test · {last.engine} · {last.outcome}
        </small>
      )}
      <label>
        {name} name
        <input
          value={label}
          maxLength={48}
          disabled={busy}
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      <label>
        {name} test model
        <select
          value={engine}
          disabled={busy}
          onChange={(e) => setEngine(e.target.value)}
        >
          {engines.map((model) => (
            <option key={model}>{model}</option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={busy || !profileName}
        onClick={() => {
          const id = crypto.randomUUID();
          setSubmitted(id);
          test({ id, name: profileName, provider, engine }, true);
        }}
      >
        Connect {name}
      </button>
    </div>
  );
}
