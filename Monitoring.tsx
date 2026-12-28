import Link from "next/link";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { readWorkspace, type Company, type Plan } from "./plan";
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

type Snapshot = { body: string; reports?: Report[] };
const Reports = createContext<Report[] | "pending" | "offline" | "oversized">(
  "pending",
);
export function Monitoring({
  plan,
  children,
  probe,
}: {
  plan: Plan;
  children: ReactNode;
  probe: boolean;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const { body, oversized } = syncBody(plan);
  useEffect(() => {
    if (body === "null" && !probe) return;
    let stale = false;
    let timer: number;
    async function refresh() {
      let reports: Report[] | undefined;
      try {
        if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
          throw Error();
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
        if (response.ok)
          reports = response.status === 204 ? [] : await response.json();
      } catch {
        /* The local service may be stopped. */
      }
      if (!stale) {
        if (reports?.length === 0 && body !== "null" && !oversized) {
          const latest = readWorkspace();
          if (
            latest?.plan.monitor &&
            !latest.plan.companies.some((c) => c.monitor) &&
            syncBody(latest.plan).body === body
          )
            latest.save({
              ...latest.plan,
              monitor: { ...latest.plan.monitor, cleared: true },
            });
        }
        setSnapshot({ body, reports });
        timer = window.setTimeout(refresh, reports?.length ? 5000 : 30000);
      }
    }
    void refresh();
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [body, probe, oversized]);
  return (
    <Reports.Provider
      value={
        oversized
          ? "oversized"
          : snapshot?.body !== body
            ? "pending"
            : (snapshot.reports ?? "offline")
      }
    >
      {oversized && (
        <p role="alert">
          Watch settings exceed the 64 KiB limit. Other changes are pending.
          The last synced schedules may still run.{" "}
          {snapshot?.body === body && snapshot.reports
            ? "Pauses and deletions synced."
            : "Pauses and deletions are pending."}{" "}
          Remove watches or deselect roles to sync all changes.
        </p>
      )}
      {children}
    </Reports.Provider>
  );
}

const offline =
  "Local service unavailable. Changes are pending. The last synced schedule may still run. Reconnect with npm run local on this port.";
const outcomes = {
  checking: "Checking the board…",
  failed:
    "Check failed. Previous matches kept. See the next due time for retries.",
  found: "New matches found at the last check.",
  empty: "No new matches at the last check.",
};
function time(date?: number | null) {
  return date ? new Date(date).toLocaleString() : "None";
}

export function Controls({ company, update, plan }: Context) {
  const reports = useContext(Reports);
  const settings = company.monitor;
  const [error, setError] = useState("");
  const followed = company.roles.some((r) => r.watch);
  const cadence = (
    <label>
      Company frequency
      <select
        name="cadence"
        value={settings?.cadence}
        onChange={(e) =>
          settings &&
          update({
            ...company,
            monitor: {
              ...settings,
              cadence: e.target.value as Config["cadence"],
            },
          })
        }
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
      {plan.monitor?.cleared && <p>No watches scheduled.</p>}
      {reports === "pending" && <p>Syncing watch…</p>}
      {reports === "offline" && (
        <p>
          {settings || (plan.monitor && !plan.monitor.cleared)
            ? offline
            : "Live monitoring and alerts are unavailable here. Run npm run local to monitor openings."}
        </p>
      )}
      {settings ? (
        <>
          <a
            href={"https://job-boards.greenhouse.io/" + settings.board}
            target="_blank"
            rel="noreferrer"
          >
            Greenhouse · {settings.board} ↗
          </a>
          {cadence}
          {!followed && <p>Paused until you select a role.</p>}
          <div className="actions">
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
            <button
              className="quiet"
              onClick={() => update({ ...company, monitor: undefined })}
            >
              Delete watch
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const board =
              /^https:\/\/(?:job-)?boards\.greenhouse\.io\/([a-z0-9_-]{1,100})\/?$/i.exec(
                String(data.get("board")).trim(),
              )?.[1];
            if (!board)
              return setError(
                "Enter a hosted Greenhouse board URL without a job path or query.",
              );
            setError("");
            update({
              ...company,
              monitor: {
                board,
                cadence: data.get("cadence") as Config["cadence"],
                paused: false,
              },
            });
          }}
        >
          <label>
            Official Greenhouse board URL
            <input
              name="board"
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
          <button disabled={!followed || !Array.isArray(reports)}>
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
  selected,
  select,
}: {
  navigation: TargetNavigation;
  company: Company;
  match: Match;
  selected?: string;
  select: (id: string) => void;
}) {
  const { plan, save, onSaveError } = navigation;
  const [busy, setBusy] = useState(false);
  const roles = company.roles.filter(
    (r) => r.watch && match.roles.includes(r.id),
  );
  const role = roles.find((r) => r.id === selected) ?? roles[0];
  const { source, title } = match;
  if (!role || !postingLink(source)?.endpoint || findOpening(plan, source))
    return null;
  function finish(saved: boolean) {
    onSaveError(
      saved
        ? ""
        : "Could not save. Check browser storage or reload the latest plan.",
    );
  }
  async function capture() {
    setBusy(true);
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
      onSaveError(
        "The watch changed. Review the latest matches before saving.",
      );
    } else {
      finish(
        !!findOpening(latest.plan, source) ||
          latest.save(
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
    setBusy(false);
  }
  return (
    <article className="record">
      <strong>{title}</strong>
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
            onChange={(e) => select(e.target.value)}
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
          onClick={() => {
            const monitor = plan.monitor;
            if (monitor)
              finish(
                save({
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

export function WatchResults({
  navigation,
  companyId,
}: {
  navigation: TargetNavigation;
  companyId?: string;
}) {
  const reports = useContext(Reports);
  const { plan } = navigation;
  const [choices, setChoices] = useState<Record<string, string>>({});
  if (!plan.monitor || plan.monitor.cleared) return null;
  if (!Array.isArray(reports))
    return reports === "offline" && !companyId ? <p>{offline}</p> : null;
  const seen = new Set<string>();
  return reports.map((report) => {
    const company = plan.companies.find((c) => c.id === report.id);
    if (!company?.monitor || (companyId && companyId !== company.id))
      return null;
    const paused = report.next === null;
    return (
      <section className="panel watch-report" key={report.id}>
        <h2>
          <Link href={targetUrl(company) + "&view=Openings"}>
            {company.name}
          </Link>{" "}
          · {paused ? "Paused" : "Watching"}
        </h2>
        <p>
          {report.outcome
            ? outcomes[report.outcome]
            : "Waiting for the next check."}
        </p>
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
        {report.matches.map((match) => {
          if (seen.has(match.source)) return null;
          seen.add(match.source);
          const key = company.id + ":" + match.source;
          return (
            <MatchCard
              key={match.source}
              navigation={navigation}
              company={company}
              match={match}
              selected={choices[key]}
              select={(id) => setChoices((old) => ({ ...old, [key]: id }))}
            />
          );
        })}
      </section>
    );
  });
}
