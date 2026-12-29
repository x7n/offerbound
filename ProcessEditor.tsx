import Link from "next/link";
import { GripVertical } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { profileLabel } from "./agents";
import { put, type Context } from "./CompanyEditor";
import { hasRoundHistory, stage, type Stage, type Round } from "./interviews";
import {
  defaultModel,
  modelConsentKey,
  readWorkspace,
  type Plan,
  type Role,
} from "./plan";
import {
  kinds,
  parseRound,
  specialties,
  validateProcess,
} from "./processDraft";
import styles from "./ProcessEditor.module.css";

type Props = Context & { role: Role };
function format(kind: string): Pick<Round, "type" | "specialty"> {
  const specialty = specialties.find((s) => s === kind);
  return { type: specialty ? "Other" : (kind as Round["type"]), specialty };
}
function round(name = ""): Round {
  return { id: crypto.randomUUID(), name, type: "Other" };
}
function blank(): Stage {
  return {
    id: crypto.randomUUID(),
    name: "",
    interviews: [round()],
    order: "Single",
  };
}
const missingModel = "Choose a tested default model in Settings to draft with AI.";

function Intake({
  plan,
  start,
}: {
  plan: Plan;
  start: (stages?: Stage[]) => void;
}) {
  const [description, setDescription] = useState("");
  const [approval, setApproval] = useState<string>();
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState<Stage[]>();
  const [running, setRunning] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const agent = defaultModel(plan);
  const consent = modelConsentKey(plan, agent);
  if (agent && error === missingModel) setError("");
  if (approval && approval !== consent) setApproval(undefined);
  const coach = { kind: "process", description: description.trim() };
  async function send() {
    if (active.current || !agent || !consent || consent !== approval) return;
    const current = readWorkspace()?.plan;
    if (
      !current ||
      modelConsentKey(current, defaultModel(current)) !== consent
    ) {
      setError("Your model changed. Review the request again.");
      setApproval(undefined);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setRunning(true);
    setError("");
    const { provider, engine } = agent;
    try {
      if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
        throw Error();
      const response = await fetch("/local-assessment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
        body: JSON.stringify({ provider, engine, coach }),
      });
      if (!response.ok) throw Error();
      const draft = validateProcess(
        coach.description,
        (await response.json()).feedback,
      );
      controller.signal.throwIfAborted();
      if (!draft) throw Error();
      setProposal(
        draft.stages.map(({ name, rounds }) => ({
          id: crypto.randomUUID(),
          name,
          order: rounds.length === 1 ? "Single" : "Parallel",
          interviews: rounds.map((r) => ({
            id: crypto.randomUUID(),
            ...parseRound(r.source),
            ...format(r.type),
          })),
        })),
      );
    } catch {
      setError(
        controller.signal.aborted
          ? "Canceled. Already sent text cannot be recalled."
          : "Could not verify a draft. Check the local agent, revise the description or build manually.",
      );
    } finally {
      active.current = null;
      setRunning(false);
      setApproval(undefined);
    }
  }
  if (proposal)
    return (
      <>
        <h3>Review the draft</h3>
        <details>
          <summary>Original description</summary>
          <p className="response">{description}</p>
        </details>
        <ol>
          {proposal.map((s) => (
            <li key={s.id}>
              <strong>{s.name}</strong> · {s.order}
              <ul>
                {s.interviews.map((r) => (
                  <li key={r.id}>
                    {r.name} · {r.specialty ?? r.type}
                    {r.minutes && " · " + r.minutes + " min"}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <div className="actions">
          <button
            onClick={() => {
              start(proposal);
              setProposal(undefined);
            }}
          >
            Use draft
          </button>
          <button className="quiet" onClick={() => setProposal(undefined)}>
            Edit description
          </button>
        </div>
      </>
    );
  return (
    <>
      <label>
        Describe the interview process
        <textarea
          rows={3}
          maxLength={8000}
          readOnly={running}
          placeholder="For example: recruiter call, then hiring manager screen, then an onsite with five interviews."
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            setApproval(undefined);
            setError("");
          }}
        />
      </label>
      {running ? (
        <button onClick={() => active.current?.abort()}>Cancel drafting</button>
      ) : agent && consent && approval === consent ? (
        <div>
          <h3>Review before sharing</h3>
          <p>
            {profileLabel(agent.provider, agent.profileName)} · {agent.engine} ·
            One request. Provider charges may apply. Only the following data is
            shared.
          </p>
          <pre className="response">{JSON.stringify(coach, null, 2)}</pre>
          <div className="actions">
            <button onClick={send}>Approve and send</button>
            <button
              autoFocus
              className="quiet"
              onClick={() => setApproval(undefined)}
            >
              Cancel sharing
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button
            onClick={() => {
              if (!coach.description)
                return setError("Describe at least one interview stage.");
              if (!agent) return setError(missingModel);
              setError("");
              setApproval(consent);
            }}
          >
            Draft with AI
          </button>
          <button
            className={styles.secondary}
            onClick={() => {
              setError("");
              start();
            }}
          >
            Build manually
          </button>
        </div>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          {!agent && <Link href="/agents">Settings</Link>}
        </p>
      )}
    </>
  );
}

const presets = [15, 20, 30, 45, 60, 75, 90, 120];
function Duration({
  value,
  change,
}: {
  value?: number;
  change: (n?: number) => void;
}) {
  const [custom, setCustom] = useState(
    value !== undefined && !presets.includes(value),
  );
  return (
    <span className={styles.duration}>
      <select
        aria-label="Round duration"
        value={custom ? "custom" : (value ?? "")}
        onChange={(e) => {
          const next = e.target.value;
          setCustom(next === "custom");
          change(next && next !== "custom" ? Number(next) : undefined);
        }}
      >
        <option value="">Time</option>
        {presets.map((n) => (
          <option key={n} value={n}>
            {n} min
          </option>
        ))}
        <option value="custom">Custom…</option>
      </select>
      {custom && (
        <input
          autoFocus={value === undefined}
          required
          aria-label="Custom round duration in minutes"
          type="number"
          min={1}
          max={480}
          value={value ?? ""}
          onChange={(e) => change(e.target.valueAsNumber || undefined)}
        />
      )}
      {custom && <span aria-hidden="true">min</span>}
    </span>
  );
}

type Position = { stage: number; round?: number };
function relocate(stages: Stage[], from: Position, to: Position) {
  const next = stages.map((s) => ({ ...s, interviews: s.interviews.slice() }));
  if (from.round === undefined) {
    next.splice(to.stage, 0, ...next.splice(from.stage, 1));
  } else {
    const [item] = next[from.stage].interviews.splice(from.round, 1);
    const rounds = next[to.stage].interviews;
    rounds.splice(to.round ?? rounds.length, 0, item);
  }
  return next;
}
function Builder({
  role,
  company,
  update,
  initial,
  close,
}: {
  initial: Stage[];
  close: (saved: boolean, stages?: Stage[]) => void;
} & Props) {
  const [stages, setStages] = useState(initial);
  const [original] = useState(() => role.stages ?? []);
  const pendingFocus = useRef<string | null>(null);
  function focus(id: string) {
    pendingFocus.current = id;
  }
  useLayoutEffect(() => {
    if (pendingFocus.current) {
      document.getElementById("process-" + pendingFocus.current)?.focus();
      pendingFocus.current = null;
    }
  });
  const [error, setError] = useState("");
  const [undo, setUndo] = useState<{
    id: string;
    name: string;
    restore: (current: Stage[]) => Stage[];
  }>();
  const [move, setMove] = useState<Position>();
  const [paste, setPaste] = useState<number>();
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<Position | undefined>(undefined);
  const [target, setTarget] = useState<Position>();
  const locked = (r: Round) =>
    hasRoundHistory(company, r.id) ||
    company.applications?.some((a) =>
      a.schedule.some((s) => s.expected === r.id),
    );
  function change(next: Stage[]) {
    setStages(next);
    setError("");
  }
  function remove(i: number, j?: number) {
    const s = stages[i];
    if (j === undefined) {
      setUndo({
        id: s.id,
        name: s.name || "Stage",
        restore: (current) => current.toSpliced(i, 0, s),
      });
      change(stages.toSpliced(i, 1));
    } else {
      const r = s.interviews[j];
      setUndo({
        id: r.id,
        name: r.name || "Round",
        restore: (current) =>
          current.map((x) =>
            x.id === s.id
              ? { ...x, interviews: x.interviews.toSpliced(j, 0, r) }
              : x,
          ),
      });
      change(put(stages, { ...s, interviews: s.interviews.toSpliced(j, 1) }));
    }
    focus("undo");
  }
  function closeDialog() {
    dialog.current?.close();
    setMove(undefined);
    setPaste(undefined);
  }
  function transfer(from: Position, to: Position) {
    const id =
      from.round === undefined
        ? stages[from.stage].id
        : stages[from.stage].interviews[from.round].id;
    change(relocate(stages, from, to));
    closeDialog();
    focus(id);
  }
  function grip(pos: Position, name: string) {
    return (
      <button
        type="button"
        className={"quiet " + styles.grip}
        aria-label={"Move " + name}
        draggable
        onDragStart={(e) => {
          drag.current = pos;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", "");
        }}
        onDragEnd={() => {
          drag.current = undefined;
          setTarget(undefined);
        }}
        onClick={() => {
          setMove(pos);
          dialog.current?.showModal();
        }}
      >
        <GripVertical size={18} aria-hidden />
      </button>
    );
  }
  function drop(pos: Position) {
    function accept(e: DragEvent) {
      const from = drag.current;
      if (!from || (from.round === undefined && pos.round !== undefined))
        return;
      e.stopPropagation();
      e.preventDefault();
      return from;
    }
    return {
      "data-over": target?.stage === pos.stage && target.round === pos.round,
      onDragOver: (e: DragEvent) => {
        if (accept(e)) setTarget(pos);
      },
      onDrop: (e: DragEvent) => {
        const from = accept(e);
        if (!from) return;
        transfer(from, pos);
        drag.current = undefined;
        setTarget(undefined);
      },
    };
  }
  function save() {
    const edited = new Map(
      stages.flatMap((s) => s.interviews.map((r) => [r.id, r] as const)),
    );
    if (
      JSON.stringify(original) !== JSON.stringify(role.stages ?? []) ||
      original.some((s) =>
        s.interviews.some((r) => {
          const next = edited.get(r.id);
          return (
            locked(r) &&
            (!next ||
              next.name !== r.name ||
              next.type !== r.type ||
              next.specialty !== r.specialty)
          );
        }),
      )
    ) {
      return setError(
        "This process or its linked interviews changed. Close and reopen the editor before saving.",
      );
    }
    const result = stage.array().safeParse(
      stages.map((s) => ({
        ...s,
        order:
          s.order === "Single" && s.interviews.length > 1
            ? "Parallel"
            : s.order,
      })),
    );
    if (!result.success)
      return setError(
        "Name each stage and include at least one named round per stage. Use whole minutes from 1 to 480.",
      );
    if (
      update({
        ...company,
        roles: put(company.roles, { ...role, stages: result.data }),
      })
    )
      close(true);
    else setError("Could not save. Check your browser storage and try again.");
  }
  const total = stages.reduce((n, s) => n + s.interviews.length, 0);
  const source = move && stages[move.stage];
  const index = move?.round ?? move?.stage ?? 0;
  const size =
    move?.round === undefined
      ? stages.length
      : (source?.interviews.length ?? 0);
  return (
    <>
      <form
        aria-label="Edit interview process"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="actions spread">
          <h2>Interview process</h2>
          <div className="actions">
            <button
              type="button"
              className="quiet"
              onClick={() => close(false, stages)}
            >
              {role.stages?.length ? "Cancel" : "Back to description"}
            </button>
            <button>Save process</button>
          </div>
        </div>
        <div className={"actions spread " + styles.hint}>
          <span>Drag the grips to reorder. Click a grip for move options.</span>
          <span>
            {stages.length} {stages.length === 1 ? "stage" : "stages"} · {total}{" "}
            {total === 1 ? "round" : "rounds"}
          </span>
        </div>
        {stages.some((s) => s.interviews.some(locked)) && (
          <small>
            Scheduled and practiced rounds keep their name and type and cannot
            be removed.
          </small>
        )}
        {stages.map((s, i) => {
          function edit(patch: Partial<Stage>) {
            change(put(stages, { ...s, ...patch }));
          }
          function add() {
            const r = round();
            edit({ interviews: [...s.interviews, r] });
            focus(r.id);
          }
          return (
            <section
              key={s.id}
              className={styles.stage}
              aria-label={"Stage " + (i + 1)}
              {...drop({ stage: i })}
            >
              <div className={styles.head}>
                {grip({ stage: i }, "stage " + (i + 1))}
                <input
                  id={"process-" + s.id}
                  autoFocus={i === 0}
                  aria-label="Stage name"
                  placeholder="Stage name"
                  required
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (s.interviews.length)
                        document
                          .getElementById("process-" + s.interviews[0].id)
                          ?.focus();
                      else add();
                    }
                  }}
                  value={s.name}
                  onChange={(e) => edit({ name: e.target.value })}
                />
                <small>
                  {s.interviews.length}{" "}
                  {s.interviews.length === 1 ? "round" : "rounds"}
                </small>
                {(s.interviews.length > 1 || s.order !== "Single") && (
                  <select
                    aria-label="Group order"
                    value={s.order === "Single" ? "Parallel" : s.order}
                    onChange={(e) =>
                      edit({ order: e.target.value as Stage["order"] })
                    }
                  >
                    <option>Parallel</option>
                    <option>Flexible</option>
                  </select>
                )}
                <button
                  type="button"
                  className={styles.remove}
                  aria-label={"Remove stage " + (s.name || i + 1)}
                  disabled={s.interviews.some(locked)}
                  onClick={() => remove(i)}
                >
                  Remove
                </button>
              </div>
              {s.interviews.map((r, j) => {
                function patch(data: Partial<Round>) {
                  edit({ interviews: put(s.interviews, { ...r, ...data }) });
                }
                return (
                  <div
                    key={r.id}
                    className={styles.row}
                    {...drop({ stage: i, round: j })}
                  >
                    {grip(
                      { stage: i, round: j },
                      "round " + (j + 1) + " in stage " + (i + 1),
                    )}
                    <input
                      id={"process-" + r.id}
                      aria-label="Round name"
                      placeholder="Round name"
                      required
                      readOnly={locked(r)}
                      value={r.name}
                      onChange={(e) => patch({ name: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          add();
                        }
                      }}
                    />
                    <select
                      aria-label="Round type"
                      disabled={locked(r)}
                      value={r.specialty ?? r.type}
                      onChange={(e) => patch(format(e.target.value))}
                    >
                      {kinds.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                    <Duration
                      value={r.minutes}
                      change={(minutes) => patch({ minutes })}
                    />
                    <button
                      type="button"
                      className={styles.remove}
                      aria-label={"Remove round " + (r.name || j + 1)}
                      disabled={locked(r)}
                      onClick={() => remove(i, j)}
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
              <div className={styles.add}>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={add}
                >
                  + Add round
                </button>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    setPaste(i);
                    dialog.current?.showModal();
                  }}
                >
                  Paste rounds
                </button>
              </div>
            </section>
          );
        })}
        <div className="actions">
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              const s = blank();
              change([...stages, s]);
              focus(s.id);
            }}
          >
            + Add stage
          </button>
          {undo && (
            <>
              <span aria-live="polite">{undo.name} removed</span>
              <button
                id="process-undo"
                type="button"
                className="quiet"
                onClick={() => {
                  change(undo.restore(stages));
                  focus(undo.id);
                  setUndo(undefined);
                }}
              >
                Undo
              </button>
            </>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
      <dialog
        ref={dialog}
        aria-label={move ? "Move" : "Paste rounds"}
        onCancel={closeDialog}
      >
        {move && (
          <>
            <h3>Move {move.round === undefined ? "stage" : "round"}</h3>
            <div className="actions">
              {[-1, 1].map((delta) => (
                <button
                  key={delta}
                  disabled={index + delta < 0 || index + delta >= size}
                  onClick={() =>
                    transfer(
                      move,
                      move.round === undefined
                        ? { stage: index + delta }
                        : { ...move, round: index + delta },
                    )
                  }
                >
                  Move {delta < 0 ? "up" : "down"}
                </button>
              ))}
              {move.round !== undefined &&
                stages.map(
                  (s, i) =>
                    i !== move.stage && (
                      <button
                        key={s.id}
                        onClick={() => transfer(move, { stage: i })}
                      >
                        Move to stage {i + 1} · {s.name}
                      </button>
                    ),
                )}
            </div>
          </>
        )}
        {paste !== undefined && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const names = String(new FormData(e.currentTarget).get("rounds"))
                .split(/\r?\n/)
                .map((n) => n.trim())
                .filter(Boolean);
              if (!names.length) return;
              const s = stages[paste];
              const existing = s.interviews;
              const replace =
                existing.length === 1 &&
                !existing[0].name &&
                existing[0].type === "Other" &&
                !existing[0].specialty &&
                !existing[0].minutes;
              const added = names.map((name, i) =>
                replace && i === 0 ? { ...existing[0], name } : round(name),
              );
              change(
                put(stages, {
                  ...s,
                  interviews: replace ? added : [...existing, ...added],
                }),
              );
              closeDialog();
              focus(added[0].id);
            }}
          >
            <label>
              Enter one interview per line
              <textarea autoFocus required name="rounds" />
            </label>
            <button>Add rounds</button>
          </form>
        )}
        <button className="quiet" onClick={closeDialog}>
          Cancel
        </button>
      </dialog>
    </>
  );
}

export function ProcessEditor({
  children,
  ...props
}: Props & { children: ReactNode }) {
  const saved = props.role.stages;
  const [draft, setDraft] = useState<Stage[]>();
  const [manual, setManual] = useState<Stage[]>();
  const [version, setVersion] = useState(0);
  return (
    <>
      <div className={styles.editor}>
        <div hidden={!!draft} key={version}>
          <div className="actions spread">
            <h2>Interview process</h2>
            {!!saved?.length && (
              <button className="quiet" onClick={() => setDraft(saved)}>
                Edit process
              </button>
            )}
          </div>
          {!saved?.length && (
            <Intake
              plan={props.plan}
              start={(proposal) => setDraft(proposal ?? manual ?? [blank()])}
            />
          )}
        </div>
        {draft && (
          <Builder
            {...props}
            initial={draft}
            close={(success, current) => {
              if (!saved?.length && !success) setManual(current);
              if (success) {
                setVersion(version + 1);
                setManual(undefined);
              }
              setDraft(undefined);
            }}
          />
        )}
      </div>
      {!draft && children}
    </>
  );
}
