import type { Progress } from "./events";
export type Scan = {
  label: string;
  storyIds?: string[];
  importing: boolean;
  started: boolean;
  streaming: boolean;
  cards: Exclude<Progress, { type: "started" }>[];
};
export function Live({ scan }: { scan: Scan }) {
  return (
    <div className="live" aria-label="Draft in progress">
      {(scan.cards.length ? scan.cards : [null]).map((card, index) => (
        <article
          key={index}
          className={
            "section" +
            (index === Math.max(0, scan.cards.length - 1) ? " running" : "")
          }
        >
          <div className="actions">
            {index === Math.max(0, scan.cards.length - 1) && (
              <span aria-hidden="true" className="orb3 mini" />
            )}
            <strong>
              {scan.label}
              {card?.type === "story" && " · Story " + (card.index + 1)}
            </strong>
          </div>
          {card &&
            Object.entries(card.fields).map(
              ([key, text]) =>
                text &&
                key !== "excerpt" && (
                  <p key={key} className="response">
                    <strong>
                      {key === "wording"
                        ? "Resume wording"
                        : key[0].toUpperCase() + key.slice(1)}
                    </strong>{" "}
                    · {text}
                  </p>
                ),
            )}
          <small>
            {!scan.started
              ? "Starting request…"
              : scan.streaming
                ? "Draft preview · Waiting for validation"
                : "Codex is working. Text appears when the request completes."}
          </small>
        </article>
      ))}
    </div>
  );
}
