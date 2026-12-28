import { useFit } from "./resume/FitReview";
import Link from "next/link";
import { useEffect, useState } from "react";
import { readWorkspace } from "./plan";
import { targetLink, targetUrl, type TargetNavigation } from "./readiness";
import {
  postingLink,
  findOpening,
  openings,
  readPosting,
  savePosting,
} from "./postings";

type Record = ReturnType<typeof openings>[number];

function Details({ opening }: Pick<Record, "opening">) {
  const link = postingLink(opening.source);
  return (
    <>
      {opening.location && <p>{opening.location}</p>}
      {opening.description && (
        <details>
          <summary>Job description</summary>
          <div className="response">{opening.description}</div>
        </details>
      )}
      {link?.endpoint ? (
        <a href={link.source} rel="noreferrer" target="_blank">
          Original posting ↗
        </a>
      ) : (
        <small>{opening.source}</small>
      )}
    </>
  );
}

export function PostingDetails({ opening }: Pick<Record, "opening">) {
  const { controls } = useFit(opening);
  return (
    <>
      <Details opening={opening} />
      {controls}
    </>
  );
}

function OpeningCard({
  record,
  navigation,
  visible,
}: {
  visible: boolean;
  record: Record;
  navigation: TargetNavigation;
}) {
  const { company, role, opening } = record;
  const { open, controls } = useFit(opening);
  if (!visible && !open) return null;
  return (
    <article className="record">
      <small>
        {company.name} · {opening.date}
      </small>
      <h2>{opening.title}</h2>
      <Details opening={opening} />
      {controls}
      {role && (
        <Link href={targetUrl(company, role) + "&view=Openings#opening-" + opening.id}>
          View application options
        </Link>
      )}
      {role && (
        <Link {...targetLink(navigation, company, role)}>
          Continue company setup
        </Link>
      )}
    </article>
  );
}

const storageError = "Could not save. Check browser storage and try again.";

export type IntakePageProps = TargetNavigation & {
  setHasDraft: (present: boolean) => void;
};

export default function Intake({
  navigation,
  setHasDraft,
  inbox = false,
  companyId,
}: {
  navigation: TargetNavigation;
  setHasDraft?: IntakePageProps["setHasDraft"];
  inbox?: boolean;
  companyId?: string;
}) {
  const { plan, save } = navigation;
  const [value, setValue] = useState("");
  const hasDraft = !!value;
  useEffect(() => {
    if (!hasDraft || !setHasDraft) return;
    setHasDraft(true);
    return () => setHasDraft(false);
  }, [hasDraft, setHasDraft]);
  const [reading, setReading] = useState("");
  const [feedback, setFeedback] = useState<
    string | { source: string; saved?: boolean }
  >("");
  const pending = plan.pendingLinks ?? [];
  const record =
    typeof feedback !== "string" && findOpening(plan, feedback.source);

  function status() {
    if (typeof feedback === "string") return feedback;
    if (record) return feedback.saved ? "Opening saved." : "Already saved.";
    if (!pending.includes(feedback.source)) return "Link removed.";
    return postingLink(feedback.source)?.endpoint
      ? "Posting unavailable or incomplete. Link saved for retry."
      : "Link saved for retry. Only Greenhouse job board links can be read.";
  }
  const message = status();
  const results = [
    ...pending.filter((source) => source !== reading),
    ...openings(plan).filter((item) => item.company.id !== companyId),
  ];
  const match =
    typeof feedback !== "string" && (record ? record.opening.id : feedback.source);
  const index = results.findIndex(
    (item) => (typeof item === "string" ? item : item.opening.id) === match,
  );
  if (index > 0) results.unshift(...results.splice(index, 1));

  async function capture(input: string, action: "submit" | "retry") {
    if (reading) return;
    const link = postingLink(input);
    if (!link)
      return setFeedback(
        "Enter a public HTTP or HTTPS posting URL without credentials.",
      );
    const { source } = link;
    const existing = findOpening(plan, source);
    if (
      !existing &&
      !pending.includes(source) &&
      !save({ ...plan, pendingLinks: [source, ...pending] })
    )
      return setFeedback(storageError);
    if (action === "submit") setValue("");
    if (existing || !link.endpoint) return setFeedback({ source });
    setReading(source);
    setFeedback("Reading posting…");
    try {
      const data = await readPosting(source).catch(() => undefined);
      // The user may have edited their plan, removed this link or saved it elsewhere.
      const latest = readWorkspace();
      if (!latest) return setFeedback(storageError);
      if (
        !data ||
        findOpening(latest.plan, source) ||
        !latest.plan.pendingLinks?.includes(source)
      )
        return setFeedback({ source });
      if (!latest.save(savePosting(latest.plan, source, data)))
        return setFeedback(storageError);
      setFeedback({ source, saved: true });
    } finally {
      setReading("");
    }
  }

  return (
    <section className="panel intake">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void capture(value, "submit");
        }}
      >
        <label htmlFor="posting">Paste a job URL</label>
        <div className="actions">
          <input
            id="posting"
            type="url"
            autoComplete="off"
            placeholder="https://job-boards.greenhouse.io/…"
            required
            readOnly={!!reading}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onPaste={(event) => {
              if (reading) return;
              const text = event.clipboardData.getData("text").trim();
              if (!postingLink(text)) return;
              event.preventDefault();
              setValue(text);
              void capture(text, "submit");
            }}
          />
          <button disabled={!!reading}>Save link</button>
        </div>
        <small>
          Public Greenhouse links are read on paste. Other links stay in this
          browser for retry.
        </small>
      </form>
      <div aria-live="polite">{message && <p>{message}</p>}</div>
      {record && companyId === record.company.id && (
        <Link {...targetLink(navigation, record.company, record.role)}>
          {record.opening.title} · Continue company setup
        </Link>
      )}
      {results.map((item) =>
        typeof item !== "string" ? (
          <OpeningCard
            key={item.opening.id}
            record={item}
            navigation={navigation}
            visible={inbox || item.opening.id === match}
          />
        ) : (
          <article className="record" key={item}>
            <strong>Needs retry</strong>
            <p>{item}</p>
            <div className="actions">
              <button
                type="button"
                disabled={!!reading}
                onClick={() => void capture(item, "retry")}
              >
                Retry
              </button>
              <button
                type="button"
                className="quiet"
                disabled={!!reading}
                onClick={() => {
                  setFeedback(
                    save({
                      ...plan,
                      pendingLinks: pending.filter((url) => url !== item),
                    })
                      ? "Link removed."
                      : storageError,
                  );
                }}
              >
                Remove link
              </button>
            </div>
          </article>
        ),
      )}
    </section>
  );
}
