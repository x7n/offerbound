import { useState } from "react";
import type { Focus } from "./design";

const groups = {
  "Reliability and guarantees": [
    "Consistency",
    "Availability",
    "Durability",
    "Deduplication",
    "Contention",
  ],
  "Scale and efficiency": [
    "Read/write scale",
    "Latency",
    "Partitioning",
    "Hot keys",
    "Capacity/cost",
  ],
  "Data and storage": [
    "Storage choices",
    "Caching",
    "Expiry",
    "Aggregation",
    "Retention/purge",
  ],
  "Workflows and operations": [
    "Asynchronous work",
    "Multi-step workflows",
    "Observability",
    "Isolation",
  ],
};
const presets: Record<string, Record<string, string>> = {
  "Distributed cache": {
    Expiry: "How do reads avoid serving expired entries?",
    "Hot keys": "How are requests for a popular key distributed?",
    Partitioning: "What happens when a cache node joins or leaves?",
  },
  "Analytics dashboard": {
    Aggregation: "How are late or repeated events reflected in window totals?",
    "Retention/purge":
      "How are expired records removed from raw and aggregate data?",
    Latency: "How fresh are results under peak query load?",
  },
};
function create(topic: string, check = ""): Focus {
  return {
    topic,
    check,
    priority: "Required",
    Junior: "",
    Senior: "",
    Staff: "",
  };
}
export function DesignFocus({ initial }: { initial?: Focus[] }) {
  const [items, set] = useState(initial ?? []);
  const [preview, show] = useState<string>();
  function patch(topic: string, change: Partial<Focus>) {
    set(items.map((f) => (f.topic === topic ? { ...f, ...change } : f)));
    show(undefined);
  }
  return (
    <fieldset>
      <legend>Question focus</legend>
      <input type="hidden" name="focus" value={JSON.stringify(items)} />
      <div className="actions">
        {Object.entries(presets).map(([name, entries]) => (
          <button
            type="button"
            key={name}
            onClick={() => {
              set([
                ...items,
                ...Object.entries(entries)
                  .filter(([topic]) => !items.some((f) => f.topic === topic))
                  .map(([topic, check]) => create(topic, check)),
              ]);
              show(undefined);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {Object.entries(groups).map(([group, topics]) => (
        <details key={group}>
          <summary>{group}</summary>
          {topics.map((topic) => (
            <label key={topic} className="check">
              <input
                type="checkbox"
                checked={items.some((f) => f.topic === topic)}
                onChange={(e) => {
                  set(
                    e.target.checked
                      ? [...items, create(topic)]
                      : items.filter((f) => f.topic !== topic),
                  );
                  show(undefined);
                }}
              />
              {topic}
            </label>
          ))}
        </details>
      ))}
      {items.map((f) => (
        <div key={f.topic} className="record">
          <label>
            {f.topic} priority
            <select
              value={f.priority}
              onChange={(e) =>
                patch(f.topic, {
                  priority: e.target.value as Focus["priority"],
                })
              }
            >
              {["Required", "Deep dive", "Out of scope"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            {f.topic} check
            <textarea
              required
              maxLength={3000}
              value={f.check}
              onChange={(e) => patch(f.topic, { check: e.target.value })}
            />
          </label>
          {(["Junior", "Senior", "Staff"] as const).map((l) => (
            <label key={l}>
              {f.topic} · {l}
              <input
                placeholder="Shared level expectation"
                maxLength={3000}
                value={f[l]}
                onChange={(e) => patch(f.topic, { [l]: e.target.value })}
              />
            </label>
          ))}
        </div>
      ))}
      <button
        type="button"
        onClick={(e) => {
          const data = new FormData(e.currentTarget.form!);
          show([data.get("text"), data.get("detail")].join("\n"));
        }}
      >
        Preview evaluation brief
      </button>
      {preview !== undefined && (
        <div className="response">
          <p>{preview}</p>
          {!items.some((f) => f.priority !== "Out of scope") && (
            <p>General rubric</p>
          )}
          {items.map((f) => (
            <p key={f.topic}>
              {f.priority} · {f.topic} · {f.check}
              {(["Junior", "Senior", "Staff"] as const).map(
                (l) => f[l] && "\n" + l + " · " + f[l],
              )}
            </p>
          ))}
        </div>
      )}
    </fieldset>
  );
}
