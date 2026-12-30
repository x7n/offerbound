import { useEffect, useRef } from "react";
import type { Prompt } from "./interviews";

export function PracticePrompt({ question, busy, unsaved, close }: {
  question: Prompt;
  busy: boolean;
  unsaved: boolean;
  close: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.parentElement?.scrollIntoView({ block: "start" });
  }, [question.id]);
  return (
    <>
      <div className="actions spread">
        <span className="cap">{question.type} · Question v{question.version ?? 1}</span>
        <button onClick={close} disabled={busy}>
          {unsaved ? "Discard local copy and return to questions" : "Back to questions"}
        </button>
      </div>
      <h2 ref={heading} tabIndex={-1} className="response">{question.text}</h2>
      {question.detail && <p className="response">{question.detail}</p>}
    </>
  );
}
