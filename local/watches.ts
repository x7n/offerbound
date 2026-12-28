import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { postingLink, publicJSON, source } from "../greenhouse.ts";
import {
  frequencies,
  type Config,
  type Report,
  type syncRequest,
} from "../watches.ts";

const boardResponse = z.object({
  jobs: z.array(
    z.object({
      id: z.int().positive().max(999999999999999),
      title: z.string().trim().min(1).max(500),
      absolute_url: z.string(),
    }),
  ),
  meta: z.object({ total: z.int() }).optional(),
});

export async function readBoard(board: string) {
  const data = await publicJSON(
    `https://boards-api.greenhouse.io/v1/boards/${board}/jobs`,
    8 * 1024 * 1024,
  );
  const { jobs, meta } = boardResponse.parse(data);
  if (meta && meta.total !== jobs.length) throw Error("Incomplete board");
  return jobs.map((job) => {
    const url = source(board, job.id);
    if (postingLink(job.absolute_url)?.source !== url)
      throw Error("Unsupported board");
    return { source: url, title: job.title.replace(/\s+/g, " ") };
  });
}

type Watch = Report & { config: Config };
type State = {
  revision: number;
  watches: Watch[];
  consent?: Pick<Config, "id" | "board" | "paused">[];
};
const interval = (config: Config) => frequencies[config.cadence] * 3600000;
const retry = 15 * 60000;
function words(title: string) {
  return title.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [];
}
function matching(config: Config, title: string) {
  const tokens = new Set(words(title));
  return config.roles
    .filter((r) => {
      const required = words(r.title);
      return required.length && required.every((word) => tokens.has(word));
    })
    .map((r) => r.id);
}
function visible(config: Config, jobs: Awaited<ReturnType<typeof readBoard>>) {
  const seen = new Set(config.excluded.map((id) => source(config.board, id)));
  return jobs.flatMap(({ source, title }) => {
    if (seen.has(source)) return [];
    const roles = matching(config, title);
    if (!roles.length) return [];
    seen.add(source);
    return [{ source, title, roles }];
  });
}

function reconcile(config: Config, old: Watch | undefined, now: number): Watch {
  const enabled = !config.paused && config.roles.length > 0;
  if (!old || config.board !== old.config.board)
    return { id: config.id, config, next: enabled ? now : null, matches: [] };
  if (JSON.stringify(old.config) === JSON.stringify(config)) return old;
  const reschedule = old.next === null || old.config.cadence !== config.cadence;
  // An in-flight board read is independent of the role and exclusion lists.
  // Invalidate only when that schedule is no longer active.
  const interrupted = old.outcome === "checking" && (!enabled || reschedule);
  return {
    ...old,
    config,
    next: !enabled ? null : reschedule ? now + interval(config) : old.next,
    matches: visible(config, old.matches),
    outcome: interrupted ? undefined : old.outcome,
  };
}

// One listening socket owns this port's database. Synchronous commits bracket
// each asynchronous read. Never write an old snapshot over a browser edit.
export function monitoring(
  directory: string,
  now = Date.now,
  read = readBoard,
) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, "watches.sqlite"));
  db.exec(
    "CREATE TABLE IF NOT EXISTS tenants (token TEXT PRIMARY KEY, due INTEGER, data TEXT NOT NULL)",
  );
  const get = db.prepare("SELECT data FROM tenants WHERE token=?");
  const due = db.prepare(
    "SELECT token FROM tenants WHERE due<=? ORDER BY due LIMIT 1",
  );
  const put = db.prepare("INSERT OR REPLACE INTO tenants VALUES (?, ?, ?)");
  let active: string | undefined;
  function load(token: string): State {
    const state: State = JSON.parse(
      String(get.get(token)?.data ?? '{"revision":0,"watches":[]}'),
    );
    if (active !== token)
      for (const watch of state.watches)
        if (watch.outcome === "checking") watch.outcome = "failed";
    return state;
  }
  function save(token: string, state: State) {
    const dates = state.watches.flatMap((w) =>
      w.next === null ? [] : [w.next],
    );
    put.run(
      token,
      dates.length ? Math.min(...dates) : null,
      JSON.stringify(state),
    );
  }
  let closed = false;
  return {
    revision(token: string) {
      return load(token).revision;
    },
    sync(request: z.infer<typeof syncRequest>) {
      const { token, revision } = request;
      const state = load(token);
      if (revision < state.revision) return;
      if (revision > state.revision && request.previous !== state.revision)
        return;
      if ("consent" in request) {
        const { consent } = request;
        if (revision === state.revision)
          return JSON.stringify(consent) === JSON.stringify(state.consent)
            ? []
            : undefined;
        const retained = state.watches.flatMap((watch) => {
          const entry = consent.find((c) => c.id === watch.id);
          if (!entry || entry.board !== watch.config.board) return [];
          return entry.paused && watch.next !== null
            ? [reconcile({ ...watch.config, paused: true }, watch, now())]
            : [watch];
        });
        save(token, { revision, watches: retained, consent });
        return [];
      }
      const { watches } = request;
      if (revision > state.revision) {
        state.revision = revision;
        delete state.consent;
        state.watches = watches.map((c) =>
          reconcile(
            c,
            state.watches.find((w) => w.id === c.id),
            now(),
          ),
        );
        save(token, state);
      } else if (
        JSON.stringify(watches) !==
        JSON.stringify(state.watches.map((w) => w.config))
      )
        return;
      return state.watches.map(({ config, ...report }) => ({
        ...report,
        id: config.id,
      }));
    },
    async tick() {
      if (active || closed) return;
      const row = due.get(now());
      if (!row) return;
      const token = String(row.token);
      const state = load(token);
      const watch = state.watches.find(
        (w) => w.next !== null && w.next <= now(),
      );
      if (!watch) return;
      watch.attempt = now();
      watch.next = watch.attempt + retry;
      watch.outcome = "checking";
      save(token, state);
      active = token;
      try {
        const jobs = await read(watch.config.board).catch(() => null);
        if (closed) return;
        const latest = load(token);
        const current = latest.watches.find((w) => w.id === watch.id);
        if (
          current?.outcome !== "checking" ||
          current.attempt !== watch.attempt
        )
          return;
        if (jobs) {
          const previous = new Set(current.matches.map((m) => m.source));
          current.matches = visible(current.config, jobs);
          current.outcome = current.matches.some((m) => !previous.has(m.source))
            ? "found"
            : "empty";
          current.success = now();
          current.next = now() + interval(current.config);
        } else {
          current.outcome = "failed";
          current.next = now() + retry;
        }
        save(token, latest);
      } finally {
        active = undefined;
      }
    },
    close() {
      closed = true;
      db.close();
    },
  };
}
