import Link from "next/link";
import { useEffect, useState } from "react";
import { filterHash, type Application } from "./interviews";
import type { Company } from "./plan";
import { deletionChannel } from "./resume/channels";
import { library, type Resume } from "./resume/store";

export function VersionPicker({ opening }: { opening?: string }) {
  const [rows, setRows] = useState<Resume[] | null>();
  useEffect(() => {
    const channel = new BroadcastChannel(deletionChannel);
    const deleted = new Set<string>();
    let active = true;
    channel.onmessage = ({ data }) => {
      deleted.add(data);
      setRows((current) => current?.filter((row) => row.id !== data) ?? current);
    };
    library()
      .then((records) => {
        if (active) setRows(records.filter((row) => !deleted.has(row.id)));
      })
      .catch(() => {
        if (active) setRows(null);
      });
    return () => {
      active = false;
      channel.close();
    };
  }, []);
  const options = rows?.flatMap(
    ({ id, draft }) =>
      draft.versions?.map(({ name, versionId }, index) => {
        const label = (name || "Saved resume") + " · Version " + (index + 1);
        return (
          <option
            key={JSON.stringify([id, versionId])}
            value={JSON.stringify({
              lifetime: draft.lifetime,
              submitted: { resumeId: id, versionId, label, number: index + 1 },
            })}
          >
            {label} · {versionId.slice(0, 8)}
            {opening &&
              draft.tailoredFrom?.openingId === opening &&
              " · Tailored for this opening"}
          </option>
        );
      }) ?? [],
  );
  return (
    <label>
      Resume submitted (optional)
      <select name="submitted" disabled={!options?.length}>
        <option value="">No version recorded</option>
        {options}
      </select>
      <small>
        {rows === null
          ? "Resume library unavailable. Retry later."
          : !rows
            ? "Loading versions…"
            : !options?.length
              ? "Save a version in Resume to link it here."
              : "Choose the saved version you sent. This link stays fixed."}
      </small>
    </label>
  );
}

export function SubmittedResume({
  company,
  app,
  fromOpening,
  filter,
  list,
  listRole,
  interview,
}: {
  company: Company;
  app: Application;
  fromOpening?: string;
  filter: string;
  list?: "global" | "company";
  listRole?: string;
  interview?: string;
}) {
  const sent = app.submitted;
  if (!sent) return null;
  const params = new URLSearchParams({
    company: company.id,
    role: app.role,
    application: app.id,
    resume: sent.resumeId,
    version: sent.versionId,
  });
  if (fromOpening) params.set("fromOpening", fromOpening);
  if (list) params.set("list", list);
  if (listRole) params.set("listRole", listRole);
  if (interview) params.set("interview", interview);
  return (
    <small className="submitted-resume">
      Submitted resume
      <Link href={"/experience?" + params + filterHash(filter)}>
        {sent.label} · {sent.versionId.slice(0, 8)}
      </Link>
    </small>
  );
}
