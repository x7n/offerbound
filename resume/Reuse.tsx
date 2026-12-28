import { sharedWrites } from "./sharedWrites";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  sharedRecords,
  newStory,
  type Change,
  type Draft,
  type Role,
} from "./store";

export const PendingDraftCopies =
  createContext<Dispatch<SetStateAction<number>> | null>(null);

type Operation = "load" | "copy" | "share";

export function useSharedPicker() {
  const [shared, setShared] = useState<Draft>();
  const [status, setStatus] = useState("");

  const request = useRef<symbol | null>(null);
  const [operation, setOperation] = useState<Operation>();
  const setPendingCopies = useContext(PendingDraftCopies);
  useLayoutEffect(() => {
    if (operation !== "copy" || !setPendingCopies) return;
    setPendingCopies((count) => count + 1);
    return () => setPendingCopies((count) => count - 1);
  }, [operation, setPendingCopies]);
  useLayoutEffect(() => {
    return () => {
      request.current = null;
    };
  }, []);

  function invalidate() {
    request.current = null;
    setOperation(undefined);
  }

  async function run(
    direction: Operation,
    action: (current: Draft) => void | Promise<void>,
    report = setStatus,
  ) {
    if (request.current) return;
    if (sharedWrites.pending) {
      setShared(undefined);
      report("Finish saving shared edits in Profile or Work Experience first.");
      return;
    }
    const id = Symbol();
    request.current = id;
    setOperation(direction);
    report("");
    try {
      const current = await sharedRecords();
      if (request.current === id) await action(current);
    } catch {
      if (request.current !== id) return;
      setShared(undefined);
      report("Could not load shared records. Check storage and retry.");
    } finally {
      if (request.current === id) invalidate();
    }
  }

  return {
    shared,
    status,
    busy: !!operation,
    sharing: operation === "share",
    share(edit: (draft: Draft) => boolean, success: string, failure: string, report = setStatus) {
      return run("share", async (draft) => {
        if (!edit(draft)) return;
        draft.revision++;
        try {
          const saved = await sharedRecords(draft);
          setShared((open) => open && saved);
          report(success);
        } catch {
          report(failure);
        }
      }, report);
    },
    load(apply?: () => void) {
      return run(apply ? "copy" : "load", (current) => {
        if (apply && shared?.revision === current.revision) {
          apply();
          setShared(undefined);
          return;
        }
        setShared(current);
        if (apply)
          setStatus("Shared records changed. Review the updated choices and try again.");
      });
    },
    close() {
      invalidate();
      setShared(undefined);
      setStatus("");
    },
  };
}

function profileFields({
  name,
  email,
  phone,
  location,
  authorization,
  links,
  custom,
}: Draft["template"]) {
  return {
    name,
    email,
    phone,
    location,
    authorization,
    links,
    custom,
  };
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
  const profile = profileFields(data);
  return <ProfileActions key={JSON.stringify(profile)} profile={profile} change={change} />;
}

function ProfileActions({
  change,
  profile,
}: {
  change: Change;
  profile: ReturnType<typeof profileFields>;
}) {
  const { shared, status, busy, sharing, share, load, close } = useSharedPicker();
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
            {Object.values(profileFields(shared.template))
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
                  Object.assign(d.template, structuredClone(profileFields(shared.template))),
                ),
              )
            }
          >
            Replace draft profile
          </button>
          <button disabled={sharing} onClick={close}>Cancel</button>
        </div>
      )}
      <button
        disabled={busy}
        onClick={() =>
          share(
            (draft) => {
              if (!confirm(
                "Replace shared Profile, including all links and custom fields, with this draft’s profile?",
              )) return false;
              Object.assign(draft.template, structuredClone(profile));
              return true;
            },
            "Shared profile updated.",
            "Shared profile could not be updated. Reload and retry.",
          )
        }
      >
        Update shared profile
      </button>
      <small role="status">{status}</small>
    </>
  );
}

export function ShareRole({
  picker,
  role,
  employer,
}: {
  role: Role;
  employer: string;
  picker: ReturnType<typeof useSharedPicker>;
}) {
  const [status, setStatus] = useState("");
  return (
    <>
      <button
        disabled={picker.busy || !employer.trim() || !(role.title.trim() || role.team.trim())}
        onClick={() => {
          if (!confirm(
            "Add this role and its stories to shared Work Experience? Source excerpts and approvals stay with this resume.",
          )) return;
          return picker.share(
            (draft) => {
              addRole(draft, employer, role);
              return true;
            },
            "Role added to Work Experience.",
            "Could not add role. Check storage and retry.",
            setStatus,
          );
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
  const { shared, status, busy, sharing, load, close } = picker;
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
          <button disabled={sharing} onClick={close}>Cancel</button>
        </div>
      )}
    </>
  );
}
