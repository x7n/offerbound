import { sharedWrites } from "./sharedWrites";
import { useState } from "react";
import {
  sharedRecords,
  newStory,
  type Change,
  type Draft,
  type Role,
} from "./store";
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
  const [shared, setShared] = useState<Draft>();
  const [status, setStatus] = useState("");
  return (
    <>
      <button
        onClick={async () => {
          try {
            setShared(await sharedRecords());
            setStatus("");
          } catch {
            setStatus("Unable to read shared profile.");
          }
        }}
      >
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
            onClick={() => {
              change((d) =>
                Object.assign(d.template, copyProfile(shared.template)),
              );
              setShared(undefined);
            }}
          >
            Replace draft profile
          </button>
          <button onClick={() => setShared(undefined)}>Cancel</button>
        </div>
      )}
      <button
        onClick={async () => {
          try {
            const draft = await sharedRecords();
            if (
              !confirm(
                "Replace shared Profile, including all links and custom fields, with this draft’s profile?",
              )
            )
              return;
            Object.assign(draft.template, copyProfile(data));
            draft.revision++;
            if (sharedWrites.pending) {
              setStatus(
                "Finish saving shared edits in Profile or Work Experience first.",
              );
              return;
            }
            await sharedRecords(draft);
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
  role,
  employer,
}: {
  role: Role;
  employer: string;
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
            const draft = await sharedRecords();
            addRole(draft, employer, role);
            draft.revision++;
            if (sharedWrites.pending) {
              setStatus(
                "Finish saving shared edits in Profile or Work Experience first.",
              );
              return;
            }
            await sharedRecords(draft);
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

export function UseRole({ change }: { change: Change }) {
  const [shared, setShared] = useState<Draft>();
  const [error, setError] = useState(false);
  return (
    <>
      <button
        onClick={async () => {
          try {
            setShared(await sharedRecords());
            setError(false);
          } catch {
            setError(true);
          }
        }}
      >
        Copy from Work Experience
      </button>
      {error && <small role="alert">Could not load shared roles.</small>}
      {shared && (
        <div className="card">
          {!shared.companies.length && <p>No shared roles yet.</p>}
          {shared.companies.map((c) =>
            c.roles.map((role) => (
              <button
                key={role.id}
                onClick={() => {
                  change((d) => addRole(d, c.employer, role));
                  setShared(undefined);
                }}
              >
                Copy{" "}
                {[c.employer, role.title, role.team, role.dates]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                ({role.stories.length} stories)
              </button>
            )),
          )}
          <button onClick={() => setShared(undefined)}>Cancel</button>
        </div>
      )}
    </>
  );
}
