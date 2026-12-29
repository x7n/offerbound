import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { currentPart, type useUploadScan } from "./Scanning";

const titles = {
  profile: "Profile",
  experience: "Experience",
  education: "Education",
  skills: "Skills",
  summary: "Summary",
  sections: "Other sections",
};
const scrollKeys = ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "];

function motion() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

export function FollowProgress({ label, progress, target }: {
  label: string;
  progress: unknown;
  target?: string;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [following, setFollowing] = useState(true);

  function pause() {
    setFollowing(false);
    window.scrollTo({ top: window.scrollY, behavior: "instant" });
  }

  useLayoutEffect(() => {
    if (!following) return;
    const active = target && document.getElementById(target);
    (active || button.current)?.scrollIntoView({ block: "center", behavior: motion() });
  }, [following, progress, target]);

  useLayoutEffect(() => {
    if (!following) return;
    function interrupt(event: Event) {
      if (event instanceof KeyboardEvent && !scrollKeys.includes(event.key)) return;
      if (event.target === button.current &&
          (event.type === "pointerdown" || event.type === "focusin" ||
            (event instanceof KeyboardEvent && event.key === " "))) return;
      pause();
    }
    const events = ["wheel", "touchmove", "pointerdown", "focusin", "keydown"];
    for (const name of events) window.addEventListener(name, interrupt, true);
    return () => {
      for (const name of events) window.removeEventListener(name, interrupt, true);
    };
  }, [following]);

  return (
    <button type="button" ref={button} aria-pressed={following}
      onClick={() => following ? pause() : setFollowing(true)}>
      {following ? "Following " : "Follow "}{label}
    </button>
  );
}

export function ScanFlow({
  upload,
  stop,
  children,
}: {
  upload: ReturnType<typeof useUploadScan>;
  stop: () => void;
  children: ReactNode;
}) {
  const { running, status, view, review } = upload;
  const [paused, setPaused] = useState<typeof upload.run>();
  const [expanded, setExpanded] = useState(0);
  const activity = running || (!!review && expanded !== upload.run);
  const following = activity && paused !== upload.run;
  const area = useRef<HTMLDivElement>(null);
  const part = currentPart(view);
  const target = part ?? (review ? "evaluation" : undefined);
  const last = view?.fields.at(-1);
  function pause() {
    if (!following || !running) return;
    setPaused(upload.run);
    const node = area.current;
    if (node) node.scrollTo({ top: node.scrollTop, behavior: "instant" });
  }
  useLayoutEffect(() => {
    const node = area.current;
    if (!node || !following || !target) return;
    const panel = node.querySelector<HTMLElement>(
      '[data-section="' + target + '"]',
    );
    if (!panel) return;
    const offset = node.getBoundingClientRect().top;
    let top = panel.getBoundingClientRect().top - offset + node.scrollTop - 6;
    if (panel instanceof HTMLDetailsElement) panel.open = true;
    if (review?.finding) {
      const final = panel.querySelector("article:last-child");
      if (final)
        top = Math.max(
          top,
          final.getBoundingClientRect().top - offset + node.scrollTop - 6,
        );
    }
    const field = Array.from(
      panel.querySelectorAll<HTMLElement>("[data-preview] dd, [data-evaluation-preview]"),
    ).at(-1);
    if (field)
      top = Math.max(
        top,
        field.getBoundingClientRect().bottom -
          offset +
          node.scrollTop -
          node.clientHeight +
          16,
      );
    node.scrollTo({
      top,
      behavior: motion(),
    });
  }, [target, following, last, review?.preview, review?.finding, review?.note]);
  return (
    <>
      {running ? (
        <div className="section running activity">
          <span className="orb3" aria-hidden="true" />
          <div role="status">
            <small>{status}</small>
            <strong>
              {part
                ? "Extracting " + titles[part]
                : review?.pending
                  ? "Evaluating experience"
                  : "Starting scan"}
            </strong>
            {review?.preliminary && part && (
              <small>Preliminary evaluation ready below</small>
            )}
          </div>
          <div className="actions">
            <button
              aria-pressed={following}
              onClick={() => (following ? pause() : setPaused(undefined))}
            >
              {following ? "Following scan" : "Follow scan"}
            </button>
            <button onClick={stop}>Stop scan</button>
          </div>
        </div>
      ) : (
        status && <p role="status">{status}</p>
      )}
      <div
        ref={area}
        className={activity ? "scan-viewport" : undefined}
        onClick={(event) => {
          if (!running && activity && (event.target as Element).closest("button, input, textarea, select"))
            setExpanded(upload.run);
        }}
        role={activity ? "region" : undefined}
        aria-label={activity ? "Resume sections" : undefined}
        tabIndex={activity ? 0 : undefined}
        onWheel={pause}
        onTouchMove={pause}
        onPointerDown={pause}
        onFocusCapture={pause}
        onKeyDown={(e) => {
          if (scrollKeys.includes(e.key)) pause();
        }}
      >
        {children}
        {review && (
          <section
            data-section="evaluation"
            className={
              "section evaluation" + (review.pending ? " running" : "")
            }
          >
            <span className="cap">
              Baseline · {review.version ?? upload.version} · Experience only
            </span>
            <h2>
              {review.pending && (
                <span className="orb3 mini" aria-hidden="true" />
              )}
              Resume evaluation
            </h2>
            {(review.pending || review.finding) && (
              <small>
                Only validated stories are reviewed. Unrecognized experience may
                be omitted.
              </small>
            )}
            {review.preliminary && (
              <article className="card">
                <strong>Preliminary · Local scope and impact check</strong>
                <p>{review.preliminary}</p>
              </article>
            )}
            {review.pending && review.preview && (
              <p data-evaluation-preview>Unverified preview · {review.preview}</p>
            )}
            {review.finding ? (
              <article className="card">
                <strong>
                  {review.partial ? "Partial review" : "Validated experience review"} ·
                  Overall
                </strong>
                <p>{review.finding}</p>
                <q>{review.excerpt}</q>
                <small>
                  {review.count} validated{" "}
                  {review.count === 1 ? "story" : "stories"}.{" "}
                  {review.partial ? "Some information may have stayed local. " : ""}
                  {upload.changed
                    ? "This review covers the original scan. Later edits have not been evaluated."
                    : "Review of the original scan."}
                </small>
              </article>
            ) : (
              <p>
                {review.note ??
                  (review.pending
                    ? review.partial
                      ? "Partial review · Some information may have stayed local."
                      : "Reviewing experience…"
                    : "Waiting for validated experience…")}
              </p>
            )}
          </section>
        )}
      </div>
    </>
  );
}
