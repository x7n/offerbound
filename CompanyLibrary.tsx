import { DesignFocus } from "./DesignFocus";
import { focus } from "./design";
import { useRouter } from "next/router";
import Link from "next/link";
import { matchesDraft, roundLabel, startPractice, type Session } from "./interviews";
import { targetUrl } from "./readiness";
import { QuestionTags } from "./QuestionTags";
import { PracticeWorkspace, SessionHistory } from "./PracticeWorkspace";
import { useRef, useState } from "react";
import { Editor, put, type Context } from "./CompanyEditor";
import { categoryLabels, companyQuestions, formats, provenance, type Prompt } from "./interviews";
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
        submit={(get) => {
          const name = get("name");
          if (!name) return "Enter a signal.";
          const source = get("source");
          const notes = get("notes").replace(/\r\n?/g, "\n");
          const example = get("example");
          if (
            signal &&
            signal.name.trim() === name &&
            signal.source.trim() === source &&
            signal.notes.replace(/\r\n?/g, "\n").trim() === notes.trim() &&
            (signal.example ?? "").trim() === example
          )
            return true;
          return update({
            ...company,
            runbookVersion: (company.runbookVersion ?? 1) + 1,
            signals: put(company.signals, {
              id: signal?.id ?? crypto.randomUUID(),
              name,
              source,
              notes,
              example,
            }),
          });
        }}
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
          Example in action
          <input name="example" defaultValue={signal?.example} />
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
        <h2>Runbook · v{company.runbookVersion ?? 1}</h2>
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
          <p className="response">Candidate notes · {s.notes || "None"}</p>
          <small>Example · {s.example || "None recorded"}</small>
        </article>
      ))}
    </section>
  );
}
const categoryNames = new Map(Object.entries(categoryLabels));
const labels = {
  Behavioral: ["Prompt"],
  "System design": ["Design prompt", "Constraints or areas to probe"],
  Coding: ["Problem statement", "Format, examples or test cases"],
};
function QuestionFields({ company, q, names }: { company: Company; q?: Prompt; names: Map<string, string> }) {
  const [categories, setCategories] = useState<string[]>(q?.categoryIds ?? []);
  const [all, setAll] = useState(q?.companies === "all");
  const [companies, setCompanies] = useState(Array.isArray(q?.companies) ? q.companies : [company.id]);
  const [roles, setRoles] = useState(q?.roles ?? []);
  const [items, setItems] = useState(q?.focus ?? []);
  const [prompt, setPrompt] = useState(q?.text ?? "");
  const [detail, setDetail] = useState(q?.detail ?? "");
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
        <textarea
          name="text"
          placeholder="Write the question you want to practice"
          required
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </label>
      {type !== "Behavioral" && <label>
        {labels[type][1]}
        <textarea
          name="detail"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
        />
      </label>}
      {type === "System design" && (
        <DesignFocus
          items={items}
          set={setItems}
          prompt={prompt}
          detail={detail}
        />
      )}
      {type === "Behavioral" && (
        <fieldset className="question-field">
          <legend>Categories <small>Optional</small></legend>
          <QuestionTags name="categoryIds" options={categoryNames}
            selected={categories} onChange={setCategories} />
        </fieldset>
      )}
      <fieldset className="question-field">
        <legend>Companies</legend>
        {!all && <QuestionTags name="companies" options={names} selected={companies} onChange={setCompanies} />}
        <label className="check">
          <input type="checkbox" name="all" checked={all} onChange={event => setAll(event.target.checked)} />
          All companies
        </label>
        {all && <small>Includes companies you add later.</small>}
      </fieldset>
      {!!company.roles.length && (all || companies.includes(company.id)) && (
        <details className="question-roles" open={type !== "Behavioral" || !!q?.roles.length}>
          <summary>Roles at {company.name}</summary>
          <small>Leave unchecked for company-wide use.</small>
          {company.roles.map(r => (
            <label key={r.id} className="check">
              <input type="checkbox" name="roles" value={r.id} checked={roles.includes(r.id)}
                onChange={event => setRoles(event.target.checked ? [...roles, r.id] : roles.filter(id => id !== r.id))} />
              {roleName(r)}
            </label>
          ))}
        </details>
      )}
    </>
  );
}
export function Questions(props: Context) {
  const { company, update } = props;
  const router = useRouter();
  const { query } = router;
  const target = company.roles.find((r) => r.id === query.role);
  const round = target?.stages
    ?.flatMap((s) => s.interviews)
    .find((r) => r.id === query.round);
  const [selectedRole, setRole] = useState(query.filterRole === "1" ? target?.id ?? "" : "");
  const [selectedType, setType] = useState("");
  const role = round ? target!.id : selectedRole;
  const type = round && round.type !== "Other" ? round.type : selectedType;
  const [open, setOpen] = useState<Session | undefined>(() =>
    company.sessions?.find((s) => s.id === query.draft && !s.finished &&
      s.role === query.role && s.round === query.round),
  );
  const returnTo = useRef<string | null>(null);
  if (query.draft !== undefined && open === undefined)
    return <p>Draft unavailable. Return to Questions.</p>;
  if (query.round && !round)
    return <p>Round unavailable. Return to Overview.</p>;
  const label = round && target ? roundLabel(target, round) : "Standalone";
  if (open)
    return (
      <PracticeWorkspace
        {...props}
        initial={open}
        label={label}
        close={() => {
          if (query.draft) {
            const params = { ...query };
            delete params.draft;
            if (target && !round) params.filterRole = "1";
            void router.replace({ pathname: router.pathname, query: params });
          } else {
            returnTo.current = open.question.id;
            setOpen(undefined);
            if (window.location.hash.startsWith("#design-"))
              void router.replace(router.asPath.split("#")[0], undefined, { scroll: false });
          }
        }}
      />
    );
  const drafts = company.sessions?.filter(
    (s) => !s.finished && s.round === round?.id,
  );
  function scope(question: Prompt) {
    return { question, round: round?.id, role: role || undefined };
  }
  function launch(q: Prompt, saved?: Session) {
    setOpen(saved ?? startPractice({ ...scope(q), label }));
  }

  const names = new Map(props.plan.companies.map(c => [c.id, c.name]));
  function editor(owner: Company, q?: Prompt) {
    return (
      <Editor
        title={q ? "Edit question" : "Add question"}
        quiet={!!q}
        action="Save question"
        submit={(get, data) => {
          if (!get("text").trim()) return "Enter a prompt.";
          const brief = focus
            .array()
            .safeParse(JSON.parse(get("focus") || "[]"));
          if (!brief.success) return "Enter a check for each focus area.";
          const companies = data.has("all") ? "all" : data.getAll("companies").map(String);
          if (!companies.length) return "Choose at least one company or All companies.";
          const type = get("type") as Prompt["type"];
          const saved = update({
            ...owner,
            questions: put(owner.questions, {
              id: q?.id ?? crypto.randomUUID(),
              version: (q ? (q.version ?? 1) : 0) + 1,
              focus: brief.data.length ? brief.data : undefined,
              criteria: q?.criteria,
              companies,
              categoryIds: type === "Behavioral" ? data.getAll("categoryIds") as Prompt["categoryIds"] : undefined,
              type,
              text: get("text"),
              detail: type === "Behavioral" ? q?.detail ?? "" : get("detail"),
              roles: companies === "all" || companies.includes(owner.id)
                ? data.getAll("roles").map(String) : q?.roles ?? [],
            }),
          });
          if (saved && !round) {
            setType("");
            setRole("");
          }
          return saved;
        }}
      >
        <QuestionFields company={owner} q={q} names={names} />
      </Editor>
    );
  }
  const visible = companyQuestions(props.plan, company).filter(
    ({ question: q }) =>
      (!type || type === q.type) &&
      (!role || !q.roles.length || q.roles.includes(role)),
  );
  return (
    <section className="panel">
      <div className="actions spread">
        <h2>Company questions</h2>
        {editor(company)}
      </div>
      {round ? (
        <>
          <p>
            Preparing for {label} · {roleLabel(company, role)}
          </p>
          <Link href={targetUrl(company, target) + "&view=Questions"}>
            Leave round and browse all questions
          </Link>
        </>
      ) : (
        <p>
          Standalone practice stays in question history. Select a role to use
          its level.
        </p>
      )}
      <div className="bank-filters">
        <label>
          Type
          <select
            disabled={!!round && round.type !== "Other"}
            aria-label="Filter by type"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">All types</option>
            {formats.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label>
          Role
          <select
            disabled={!!round}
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
        </label>
      </div>
      {drafts
        ?.filter(
          (s) =>
            (!role || s.role === role) &&
            (!type || type === s.question.type) &&
            !visible.some(({ question }) => matchesDraft(s, scope(question))),
        )
        .map((s) => (
          <button key={s.id} className="quiet" onClick={() => setOpen(s)}>
            Resume {s.question.text} · {s.question.type} ·{" "}
            {s.role ? roleLabel(company, s.role) : label}
          </button>
        ))}
      {!visible?.length && <p>No questions in this view.</p>}
      {visible.map(({ owner, original, question: q }) => {
        const past = company.practice?.filter(
          (p) =>
            !p.paused &&
            p.question === q.id &&
            !company.sessions?.some((s) => s.id === p.id),
        );
        const history =
          company.sessions?.filter(
            (s) => s.finished && s.question.id === q.id,
          ) ?? [];
        const saved = drafts?.find((s) => matchesDraft(s, scope(q)));
        const count = history.length + (past?.length ?? 0);
        return (
          <article className="record" key={q.id}>
            <div className="actions spread">
              <span className="caption">{q.type}</span>
              {editor(owner, original)}
            </div>
            {q.type === "Coding" ? (
              <strong className="response">{q.text}</strong>
            ) : (
              <button
                className="quiet response question-prompt"
                onClick={() => launch(q, saved)}
                ref={(button) => {
                  if (button && returnTo.current === q.id) {
                    returnTo.current = null;
                    button.focus();
                  }
                }}
              >
                {q.text}
              </button>
            )}
            {q.detail && <p className="response">{q.detail}</p>}
            {!!q.categoryIds?.length && <div className="question-tags">
              {q.categoryIds.map(id => <small key={id}>{categoryLabels[id]}</small>)}
            </div>}
            <small>
              {q.companies === "all" ? "All companies"
                : q.companies?.map(id => names.get(id)).join(", ") ?? (q.roles.length ? "" : "Company-wide")}
              {!!q.roles.length && (q.companies ? " · " : "") + company.roles
                .filter(r => q.roles.includes(r.id)).map(roleName).join(" / ")}
            </small>
            {q.type !== "Coding" && (
              <div className="actions">
                <button onClick={() => launch(q, saved)}>
                  {saved ? "Resume practice" : "Practice question"}
                </button>
                {saved && saved.question.version !== q.version && (
                  <small>Saved question v{saved.question.version ?? 1}</small>
                )}
              </div>
            )}
            {!!count && (
              <details>
                <summary>Practice history ({count})</summary>
                {history.map((s) => (
                  <SessionHistory key={s.id} session={s} company={company} />
                ))}
                {past?.map((p) => (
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
