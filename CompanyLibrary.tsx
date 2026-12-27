import { useState } from "react";
import { Editor, put, type Context } from "./CompanyEditor";
import { formats, provenance, type Prompt } from "./interviews";
import { roleLabel, roleName } from "./readiness";
import type { Company } from "./plan";

type Signal = NonNullable<Company["signals"]>[number];
export function Runbook({ company, update }: Context) {
  function editor(signal?: Signal) {
    return (
      <Editor
        title={signal ? "Edit signal" : "Add signal"}
        quiet={!!signal}
        action="Save signal"
        submit={(get) =>
          get("name")
            ? update({
                ...company,
                signals: put(company.signals, {
                  id: signal?.id ?? crypto.randomUUID(),
                  name: get("name"),
                  notes: get("notes"),
                  source: get("source"),
                }),
              })
            : "Enter a signal."
        }
      >
        <label>
          Culture or evaluation signal
          <input required name="name" defaultValue={signal?.name} />
        </label>
        <label>
          Source
          <input name="source" defaultValue={signal?.source} />
        </label>
        <label>
          Private notes
          <textarea name="notes" defaultValue={signal?.notes} />
        </label>
      </Editor>
    );
  }
  return (
    <section className="panel">
      <div className="actions spread">
        <h2>Runbook</h2>
        {editor()}
      </div>
      <p>
        Keep culture and evaluation signals here for every role at{" "}
        {company.name}. Saved locally in this browser profile.
      </p>
      {company.signals?.map((s) => (
        <article className="record" key={s.id}>
          <div className="actions spread">
            <strong>{s.name}</strong>
            {editor(s)}
          </div>
          <small>Source · {s.source || "Unknown"}</small>
          <p className="response">{s.notes}</p>
        </article>
      ))}
    </section>
  );
}
const labels = {
  Behavioral: ["Prompt", "Competency or signal"],
  "System design": ["Design prompt", "Constraints or areas to probe"],
  Coding: ["Problem statement", "Format, examples or test cases"],
};
function QuestionFields({ company, q }: { company: Company; q?: Prompt }) {
  const [type, setType] = useState<Prompt["type"]>(q?.type ?? "Behavioral");
  return (
    <>
      <label>
        Question type
        <select
          name="type"
          value={type}
          onChange={(e) => setType(e.target.value as Prompt["type"])}
        >
          {formats.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </label>
      <label>
        {labels[type][0]}
        <textarea name="text" required defaultValue={q?.text} />
      </label>
      <label>
        {labels[type][1]}
        <textarea name="detail" defaultValue={q?.detail} />
      </label>
      <p>Leave roles unchecked for company-wide use.</p>
      {company.roles.map((r) => (
        <label key={r.id} className="check">
          <input
            type="checkbox"
            name="roles"
            value={r.id}
            defaultChecked={q?.roles.includes(r.id)}
          />
          {roleName(r)}
        </label>
      ))}
    </>
  );
}
export function Questions({ company, update }: Context) {
  const [role, setRole] = useState("");
  const [type, setType] = useState("");
  function editor(q?: Prompt) {
    return (
      <Editor
        title={q ? "Edit question" : "Add question"}
        quiet={!!q}
        action="Save question"
        submit={(get, data) => {
          if (!get("text").trim()) return "Enter a prompt.";
          const saved = update({
            ...company,
            questions: put(company.questions, {
              id: q?.id ?? crypto.randomUUID(),
              type: get("type") as Prompt["type"],
              text: get("text"),
              detail: get("detail"),
              roles: data.getAll("roles").map(String),
            }),
          });
          if (saved) {
            setType("");
            setRole("");
          }
          return saved;
        }}
      >
        <QuestionFields company={company} q={q} />
      </Editor>
    );
  }
  const visible = company.questions?.filter(
    (q) =>
      (!type || type === q.type) &&
      (!role || !q.roles.length || q.roles.includes(role)),
  );
  return (
    <section className="panel">
      <div className="actions spread">
        <h2>Company questions</h2>
        {editor()}
      </div>
      <p>
        Link a prompt to any number of roles. Practice it from a matching
        interview on Overview.
      </p>
      <div className="grid">
        <select
          aria-label="Filter by type"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="">All types</option>
          {formats.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        <select
          aria-label="Filter by role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
        >
          <option value="">All roles</option>
          {company.roles.map((r) => (
            <option key={r.id} value={r.id}>
              {roleName(r)}
            </option>
          ))}
        </select>
      </div>
      {!visible?.length && <p>No questions in this view.</p>}
      {visible?.map((q) => {
        const past = company.practice?.filter(
          (p) => !p.paused && p.question === q.id,
        );
        return (
          <article className="record" key={q.id}>
            <div className="actions spread">
              <span className="caption">{q.type}</span>
              {editor(q)}
            </div>
            <strong className="response">{q.text}</strong>
            <p className="response">{q.detail}</p>
            <small>
              {q.roles.length
                ? company.roles
                    .filter((r) => q.roles.includes(r.id))
                    .map(roleName)
                    .join(" / ")
                : "Company-wide"}
            </small>
            {!!past?.length && (
              <details>
                <summary>Practice history ({past.length})</summary>
                {past.map((p) => (
                  <div key={p.id}>
                    <strong>
                      {p.date} · {p.name} · {roleLabel(company, p.role)}
                    </strong>
                    <small>{provenance(company, p)}</small>
                    <p className="response">{p.prompt}</p>
                    <p className="response">{p.notes}</p>
                  </div>
                ))}
              </details>
            )}
          </article>
        );
      })}
    </section>
  );
}
