import { Braces, Check } from "lucide-react";
import { UnsupportedAgents } from "./AgentCatalog";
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
  defaultModel,
  matchesProfile,
  newestFirst,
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
      confirm?: Profile;
      restoredRetest?: boolean;
      makeDefault?: boolean;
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
  const connections = new Set(plan.connections);
  const profiles = plan.profiles ?? [];
  const connected = [...connections].flatMap((provider) => {
    const saved = profiles.filter(p => p.provider === provider);
    if (saved.length) return saved;
    const { name, engines } = providers[provider];
    const last = lastSuccessfulTest(plan, provider);
    return [
      { id: provider, name, provider, engine: last?.engine ?? engines[0] },
    ];
  });
  return connected.concat(profiles.filter(p =>
    !connections.has(p.provider) && plan.unconfirmedProfiles?.includes(p.id),
  ));
}

export function useAgent(workspace: ReturnType<typeof usePlan>) {
  const [pending, setPending] = useState<Pending>();
  const current = useRef<AbortController | null>(null);
  const [running, setRunning] = useState<{
    task: "test" | "assessment";
    label: string;
  }>();
  const [message, setMessage] = useState("");
  async function store(entry: Pending) {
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
      next.tests = [entry.test, ...plan.tests].sort(newestFirst);
      if (entry.restoredRetest) next.localRetests = [...(plan.localRetests ?? []), entry.test.id];
      const { connect, confirm, previousSuccess, previousIds } = entry;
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
      if (confirm && next.unconfirmedProfiles?.includes(confirm.id) &&
          profiles.some(profile => profile.id === confirm.id && profile.provider === confirm.provider &&
            profile.engine === confirm.engine && profile.name === confirm.name)) {
        next.unconfirmedProfiles = next.unconfirmedProfiles.filter(id => id !== confirm.id);
        if (!next.connections.includes(confirm.provider)) next.connections = [...next.connections, confirm.provider];
      }
      // A retry may be saving into a different plan. Save the receipt only,
      // never overwrite a newer choice or revive a previously blocked default.
      if (entry.makeDefault && !pending && entry.test.outcome === "Completed") {
        next.profiles ??= profiles;
        const candidate = { ...next, defaultProfile: receiptIdentity(entry.test) };
        if (defaultModel(candidate)) next.defaultProfile = candidate.defaultProfile;
      } else if (!(next.defaultProfile && plan.unconfirmedProfiles?.includes(next.defaultProfile)) &&
          (!defaultModel(plan) || !defaultModel(next))) {
        next.defaultProfile = undefined;
      }
    }
    if (!await save(next)) {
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

type ModelOption = { provider: Provider; engine: string; value: string; profile?: Profile };

export function Connections({
  plan,
  save,
  agent,
}: Pick<Workspace, "plan" | "save"> & { agent: Agent }) {
  const profiles = profilesFor(plan);
  const models = testedModels(plan);
  const [saving, setSaving] = useState(false);
  const busy = saving || !!agent.running || !!agent.pending;
  async function update(next: Plan, message: string) {
    if (!defaultModel(next) && !(next.defaultProfile && next.unconfirmedProfiles?.includes(next.defaultProfile)))
      next.defaultProfile = undefined;
    setSaving(true);
    try {
      agent.setMessage(
        await save(next) ? message : "Could not save. Check browser storage and try again.",
      );
    } finally {
      setSaving(false);
    }
  }
  async function test(profile: Profile, add: boolean, makeDefault = false) {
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
      confirm: !add && run.feedback && plan.unconfirmedProfiles?.includes(id) ? profile : undefined,
      restoredRetest: !add && plan.unconfirmedProfiles?.includes(id),
      makeDefault,
      previousSuccess: lastSuccessfulTest(plan, provider)?.id,
      previousIds: profiles
        .filter((p) => p.provider === provider)
        .map((p) => p.id),
    });
  }
  const active = defaultModel(plan);
  const [choice, choose] = useState<{ plan: Plan; value: string }>();
  const picker = useRef<HTMLSelectElement>(null);
  function connect(provider: Provider, engine: string, label: string, makeDefault = false) {
    const profile = { id: crypto.randomUUID(), name: label, provider, engine };
    for (let n = 2; !canAdd(profiles, profile); n++) profile.name = label + " " + n;
    return test(profile, true, makeDefault);
  }
  const groups = ids.filter((id) => plan.connections.includes(id)).map((provider) => ({
    provider,
    options: providers[provider].engines.flatMap<ModelOption>((engine) => {
      const saved = profiles.filter((p) => p.provider === provider && p.engine === engine && !plan.unconfirmedProfiles?.includes(p.id));
      const pair = { provider, engine };
      if (!saved.length) return [{ ...pair, value: provider + "/" + engine, profile: undefined }];
      return saved.map((profile) => ({ ...pair, value: profile.id, profile }));
    }),
  }));
  const options = groups.flatMap((group) => group.options);
  const pending = choice?.plan === plan && options.find((option) => option.value === choice.value);
  function select(value: string) {
    const profile = options.find((option) => option.value === value)?.profile;
    if (value && (!profile || !models.some((receipt) => matchesProfile(receipt, profile)))) {
      choose({ plan, value });
      agent.setMessage("");
      return;
    }
    choose(undefined);
    update({ ...plan, profiles, defaultProfile: profile?.id },
      profile ? profile.name + " selected as the default." : "Default cleared.");
  }
  return (
    <>
      <div className="setting-row agent-toolbar">
        <h2 id="agents-title">AI agents</h2>
        <label>
          Default
          <select
            ref={picker}
            aria-label="Default agent and model"
            disabled={busy || !options.length}
            value={pending ? pending.value : active?.profileId ?? ""}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">{!options.length ? "Connect an agent first" : active ? "Clear default" : "Choose a default"}</option>
            {groups.map(({ provider, options }) => (
              <optgroup key={provider} label={providers[provider].name}>
                {options.map(({ engine, profile, value }) => (
                  <option key={value} value={value}>
                    {profileLabel(provider, profile?.name)} · {engine}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>
      {pending && (
        <div className="test-default">
          <p>Test {profileLabel(pending.provider, pending.profile?.name)} · {pending.engine} before changing the default.
            {active && <> The current default is {profileLabel(active.provider, active.profileName)} · {active.engine}.</>}
          </p>
          <div className="actions">
            <button disabled={busy} aria-describedby="connect-disclosure" onClick={() => {
              if (pending.profile) void test(pending.profile, false, true);
              else void connect(pending.provider, pending.engine, pending.engine, true);
            }}>Test and set default</button>
            <button className="quiet" disabled={busy} onClick={() => {
              choose(undefined);
              picker.current?.focus();
            }}>Cancel</button>
          </div>
        </div>
      )}
      {!pending && !active && !!options.length && (
        <p role="status">Choose a default to use AI features. Only tested models can be used.</p>
      )}
      <div className="agent-chips">
        {ids.map((provider) => {
          const { name, engines } = providers[provider];
          return plan.connections.includes(provider) ? (
            <span key={provider} className="agent-chip">
              <Braces aria-hidden="true" />{name}<Check aria-hidden="true" /><span className="screen-reader"> connected</span>
            </span>
          ) : (
            <button key={provider} type="button" className="agent-chip" disabled={busy}
              aria-describedby="connect-disclosure"
              title={"Connect " + name + " with " + engines[0]}
              onClick={() => connect(provider, engines[0], name)}>
              <Braces aria-hidden="true" />Connect {name}
            </button>
          );
        })}
      </div>
      <p id="connect-disclosure">
        Connecting or testing sends a sample question, answer and rubric through your CLI login. This may use your allowance.
      </p>
      <AgentStatus agent={agent} />
      <details className="manage-agents">
        <summary>Setup and connection settings</summary>
        <p>Run <code>npm run local</code> after building Offerbound. Sign in with
          {" "}<code>codex login</code> or <code>claude auth login</code> on this Mac.
          Never paste credentials here. Names are local shortcuts for engines.</p>
        {profiles.map((profile) => {
          const { id, name, provider, engine } = profile;
          const last = plan.tests.find((t) => receiptIdentity(t) === id);
          const supported = providers[provider].engines.includes(engine);
          const remaining = profiles.filter((p) => p.id !== id);
          const unconfirmed = plan.unconfirmedProfiles?.includes(id);
          const isDefault = active?.profileId === id || (unconfirmed && plan.defaultProfile === id);
          return (
            <section key={id} className="connection" aria-label={name}>
              <div>
                <strong>{name}</strong>
                {isDefault && <span className="caption"> · Default</span>}
                <small>
                  {providers[provider].name} · {engine}
                </small>
                {unconfirmed && <small>Test on this Mac to connect.</small>}
                {!supported && (
                  <small>
                    Engine unavailable. Choose another default.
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
                  aria-describedby="connect-disclosure"
                  disabled={busy || !supported}
                  onClick={() => test(profile, false)}
                >
                  Test {name}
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
                          remaining.some((p) => p.provider === c && !plan.unconfirmedProfiles?.includes(p.id)),
                        ),
                        defaultProfile: plan.defaultProfile !== id &&
                          plan.defaultProfile && plan.unconfirmedProfiles?.includes(plan.defaultProfile)
                          ? plan.defaultProfile : active?.profileId,
                        unconfirmedProfiles: plan.unconfirmedProfiles?.filter(profileId => profileId !== id),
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
          {ids.map((id) => (
            <AddConnection
              key={id}
              profiles={profiles}
              provider={id}
              busy={busy}
              connected={plan.connections.includes(id)}
              test={test}
              last={plan.tests.find((t) => t.provider === id)}
            />
          ))}
        </div>
        <small className="disconnect-note">
          Removing the last connection for a provider disconnects it here. History
          and CLI logins stay intact.
        </small>
      </details>
      <UnsupportedAgents />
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
  const [draft, setDraft] = useState<string>();
  const label = draft ?? (connected ? "" : name);
  const [submitted, setSubmitted] = useState<string>();
  // Only saving this draft should reset it, including a successful retry.
  if (submitted && profiles.some((p) => p.id === submitted)) {
    setSubmitted(undefined);
    setDraft(undefined);
  }
  const profileName = normalizeName(label);
  const [engine, setEngine] = useState(
    last && engines.includes(last.engine) ? last.engine : engines[0],
  );
  const form = (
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
          onChange={(e) => setDraft(e.target.value)}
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
        aria-describedby="connect-disclosure"
        disabled={busy || !profileName}
        onClick={() => {
          const id = crypto.randomUUID();
          setSubmitted(id);
          test({ id, name: profileName, provider, engine }, true);
        }}
      >
        {connected ? "Connect " + name : "Test and connect " + name}
      </button>
    </div>
  );
  return connected ? (
    <details>
      <summary>Add another {name}</summary>
      {form}
    </details>
  ) : (
    form
  );
}
