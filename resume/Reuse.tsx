import { sharedWrites } from "./sharedWrites";
import { useLayoutEffect, useRef, useState } from "react";
import {
  sharedRecords,
  newStory,
  type Change,
  type Draft,
  type Role,
} from "./store";

async function readForReuse(setStatus: (message: string) => void) {
  if (sharedWrites.pending) {
    setStatus("Finish saving shared edits in Profile or Work Experience first.");
    return;
  }
  setStatus("");
  return sharedRecords();
}

export function useSharedPicker() {
  const [shared, setShared] = useState<Draft>();
  const [status, setStatus] = useState("");

  const request = useRef<symbol | null>(null);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    return () => {
      request.current = null;
    };
  }, []);

  function invalidate() {
    request.current = null;
    setBusy(false);
  }

  async function load(apply?: () => void) {
    if (request.current) return;
    const id = Symbol();
    request.current = id;
    setBusy(true);
    let current;
    try {
      current = await readForReuse(setStatus);
    } catch {
      if (request.current !== id) return;
      invalidate();
      setShared(undefined);
      setStatus("Could not load shared records. Check storage and retry.");
      return;
    }
    if (request.current !== id) return;
    invalidate();
    if (apply && current && shared?.revision === current.revision) {
      apply();
      setShared(undefined);
      return;
    }
    setShared(current);
    if (apply && current)
      setStatus("Shared records changed. Review the updated choices and try again.");
  }

  return {
    shared,
    status,
    setStatus,
    busy,
    load,
    close() {
      invalidate();
      setShared(undefined);
      setStatus("");
    },
    refresh(draft: Draft) {
      invalidate();
      setShared((open) => open && draft);
    },
  };
}

function copyProfile({
  name,
  email,
  phone,
  location,
  authorization,
  links,
  custom,
}: Draft["template"]) {
  return structuredClone({
    name,
    email,
    phone,
    location,
    authorization,
    links,
    custom,
  });
}

function addRole(draft: Draft, employer: string, role: Role) {
  let company = draft.companies.find((c) => c.employer === employer);
  if (!company) {
    company = { id: crypto.randomUUID(), employer, roles: [] };
    draft.companies.push(company);
  }
  const { title, team, location, dates, period, stories } = role;
  company.roles.push({
    id: crypto.randomUUID(),
    title,
    team,
    location,
    dates,
    period,
    stories: stories.map(
      ({ title, context, contribution, outcome, wording }) => ({
        ...newStory(),
        title,
        context,
        contribution,
        outcome,
        wording,
      }),
    ),
  });
}

export function CopyProfile({
  change,
  data,
}: {
  change: Change;
  data: Draft["template"];
}) {
  const { shared, status, setStatus, busy, load, close, refresh } = useSharedPicker();
  return (
    <>
      <button disabled={busy} onClick={() => load()}>
        Use current shared profile
      </button>
      {shared && (
        <div className="card">
          <p>
            Replace this draft’s profile, links and custom fields with these
            shared details?
          </p>
          <p className="response">
            {Object.values(copyProfile(shared.template))
              .flatMap((value) =>
                typeof value === "string"
                  ? value
                  : value.map((row) => row.label + " · " + row.value),
              )
              .filter(Boolean)
              .join("\n") || "Shared profile is empty."}
          </p>
          <button
            disabled={busy}
            onClick={() =>
              load(() =>
                change((d) =>
                  Object.assign(d.template, copyProfile(shared.template)),
                ),
              )
            }
          >
            Replace draft profile
          </button>
          <button onClick={close}>Cancel</button>
        </div>
      )}
      <button
        onClick={async () => {
          try {
            const draft = await readForReuse(setStatus);
            if (!draft) return;
            if (
              !confirm(
                "Replace shared Profile, including all links and custom fields, with this draft’s profile?",
              )
            )
              return;
            Object.assign(draft.template, copyProfile(data));
            draft.revision++;
            refresh(await sharedRecords(draft));
            setStatus("Shared profile updated.");
          } catch {
            setStatus("Shared profile could not be updated. Reload and retry.");
          }
        }}
      >
        Update shared profile
      </button>
      <small role="status">{status}</small>
    </>
  );
}

export function ShareRole({
  onShared,
  role,
  employer,
}: {
  role: Role;
  employer: string;
  onShared: (draft: Draft) => void;
}) {
  const [status, setStatus] = useState("");
  return (
    <>
      <button
        disabled={!employer.trim() || !(role.title.trim() || role.team.trim())}
        onClick={async () => {
          if (
            !confirm(
              "Add this role and its stories to shared Work Experience? Source excerpts and approvals stay with this resume.",
            )
          )
            return;
          try {
            const draft = await readForReuse(setStatus);
            if (!draft) return;
            addRole(draft, employer, role);
            draft.revision++;
            onShared(await sharedRecords(draft));
            setStatus("Role added to Work Experience.");
          } catch {
            setStatus("Could not add role. Check storage and retry.");
          }
        }}
      >
        Save role to Work Experience
      </button>
      <small role="status">{status}</small>
    </>
  );
}

export function UseRole({
  change,
  picker,
}: {
  change: Change;
  picker: ReturnType<typeof useSharedPicker>;
}) {
  const { shared, status, busy, load, close } = picker;
  return (
    <>
      <button disabled={busy} onClick={() => load()}>Copy from Work Experience</button>
      {status && <small role="alert">{status}</small>}
      {shared && (
        <div className="card">
          {!shared.companies.length && <p>No shared roles yet.</p>}
          {shared.companies.map((c) =>
            c.roles.map((role) => (
              <div key={role.id}>
                <button
                  disabled={busy}
                  onClick={() =>
                    load(() => change((d) => addRole(d, c.employer, role)))
                  }
                >
                  Copy{" "}
                  {[c.employer, role.title, role.team, role.dates]
                    .filter(Boolean)
                    .join(" · ")}{" "}
                  ({role.stories.length} stories)
                </button>
                {!!role.stories.length && (
                  <details>
                    <summary>Review stories</summary>
                    {role.stories.map((story) => (
                      <p key={story.id} className="response">
                        {[story.title, story.wording, story.context, story.contribution, story.outcome]
                          .filter(Boolean)
                          .join("\n")}
                      </p>
                    ))}
                  </details>
                )}
              </div>
            )),
          )}
          <button onClick={close}>Cancel</button>
        </div>
      )}
    </>
  );
}
