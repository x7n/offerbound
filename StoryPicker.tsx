import { useEffect, useRef, useState } from "react";
import type { Session } from "./interviews";
import { deletionChannel } from "./resume/channels";

type Source = NonNullable<Session["origin"]>;
async function savedStories() {
  const { library } = await import("./resume/store");
  const stories: { text: string; origin: Source }[] = [];
  for (const { latestVersion: v, draft } of await library()) {
    if (!v) continue;
    for (const company of v.companies)
      for (const role of company.roles)
        for (const story of role.stories) {
          const text =
            story.wording.trim() ||
            [story.context, story.contribution, story.outcome]
              .filter(Boolean)
              .join("\n")
              .trim();
          if (!text || !story.id) continue;
          stories.push({
            text,
            origin: {
              resumeId: v.resumeId,
              versionId: v.versionId,
              storyId: story.id,
              label: [
                v.name,
                "Version " + draft.versions?.length,
                company.employer,
                role.title,
                story.title,
              ]
                .filter(Boolean)
                .join(" · "),
            },
          });
        }
  }
  return stories;
}
export function StoryPicker({
  onConfirm,
}: {
  onConfirm: (text: string, origin?: Source) => void;
}) {
  const [text, setText] = useState("");
  const [choices, setChoices] =
    useState<Awaited<ReturnType<typeof savedStories>>>();
  const [error, setError] = useState(false);
  const deleted = useRef(new Set<string>());
  useEffect(() => {
    const channel = new BroadcastChannel(deletionChannel);
    channel.onmessage = ({ data }) => {
      if (typeof data !== "string") return;
      deleted.current.add(data);
      setChoices((rows) => rows?.filter(({ origin }) => origin.resumeId !== data));
    };
    return () => channel.close();
  }, []);
  return (
    <details>
      <summary>Start from a private story</summary>
      <button
        onClick={async () => {
          const removed = new Set<string>();
          deleted.current = removed;
          setError(false);
          try {
            const rows = await savedStories();
            if (deleted.current === removed)
              setChoices(rows.filter(({ origin }) => !removed.has(origin.resumeId)));
          } catch {
            if (deleted.current === removed) setError(true);
          }
        }}
      >
        Browse saved stories
      </button>
      {error && (
        <p role="alert">Could not read saved stories. Retry or paste below.</p>
      )}
      {choices && (
        <p>
          {choices.length
            ? "Latest saved versions may include unverified suggestions. Confirm only facts you can support. A copy stays with this practice even if the resume is deleted."
            : "No stories in saved versions."}
        </p>
      )}
      {choices?.map(({ text, origin }) => (
        <div className="record" key={JSON.stringify([origin.resumeId, origin.versionId, origin.storyId])}>
          <small>{origin.label}</small>
          <p className="response">{text}</p>
          <button onClick={() => {
            if (!deleted.current.has(origin.resumeId)) onConfirm(text, origin);
          }}>
            Confirm and use story
          </button>
        </div>
      ))}
      <label>
        Paste a Work Experience story
        <textarea value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button disabled={!text.trim()} onClick={() => onConfirm(text)}>
        Use this story
      </button>
    </details>
  );
}
