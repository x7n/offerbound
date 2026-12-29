import { useUnfinished } from "./Unfinished";
import { useState } from "react";
import { newStory, type Story } from "./store";

export function AddStory({ save }: { save: (story: Story) => void }) {
  const [mode, setMode] = useState<"choose" | "guided" | "manual" | "review">();
  const [context, setContext] = useState("");
  const [action, setAction] = useState("");
  const [result, setResult] = useState("");
  const [wording, setWording] = useState("");
  useUnfinished(!!(context || action || result || wording));
  function reset() {
    setMode(undefined);
    setContext("");
    setAction("");
    setResult("");
    setWording("");
  }
  if (!mode)
    return <button onClick={() => setMode("choose")}>Add story</button>;
  return (
    <>
      {mode === "choose" ? (
        <div className="actions">
          <button onClick={() => setMode("manual")}>Write it yourself</button>
          <button onClick={() => setMode("guided")}>Guide me</button>
        </div>
      ) : mode === "guided" ? (
        <>
          <label>
            Situation
            <textarea
              value={context}
              onChange={(e) => setContext(e.target.value)}
            />
          </label>
          <label>
            Your action or behavior
            <textarea
              value={action}
              onChange={(e) => setAction(e.target.value)}
            />
          </label>
          <label>
            Result or evidence (optional)
            <textarea
              value={result}
              onChange={(e) => setResult(e.target.value)}
            />
          </label>
          <button
            disabled={!context.trim() || !action.trim()}
            onClick={() => {
              setWording(
                [context, action, result]
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .join(" "),
              );
              setMode("review");
            }}
          >
            Review wording
          </button>
        </>
      ) : (
        <>
          <label>
            {mode === "review" ? "Proposed wording" : "Story"}
            <textarea
              rows={4}
              value={wording}
              onChange={(e) => setWording(e.target.value)}
            />
          </label>
          {mode === "review" && (
            <button onClick={() => setMode("guided")}>Edit answers</button>
          )}
          <button
            disabled={!wording.trim()}
            onClick={() => {
              save({
                ...newStory(),
                context,
                contribution: action || wording.trim(),
                outcome: result,
                wording: wording.trim(),
              });
              reset();
            }}
          >
            Save story
          </button>
        </>
      )}
      <button onClick={reset}>Cancel</button>
    </>
  );
}
