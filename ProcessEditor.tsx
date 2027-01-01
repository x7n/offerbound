import { interviewFile, savedInterviewRunbook } from "./resume/documents";
import { z } from "zod";
import { FollowProgress } from "./resume/ScanFlow";
import { readEvents } from "./resume/events";
import Link from "next/link";
import { useRouter } from "next/router";
import { GripVertical, X } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { roleName } from "./readiness";
import { profileLabel, usage } from "./agents";
import { put, type Context } from "./CompanyEditor";
import { hasRoundHistory, stage, type Stage, type Round } from "./interviews";
import {
  defaultModel,
  modelConsentKey,
  readWorkspace,
  type Role,
} from "./plan";
import {
  kinds,
  processOutput,
  specialties,
  resolveProcess,
  recoverProcess,
  rejectedProcess,
  processCause,
  type ProcessCause,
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
const missingModel =
  "Choose a tested default model in Settings to draft with AI.";

const result = z.strictObject({ feedback: processOutput, usage });
const draftEvent = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("started") }),
  z.strictObject({ type: z.literal("failed"), usage, cause: processCause.optional() }),
  z.strictObject({ type: z.literal("process"), draft: processOutput }),
  z.strictObject({ type: z.literal("complete"), data: result }),
]);
const causes: Record<ProcessCause | "changed", string> = {
  changed: "The agent dropped or changed rounds it had already returned.",
  format: "The agent returned an empty or unreadable draft.",
  quote: "The agent’s draft used wording that is not in your description, or listed it out of order.",
  group: "The agent’s draft grouped rounds in a way your description does not show.",
  choice: "The description includes alternatives or excluded rounds, so the draft could not tell which ones apply.",
  order: "The description mentions an order or sequence that the draft does not show.",
  timing: "The description includes a time that the draft could not match to a round.",
};
type Draft = {
  copied?: boolean;
  stages: Stage[];
  notes: string[];
  generated?: "new" | "edited";
  description?: string;
};

function materialize(
  description: string,
  resolved: ReturnType<typeof resolveProcess>,
  previous?: Draft,
): Draft {
  if (!resolved) throw Error();
  const stages = resolved.stages.map(({ name, interviews }, i): Stage => {
    const prior = previous?.stages[i];
    return {
      name,
      id: prior?.id ?? crypto.randomUUID(),
      order: interviews.length === 1 ? "Single" : "Parallel",
      interviews: interviews.map(({ name, minutes, type }, j) => ({
        id: prior?.interviews[j]?.id ?? crypto.randomUUID(),
        name,
        minutes,
        ...format(type),
      })),
    };
  });
  if (
    previous?.stages.some((prior, i) => {
      const next = stages[i];
      return (
        next?.name !== prior.name ||
        (i < previous.stages.length - 1 &&
          next.interviews.length !== prior.interviews.length) ||
        prior.interviews.some((row, j) => {
          const updated = next.interviews[j];
          return (
            updated?.name !== row.name ||
            updated.type !== row.type ||
            updated.specialty !== row.specialty ||
            (row.minutes !== undefined && updated.minutes !== row.minutes)
          );
        })
      );
    })
  )
    throw Error();
  return { description, stages, notes: resolved.notes, generated: "new" };
}

const presets = [15, 20, 30, 45, 60, 75, 90, 120];
function Duration({
  value,
  change,
}: {
  value?: number;
  change: (n?: number) => void;
}) {
  const [manualCustom, setManualCustom] = useState(false);
  const custom = manualCustom || (value !== undefined && !presets.includes(value));
  return (
    <span className={styles.duration}>
      <select
        aria-label="Round duration"
        value={custom ? "custom" : (value ?? "")}
        onChange={(e) => {
          const next = e.target.value;
          setManualCustom(next === "custom");
          change(next && next !== "custom" ? Number(next) : undefined);
        }}
      >
        <option value="">Add duration</option>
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
          onChange={(e) => {
            setManualCustom(true);
            change(e.target.valueAsNumber || undefined);
          }}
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
  live,
  description,
  notes,
  close,
}: {
  initial: Stage[];
  live?: { stop: () => void; useLocal?: () => void };
  description?: string;
  notes: string[];
  close: (saved: boolean, stages?: Stage[]) => void;
} & Props) {
  const [editedStages, setStages] = useState<Stage[]>();
  const stages = editedStages ?? initial;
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
        draggable={!live}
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
  async function save() {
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
      await update({
        ...company,
        roles: put(company.roles, { ...role, stages: result.data }),
      })
    )
      close(true);
    else setError("Could not save. Check your browser storage and try again.");
  }
  const count = stages.length;
  const rounds = stages.flatMap((s) => s.interviews);
  const total = rounds.length;
  const missing = rounds.filter((r) => r.minutes === undefined).length;
  const current = stages.at(-1);
  const drafting = description !== undefined;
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
          if (!live) save();
        }}
      >
        <div className="actions spread">
          <h2>Interview process</h2>
          <div className="actions">
            {!live && (
              <button
                type="button"
                className="quiet"
                onClick={() => close(false, stages)}
              >
                {role.stages?.length ? "Cancel" : "Back to description"}
              </button>
            )}
            <button type="submit" disabled={!!live}>Save process</button>
          </div>
        </div>
        {drafting && (
          <details className={styles.description}>
            <summary>Process description</summary>
            <p>{description}</p>
          </details>
        )}
        <div className={drafting ? "actions spread " + styles.toolbar : styles.hint}>
          <div
            className={drafting ? undefined : "actions spread"}
            role={drafting ? "status" : undefined}
            aria-atomic="true"
          >
            {drafting ? (
              <strong>
                {live
                  ? current
                    ? `Drafting ${current.name}`
                    : "Waiting for the agent. Results may arrive all at once."
                  : "Draft ready to review"}
              </strong>
            ) : "Drag the grips to reorder. Click a grip for move options."}
            <span className={styles.count}>
              {count} {count === 1 ? "stage" : "stages"} · {total}{" "}
              {total === 1 ? "round" : "rounds"}{drafting && " ready"}
            </span>
          </div>
          {live && (
            <div className="actions">
              <FollowProgress
                label="draft"
                progress={initial}
                target={current && "process-" + current.interviews.at(-1)?.id}
              />
              <button type="button" className={styles.secondary} onClick={live.stop}>
                Stop
              </button>
              {live.useLocal && (
                <button type="button" className="quiet" onClick={live.useLocal}>
                  Use local draft
                </button>
              )}
            </div>
          )}
          {drafting && !live && missing > 0 && (
            <span className={styles.hint}>
              {missing} {missing === 1 ? "round has" : "rounds have"} no duration.
            </span>
          )}
        </div>
        {notes.length > 0 && <p role="status">{notes.join(" ")}</p>}
        {stages.some((s) => s.interviews.some(locked)) && (
          <small>
            Scheduled and practiced rounds keep their name and type and cannot
            be removed.
          </small>
        )}
        <fieldset className={styles.stages} disabled={!!live}>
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
                className={
                  styles.stage +
                  (live && i === stages.length - 1 ? " scan-active" : "")
                }
                aria-label={"Stage " + (i + 1)}
                {...drop({ stage: i })}
              >
                <div className={styles.head}>
                  {grip({ stage: i }, "stage " + (i + 1))}
                  <input
                    id={"process-" + s.id}
                    autoFocus={!drafting && i === 0}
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
                    {live
                      ? s === current ? "Adding rounds" : "Ready"
                      : `${s.interviews.length} ${s.interviews.length === 1 ? "round" : "rounds"}`}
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
                        <span>Remove</span>
                        <X size={16} aria-hidden />
                      </button>
                      <details style={{flexBasis:"100%"}}>
                        <summary>Prep notes{r.prep ? " · Added" : " (optional)"}</summary>
                        <textarea aria-label="Prep notes" value={r.prep ?? ""}
                          onChange={e => patch({prep:e.target.value || undefined})} />
                      </details>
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
        </fieldset>
        <div className="actions" hidden={!!live} inert={!!live}>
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

export type ProcessRequest = { controller: AbortController; isCurrent: () => boolean };

export function ProcessEditor({
  children,
  processDraft: activeRef,
  ...props
}: Props & { children: ReactNode; processDraft: RefObject<ProcessRequest | null> }) {
  const { events } = useRouter();
  const saved = props.role.stages;
  const sources = props.company.roles.filter(r => r.id !== props.role.id && r.stages?.length);
  const [draft, setDraft] = useState<Draft>();
  const [generated, setGenerated] = useState<Draft>();
  const [manual, setManual] = useState<Draft>();
  const [copy, setCopy] = useState<Draft>();
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [running, setRunning] = useState<{ useLocal?: () => void }>();
  const agent = defaultModel(props.plan);
  const runbook = savedInterviewRunbook(props.plan.documents);
  const consent = modelConsentKey(props.plan, agent);
  useEffect(() => () => {
    activeRef.current?.controller.abort();
    activeRef.current = null;
  }, [activeRef]);
  function stop() {
    activeRef.current?.controller.abort();
    activeRef.current = null;
    setDraft(undefined);
    setRunning(undefined);
    setError("Stopped. Already sent text cannot be recalled.");
  }
  async function send() {
    if (activeRef.current) return;
    const coach = { kind: "process", description: description.trim(), runbook };
    if (!coach.description)
      return setError("Describe at least one interview stage.");
    if (!agent || !consent) return setError(missingModel);
    const workspace = readWorkspace();
    if (
      !workspace ||
      modelConsentKey(workspace.plan, defaultModel(workspace.plan)) !== consent
    )
      return setError("Your model changed. Check Settings and try again.");
    if (JSON.stringify(savedInterviewRunbook(workspace.plan.documents)) !== JSON.stringify(runbook))
      return setError("The interview runbook changed. Check Settings and try again.");
    const currentRole = workspace.plan.companies
      .find((company) => company.id === props.company.id)
      ?.roles.find((role) => role.id === props.role.id);
    if (!currentRole || currentRole.stages?.length)
      return setError("This process changed. Reopen it before drafting.");
    const controller = new AbortController();
    const request = { controller, isCurrent: workspace.isCurrent };
    activeRef.current = request;
    setDraft({ description: coach.description, stages: [], notes: [], generated: "new" });
    setError("");
    const { provider, engine } = agent;
    function cancelOnNavigation() {
      if (activeRef.current === request) stop();
    }
    events.on("routeChangeStart", cancelOnNavigation);
    const url = location.href;
    const stale = () => !request.isCurrent() || location.href !== url;
    function check() {
      controller.signal.throwIfAborted();
      if (stale()) throw Error();
    }
    const local = recoverProcess(coach.description);
    let previous: Draft | undefined;
    function recover(reason: string) {
      if (!local) return;
      let recovered: Draft;
      try {
        recovered = materialize(coach.description, local, previous);
      } catch {
        // A conflicting agent prefix cannot supply IDs for the local list.
        recovered = materialize(coach.description, local);
      }
      setDraft({
        ...recovered,
        notes: [reason + " Review the rounds extracted locally.", ...local.notes],
      });
    }
    function useLocal() {
      if (activeRef.current !== request) return;
      controller.abort();
      activeRef.current = null;
      setRunning(undefined);
      if (stale()) {
        setDraft(undefined);
        setError("Your workspace changed. Check the description and try again.");
      } else recover("Agent request stopped.");
    }
    setRunning({ useLocal: local ? useLocal : undefined });
    let failure = "The agent request failed.";
    let cause: keyof typeof causes | undefined;
    try {
      if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
        throw Error();
      const response = await fetch("/local-assessment", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
        },
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
        body: JSON.stringify({ provider, engine, coach }),
      });
      if (!response.ok) throw Error();
      failure = "The agent response was incomplete.";
      let feedback;
      for await (const value of readEvents(response)) {
        check();
        failure = "The agent draft could not be verified.";
        if (feedback) throw Error();
        const event = draftEvent.parse(value);
        if (event.type === "failed") {
          cause = event.cause;
          if (!cause) failure = "The agent did not return a draft.";
          throw Error();
        }
        if (event.type === "complete") feedback = event.data.feedback;
        if (event.type === "process") {
          const resolved = resolveProcess(coach.description, event.draft, true);
          cause = resolved ? "changed" : (rejectedProcess(coach.description, event.draft) ?? "group");
          previous = materialize(coach.description, resolved, previous);
          setDraft(previous);
          cause = undefined;
        }
        failure = "The agent response was incomplete.";
      }
      check();
      if (!feedback) throw Error();
      failure = "The agent draft could not be verified.";
      const resolved = resolveProcess(coach.description, feedback);
      if (resolved && local?.stages.some((stage, index) =>
        stage.interviews.some((row, i) => {
          const candidate = resolved.stages[index]?.interviews[i];
          return !candidate || (row.name !== candidate.name && row.name.includes(candidate.name));
        })
      )) {
        failure = "The agent omitted part of the list.";
        throw Error();
      }
      cause = resolved ? "changed" : rejectedProcess(coach.description, feedback);
      setDraft(materialize(coach.description, resolved, previous));
    } catch {
      if (controller.signal.aborted) return;
      const changed = stale();
      if (!changed && local) return recover(failure);
      setDraft(undefined);
      setError(
        changed
          ? "Your workspace changed. Check the description and try again."
          : cause
            ? `Could not verify a draft. ${causes[cause]} Your description is unchanged. Try again or build manually.`
            : `${failure} Your description is unchanged. Check the local agent, then try again or build manually.`,
      );
    } finally {
      events.off("routeChangeStart", cancelOnNavigation);
      if (activeRef.current === request) {
        activeRef.current = null;
        setRunning(undefined);
      }
    }
  }
  return (
    <>
      <div className={styles.editor}>
        {!draft && (
          <>
            <div className="actions spread">
              <h2>Interview process</h2>
              {!!saved?.length && (
                <button
                  className="quiet"
                  onClick={() => setDraft({ stages: saved, notes: [] })}
                >
                  Edit process
                </button>
              )}
            </div>
            <small>Expected stages for this role. Booked interviews keep their dates and history.</small>
            {!!sources.length && <label>Copy from role
              <select value="" onChange={event => {
                const source = sources.find(r => r.id === event.target.value);
                if (!source?.stages) return;
                setDraft({copied:true,notes:[],stages:[...(saved ?? []), ...source.stages.map(s => ({
                  ...s,id:crypto.randomUUID(),interviews:s.interviews.map(r => ({...r,id:crypto.randomUUID()})),
                }))]});
              }}>
                <option value="">{saved?.length ? "Append stages from another role" : "Choose a process to copy"}</option>
                {sources.map(r => <option key={r.id} value={r.id}>{roleName(r)}</option>)}
              </select>
            </label>}
            {!saved?.length && (
              <>
                <label>
                  Describe the interview process
                  <textarea
                    rows={3}
                    maxLength={8000}
                    placeholder="For example: recruiter call, then hiring manager screen, then an onsite with five interviews."
                    value={description}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      setError("");
                    }}
                  />
                </label>
                {agent && (
                  <p className={styles.hint} id="process-scope">
                    Sends this description and {interviewFile} v{runbook?.version ?? 1} to{" "}
                    {profileLabel(agent.provider, agent.profileName)} ·{" "}
                    {agent.engine}. Provider charges may apply.
                  </p>
                )}
                <div className="actions">
                  <button
                    aria-describedby={agent ? "process-scope" : undefined}
                    onClick={send}
                  >
                    Draft with AI
                  </button>
                  <button
                    className={styles.secondary}
                    onClick={() => {
                      setError("");
                      setDraft(manual ?? { stages: [blank()], notes: [] });
                    }}
                  >
                    Build manually
                  </button>
                  {copy && <button className="quiet" onClick={() => setDraft(copy)}>Resume copied draft</button>}
                  {generated && (
                    <button
                      className="quiet"
                      onClick={() => setDraft(generated)}
                    >
                      Resume AI draft
                    </button>
                  )}
                </div>
                {error && !(agent && error === missingModel) && (
                  <p role="alert">
                    {error} {!agent && <Link href="/agents">Settings</Link>}
                  </p>
                )}
              </>
            )}
          </>
        )}
        {draft && (
          <Builder
            {...props}
            initial={draft.stages}
            notes={draft.notes}
            description={draft.description}
            live={running && { ...running, stop }}
            close={(success, current) => {
              if (!saved?.length && current) {
                if (draft.copied) setCopy({ ...draft, stages: current });
                else if (!draft.generated) setManual({ ...draft, stages: current });
                else if (current !== draft.stages)
                  setGenerated({
                    ...draft,
                    stages: current,
                    generated: "edited",
                  });
                else if (generated?.generated !== "edited") setGenerated(draft);
              }
              if (success) {
                setCopy(undefined);
                setManual(undefined);
                setGenerated(undefined);
                setDescription("");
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
