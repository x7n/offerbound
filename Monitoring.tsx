import { boardFromUrl } from "./greenhouse";
import { usePreferences } from "./LocalDate";
import Link from "next/link";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  prepareWatch,
  watchConfirmed,
  readWorkspace,
  ownsWatch,
  startWatch,
  type Company,
  type Plan,
} from "./plan";
import { findOpening, postingLink, readPosting, savePosting } from "./postings";
import {
  roleName,
  sameRole,
  targetUrl,
  type TargetNavigation,
} from "./readiness";
import {
  frequencies,
  syncBody,
  type Config,
  type Match,
  type Report,
} from "./watches";
import type { Context } from "./CompanyEditor";

type MatchState = { selected?: string; busy?: boolean; error?: string };
type Actions = Record<string, MatchState>;
const MatchActions = createContext<
  [Actions, Dispatch<SetStateAction<Actions>>] | null
>(null);
type Snapshot = {
  body: string;
  reports?: Report[];
  conflict?: number;
  retryFailed?: boolean;
  storageFailed?: boolean;
  confirmed?: boolean;
  keyMismatch?: boolean;
};
const Reports = createContext<
  Report[] | "pending" | "offline" | "unsynced" | "unavailable" | "blocked"
>("pending");
export function Monitoring({
  plan,
  children,
  probe,
}: {
  plan: Plan;
  children: ReactNode;
  probe: boolean;
}) {
  const actions = useState<Actions>({});
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const { body, oversized } = syncBody(plan);
  const token = plan.monitor?.token;
  const imported = !!plan.companionHistory;
  const empty = !!token && !plan.companies.some((c) => c.monitor);
  if (snapshot && snapshot.body !== body) setSnapshot(undefined);
  const current = snapshot?.body === body ? snapshot : undefined;
  const conflict = current?.conflict ??
    (!oversized && plan.monitor?.withdrawalsOnly ? plan.monitor.previous : undefined);
  useEffect(() => {
    let stale = false;
    let timer: number;
    async function refresh() {
      if (token && !ownsWatch(token)) {
        setSnapshot({ body, keyMismatch: true });
        return;
      }
      if (conflict !== undefined || (body === "null" && (!probe || imported))) return;
      let reports: Report[] | undefined;
      try {
        if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
          throw Error();
        prepareWatch(body, !!token && !empty && !oversized);
        const response = await fetch("/local-watches", {
          method: "POST",
          body,
          headers: { "Content-Type": "application/json" },
          redirect: "error",
          cache: "no-store",
          credentials: "omit",
          keepalive: true,
          signal: AbortSignal.timeout(5000),
        });
        if (response.status === 409 && token) {
          const revision = Number(response.headers.get("Watch-Revision"));
          if (!stale) setSnapshot({ body, conflict: revision });
          return;
        }
        if (response.ok)
          reports = response.status === 204 ? [] : await response.json();
      } catch {
        /* The local service may be stopped. */
      }
      if (!stale) {
        let storageFailed = false;
        let confirmed = !!reports;
        try {
          if (token) confirmed = watchConfirmed(body, !!reports);
        } catch {
          storageFailed = true;
        }
        setSnapshot({ body, reports, storageFailed, confirmed });
        timer = window.setTimeout(refresh, reports?.length ? 5000 : 30000);
      }
    }
    void refresh();
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [body, probe, oversized, empty, conflict, token, imported]);
  const unavailable = !token || (empty && current?.confirmed)
    ? "unavailable"
    : current?.confirmed || current?.storageFailed
      ? "offline"
      : "unsynced";
  async function retry() {
    if (token && !ownsWatch(token)) {
      setSnapshot({ body, keyMismatch: true });
      return;
    }
    const latest = readWorkspace();
    const monitor = latest?.plan.monitor;
    if (
      latest &&
      monitor &&
      monitor.token === plan.monitor?.token &&
      syncBody(latest.plan).body === body &&
      conflict !== undefined &&
      Number.isSafeInteger(conflict) &&
      conflict >= 0 &&
      await latest.save({
        ...latest.plan,
        monitor: {
          ...monitor,
          revision: Math.max(conflict, monitor.revision) + 1,
          previous: conflict,
          withdrawalsOnly: oversized || undefined,
        },
      })
    ) {
      setSnapshot(undefined);
      return;
    }
    setSnapshot({ body, conflict, retryFailed: true });
  }
  return (
    <Reports.Provider
      value={
        current?.keyMismatch || oversized || conflict !== undefined
          ? "blocked"
          : current
            ? (current.reports ?? unavailable)
            : imported && !token ? "unavailable" : "pending"
      }
    >
      {current?.storageFailed && current.reports && (
        <p role="alert">
          The local service confirmed the update, but this browser could not
          save the confirmation. Check browser storage.
        </p>
      )}
      {current?.keyMismatch ? (
        <p role="alert">
          Cannot sync watches. This browser’s watch key is missing or does not
          match the plan. The last synced schedule may still run. Check the
          browser profile and site storage, then reload.
        </p>
      ) : conflict !== undefined && (
        <div role="alert">
          Watch settings conflict with the local service. The last synced
          schedule may still run.{" "}
          <button onClick={retry}>
            {oversized
              ? "Retry pauses and deletions"
              : "Use this browser’s watch settings"}
          </button>
          {current?.retryFailed && (
            <p>
              Could not retry. Check browser storage and reload the latest plan.
            </p>
          )}
        </div>
      )}
      {oversized && (
        <p role="alert">
          Watch settings exceed the 64 KiB limit. Other changes are pending.{" "}
          {conflict === undefined && "The last synced schedules may still run. "}
          {current?.confirmed
            ? "Pauses and deletions synced."
            : "Pauses and deletions are unconfirmed."}{" "}
          Remove watches or deselect roles to sync all changes.
        </p>
      )}
      <MatchActions.Provider value={actions}>{children}</MatchActions.Provider>
    </Reports.Provider>
  );
}

function Offline({ pending }: { pending: boolean }) {
  return (
    <p>
      Local service unavailable.{" "}
      {pending && "Changes are pending or could not be confirmed. The last synced schedule may still run. "}
      Reconnect with npm run local on this port.
    </p>
  );
}
const outcomes = {
  checking: "Checking the board…",
  failed: "Check failed. Previous matches kept.",
  found: "New matches found at the last check.",
  empty: "No new matches at the last check.",
};
function time(date?: number | null) {
  return date ? new Date(date).toLocaleString() : "None";
}

export function Controls({ company, update, plan }: Context) {
  const reports = useContext(Reports);
  const settings = company.monitor;
  const defaults = usePreferences();
  const [draftCadence, setDraftCadence] = useState<Config["cadence"]>();
  const [draftBoard, setDraftBoard] = useState<string>();
  const [error, setError] = useState("");
  const roles = company.roles.filter((r) => r.watch);
  const followed = roles.length > 0;
  const firstImportedWatch = !!plan.companionHistory && !plan.monitor;
  const canStart = followed && (firstImportedWatch || Array.isArray(reports));
  const report = Array.isArray(reports)
    ? reports.find((r) => r.id === company.id)
    : undefined;
  const active = followed && !settings?.paused && Number.isFinite(report?.next);
  const watchStatus = active
    ? "Watch active"
    : !followed && !settings?.paused
      ? "Awaiting roles"
      : report?.next === null
        ? "Watch paused"
        : "Watch unconfirmed";
  const cadence = (
    <label>
      Company frequency
      <select
        name="cadence"
        value={settings?.cadence ?? draftCadence ?? company.restoredWatch?.cadence ?? defaults.cadence}
        onChange={(e) => {
          const cadence = e.target.value as Config["cadence"];
          if (settings) update({ ...company, monitor: { ...settings, cadence } });
          else setDraftCadence(cadence);
        }}
      >
        {Object.keys(frequencies).map((f) => (
          <option key={f}>{f}</option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="record watch-controls">
      <p>
        One Greenhouse check for all selected roles. Monitoring pauses during
        sleep or while the local service is stopped. You can close the browser
        after sync.
      </p>
      {plan.monitor && Array.isArray(reports) && !reports.length && (
        <p>No watches scheduled.</p>
      )}
      {reports === "pending" && <p>Syncing watch…</p>}
      {(reports === "offline" || reports === "unsynced") && (
        <Offline pending={reports === "unsynced"} />
      )}
      {reports === "unavailable" && (
        <p>
          Live monitoring and alerts are unavailable here. Run npm run local to
          monitor openings.
        </p>
      )}
      {settings ? (
        <>
          <div className="watch-summary">
            <div>
              <a
                href={"https://job-boards.greenhouse.io/" + settings.board}
                target="_blank"
                rel="noreferrer"
              >
                Greenhouse · {settings.board} ↗
              </a>
              {followed && (
                <small>{roles.map((r) => roleName(r)).join(" · ")}</small>
              )}
            </div>
            <div className="watch-toggle">
              <span
                role="status"
                className={active ? "status success" : "status caution"}
              >
                {watchStatus}
              </span>
              <button
                onClick={() =>
                  update({
                    ...company,
                    monitor: { ...settings, paused: !settings.paused },
                  })
                }
              >
                {settings.paused ? "Resume watch" : "Pause watch"}
              </button>
            </div>
          </div>
          {cadence}
          {!followed && (
            <p>
              No roles selected.{" "}
              {report?.next === null &&
                (settings.paused
                  ? "Select a role and resume the watch to restart checks."
                  : "Select a role to restart checks.")}
            </p>
          )}
          <button
            className="quiet"
            onClick={() => update({ ...company, monitor: undefined })}
          >
            Delete watch
          </button>
        </>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!canStart) return;
            const data = new FormData(e.currentTarget);
            const board = boardFromUrl(String(data.get("board")));
            if (!board)
              return setError(
                "Enter a hosted Greenhouse board URL without a job path or query.",
              );
            setError("");
            const start = () => update({
              ...company,
              restoredWatch: undefined,
              monitor: {
                board,
                cadence: data.get("cadence") as Config["cadence"],
                paused: false,
              },
            });
            try {
              if (firstImportedWatch) {
                if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
                  return setError("Start the local service to enable monitoring.");
                const response = await fetch("/local-watches", {
                  method: "POST", body: "null", headers: { "Content-Type": "application/json" },
                  redirect: "error", credentials: "omit", signal: AbortSignal.timeout(5000),
                }).catch(() => undefined);
                if (response?.status !== 204) return setError("Start the local service to enable monitoring.");
              }
              if (plan.monitor) await start();
              else await startWatch(start);
            } catch {
              setError(
                "Could not coordinate the first watch across tabs. Use a browser with Web Locks enabled.",
              );
            }
          }}
        >
          <label>
            Official Greenhouse board URL
            <input
              name="board"
              value={draftBoard ?? (company.restoredWatch ? "https://boards.greenhouse.io/" + company.restoredWatch.board : "")}
              onChange={e => setDraftBoard(e.target.value)}
              type="url"
              required
              placeholder="https://job-boards.greenhouse.io/harbor"
            />
          </label>
          {cadence}
          <p>
            Start to store selected role titles and IDs, board, schedule,
            posting IDs and matches in the local service. Only the board name
            goes to Greenhouse.
          </p>
          {error && <p role="alert">{error}</p>}
          <button disabled={!canStart}>
            Start watch
          </button>
        </form>
      )}
    </div>
  );
}

function MatchCard({
  navigation,
  company,
  match,
  roles,
}: {
  navigation: TargetNavigation;
  company: Company;
  match: Match;
  roles: Company["roles"];
}) {
  const { plan, save } = navigation;
  const [actions, setActions] = useContext(MatchActions)!;
  const key = plan.monitor!.token + ":" + company.id + ":" + match.source;
  const { selected, busy, error } = actions[key] ?? {};
  function update(change: MatchState) {
    setActions((old) => ({ ...old, [key]: { ...old[key], ...change } }));
  }
  const role = roles.find((r) => r.id === selected) ?? roles[0];
  const { source, title } = match;
  function finish(saved: boolean) {
    update({
      busy: false,
      error: saved
        ? undefined
        : "Could not save. Check browser storage or reload the latest plan.",
    });
  }
  async function capture() {
    update({ busy: true, selected: role.id });
    const data = await readPosting(source).catch(() => undefined);
    const latest = readWorkspace();
    const target = latest?.plan.companies.find((c) => c.id === company.id);
    const current = target?.roles.find((r) => r.id === role.id);
    if (
      !latest ||
      !target?.monitor ||
      latest.plan.monitor?.token !== plan.monitor?.token ||
      target.monitor.board !== company.monitor?.board ||
      !current?.watch ||
      !sameRole(current, role) ||
      latest.plan.monitor?.dismissed.includes(source)
    ) {
      update({
        busy: false,
        error: "The watch changed. Review the latest matches before saving.",
      });
    } else {
      finish(
        !!findOpening(latest.plan, source) ||
          await latest.save(
            savePosting(
              latest.plan,
              source,
              {
                company: target.name,
                title: data?.title ?? title,
                description: data?.description,
                location: data?.location,
              },
              { company: target, role: current },
            ),
          ),
      );
    }
  }
  return (
    <article className="record" tabIndex={-1} id={"match-" + source}>
      <strong>{title}</strong>
      {error && <p role="alert">{error}</p>}
      <p>Title matches all words in {roles.map((r) => r.title).join(" · ")}</p>
      <a href={source} rel="noreferrer" target="_blank">
        Greenhouse posting ↗
      </a>
      {roles.length > 1 && (
        <label>
          Save under
          <select
            disabled={busy}
            value={role.id}
            onChange={(e) => update({ selected: e.target.value })}
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {roleName(r)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="actions">
        <button disabled={busy} onClick={capture}>
          {busy ? "Saving…" : "Save match"}
        </button>
        <button
          disabled={busy}
          className="quiet"
          onClick={async () => {
            const monitor = plan.monitor;
            if (monitor)
              finish(
                await save({
                  ...plan,
                  monitor: {
                    ...monitor,
                    dismissed: [...monitor.dismissed, source],
                  },
                }),
              );
          }}
        >
          Dismiss
        </button>
      </div>
    </article>
  );
}

function savedSources(plan: Plan) {
  const seen = new Set(plan.restoredDismissals ?? []);
  for (const company of plan.companies) {
    for (const opening of company.openings ?? []) {
      const link = postingLink(opening.source);
      if (link?.endpoint) seen.add(link.source);
    }
  }
  return seen;
}

export function useWatchResults(navigation: TargetNavigation, companyId?: string) {
  const reports = useContext(Reports);
  const { plan } = navigation;
  const history = plan.companionHistory;
  const restored = history?.status === "available" && history.reports.flatMap(report => {
    const company = plan.companies.find(c => c.id === report.id);
    if (!company || (companyId && companyId !== report.id)) return [];
    return [(
      <section className="panel watch-report" key={JSON.stringify(report)}>
        <h2>{company.name} · Imported opening history</h2>
        <p>Greenhouse · {report.board}</p>
        {report.outcome && <p>{outcomes[report.outcome]}</p>}
        <p>Last attempt · {time(report.attempt)}<br />Last success · {time(report.success)}</p>
        {!!report.matches.length && <ul>{report.matches.map(match => (
          <li key={match.source}>
            <a href={match.source} target="_blank" rel="noreferrer">{match.title}</a>
            {" · "}{company.roles.filter(role => match.roles.includes(role.id)).map(roleName).join(" · ")}
          </li>
        ))}</ul>}
      </section>
    )];
  });
  if (!plan.monitor) return { results: restored || null };
  if (!Array.isArray(reports))
    return {
      results: <>
        {!companyId && (reports === "offline" || reports === "unsynced") && <Offline pending={reports === "unsynced"} />}
        {restored}
      </>,
    };
  const seen = savedSources(plan);
  const groups = reports.flatMap((report) => {
    const company = plan.companies.find((c) => c.id === report.id);
    if (!company?.monitor || (companyId && companyId !== company.id)) return [];
    const matches = report.matches.flatMap((match) => {
      const link = postingLink(match.source);
      if (!link?.endpoint || seen.has(link.source)) return [];
      const roles = company.roles.filter((r) => r.watch && match.roles.includes(r.id));
      if (!roles.length) return [];
      seen.add(link.source);
      return [{ match, roles }];
    });
    return [{ report, company, matches }];
  });
  const first = groups.find((group) => group.matches.length);
  const nextMatch = first && {
    caption: "Watched opening",
    title: first.matches[0].match.title,
    reason: first.company.name + " · Title matches your watch for " + first.matches[0].roles[0].title + ".",
    href: "#match-" + encodeURIComponent(first.matches[0].match.source),
    action: "Review match",
  };
  const results = groups.map(({ report, company, matches }) => {
    const paused = report.next === null;
    return (
      <section className="panel watch-report" key={report.id}>
        <h2>
          <Link href={targetUrl(company) + "&view=Openings"}>
            {company.name}
          </Link>
          {!companyId && (paused ? " · Paused" : " · Watching")}
        </h2>
        {report.outcome ? (
          <p>
            {outcomes[report.outcome]}
            {!paused && report.outcome === "failed" && " See the next due time for retries."}
          </p>
        ) : !paused && <p>Waiting for the next check.</p>}
        <small>
          Last attempt · {time(report.attempt)}
          <br />
          Last success · {time(report.success)}
          <br />
          Next due ·{" "}
          {paused
            ? "Paused"
            : report.outcome === "checking"
              ? "Checking…"
              : time(report.next)}
        </small>
        {matches.map(({ match, roles }) => (
          <MatchCard
            key={match.source}
            navigation={navigation}
            company={company}
            match={match}
            roles={roles}
          />
        ))}
      </section>
    );
  });
  return { results: <>{results}{restored}</>, nextMatch };
}
