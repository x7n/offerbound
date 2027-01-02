import { useEffect, useRef, useState, type ReactNode } from "react";
import { displayedQuestionType, type Prompt } from "./interviews";
import styles from "./Answer.module.css";

export function PracticePrompt({ question, busy, unsaved, close, children }: {
  question: Prompt;
  busy: boolean;
  unsaved: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const prompt = useRef<HTMLParagraphElement>(null);
  const [longTitle, setLongTitle] = useState(false);
  const design = question.type === "System design";
  const detail = !!question.detail.trim();
  useEffect(() => {
    const title = heading.current!;
    const header = title.parentElement!.parentElement!;
    title.focus({ preventScroll: true });
    header.parentElement?.scrollIntoView({ block: "start" });
    const observer = new ResizeObserver(() => {
      header.parentElement?.style.setProperty("--offset", header.offsetHeight + 12 + "px");
      setLongTitle(title.scrollHeight > title.clientHeight + 1);
    });
    observer.observe(header);
    observer.observe(title);
    return () => observer.disconnect();
  }, [question.id]);
  return (
    <>
      <button onClick={close} disabled={busy}>
        {unsaved ? "Discard local copy and return to questions" : "Back to questions"}
      </button>
      <div className={styles.heading + (design ? " " + styles.sticky : "")}>
        <span className="cap">{displayedQuestionType(question)} · Question v{question.version ?? 1}</span>
        <div className={styles.line}>
          <h2 ref={heading} tabIndex={-1} className="response">{question.text}</h2>
          {design && detail && <button onClick={() => {
            prompt.current?.focus({ preventScroll: true });
            prompt.current?.scrollIntoView();
          }}>Read prompt</button>}
        </div>
      </div>
      {design && longTitle && <p className={styles.prompt}>{question.text}</p>}
      {detail && <p ref={prompt} tabIndex={-1} className={styles.prompt}>{question.detail}</p>}
      {children}
    </>
  );
}
