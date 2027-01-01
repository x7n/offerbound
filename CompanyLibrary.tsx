import { catalogPrompts } from "./catalog/practice";
import { ReferenceSettings } from "./ReferenceSettings";
import { DesignFocus } from "./DesignFocus";
import { BankList, bankFilters, bankPage, noFilters, type BankNotice, type BankQuery } from "./BankList";
import companyStyles from "./Company.module.css";
import { focus, level } from "./design";
import { useRouter, type NextRouter } from "next/router";
import Link from "next/link";
import { canPractice, matchesDraft, roundLabel, startPractice, type Session } from "./interviews";
import { setupOrigin, setupUrl } from "./readiness";
import { categoryLabels, criteria, scoringNames } from "./runbook";
import { QuestionTags, tagKey, tagLabel } from "./QuestionTags";
import { pinDrafts, restartDraft } from "./answer";
import { PracticeWorkspace, SessionHistory } from "./PracticeWorkspace";
import { useEffect, useState, type ReactNode } from "react";
import { Editor, put, type Context } from "./CompanyEditor";
import { questionBank, questionTypes, provenance, type Prompt } from "./interviews";
import { roleLabel, roleName } from "./readiness";
import type { Company, Workspace } from "./plan";

type Signal = NonNullable<Company["signals"]>[number];
export function Runbook({ company, update, plan, save }: Context & Pick<Workspace,"save">) {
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
    <div className="stack">
    <ReferenceSettings {...{company,update,plan,save}} />
    <section className="panel">
      <div className="actions spread">
        <h2>Runbook · v{company.runbookVersion ?? 1}</h2>
        {editor()}
      </div>
      <p>
        Keep culture and evaluation signals here for every role at{" "}
        {company.name}. Saved locally in this browser profile.
      </p>
      {company.signals?.filter((s,i,all) => !s.reference || all.findIndex(other => other.reference === s.reference) !== i).map((s) => (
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
    </section></div>
  );
}
const categoryNames = new Map(Object.entries(categoryLabels));
const scoringLabels = new Set(Array.from(categoryNames.values(), label => label.toLowerCase()));
const labels = {
  "Recruiter Screen": ["Recruiter prompt","Context (optional)"],
  Behavioral: ["Prompt"],
  "System design": ["Design prompt", "Constraints or areas to probe"],
  Coding: ["Problem statement", "Format, examples or test cases"],
};
function QuestionFields({ company, q, names, tags, initialType }: {
  tags: ReadonlyMap<string, { label: string }>; company?: Company; q?: Prompt;
  names: Map<string, string>; initialType?: Prompt["type"];
}) {
  const [categories, setCategories] = useState<string[]>(() => [
    ...q?.categoryIds ?? [], ...q?.tags?.map(tag => tagKey(tag.label)) ?? [],
  ]);
  const [all, setAll] = useState(q?.companies === "all" || (!q && !company));
  const [companies, setCompanies] = useState(Array.isArray(q?.companies) ? q.companies : company ? [company.id] : []);
  const [roles, setRoles] = useState(q?.roles ?? []);
  const [items, setItems] = useState(q?.type === "System design" ? q.focus ?? [] : []);
  const [prompt, setPrompt] = useState(q?.text ?? "");
  const [details, setDetails] = useState<Partial<Record<Prompt["type"], string>>>(q ? { [q.type]: q.detail } : {});
  const [type, setType] = useState<Prompt["type"]>(q?.type ?? initialType ?? "Behavioral");
  const behavioral = type === "Behavioral";
  const options = new Map(behavioral ? categoryNames : []);
  // A shared tag can have the same label as a scoring category.
  const addTag = (label: string) => {
    const duplicate = behavioral && scoringLabels.has(label.toLowerCase());
    options.set(tagKey(label), duplicate ? label + " · Shared tag" : label);
  };
  tags.forEach(tag => addTag(tag.label));
  const selectedTags = categories.filter(key => !categoryNames.has(key));
  selectedTags.forEach(key => addTag(tagLabel(key)));
  const detail = details[type] ?? "";
  const setDetail = (value: string) => setDetails({ ...details, [type]: value });
  return (
    <>
      <label>
        Question type
        <select
          name="type"
          value={type}
          onChange={(e) => setType(e.target.value as Prompt["type"])}
        >
          {questionTypes.map((f) => (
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
      {q && type === "System design" && (
        <DesignFocus
          items={items}
          set={setItems}
          prompt={prompt}
          detail={detail}
        />
      )}
      <label>Source (optional)<input name="source" defaultValue={q?.source} /></label>
      <fieldset className="question-field">
        <legend>Categories <small>Optional</small></legend>
        <QuestionTags name="categoryIds" options={options}
          selected={behavioral ? categories : selectedTags}
          onChange={keys => setCategories(behavioral ? keys :
            [...categories.filter(key => categoryNames.has(key)), ...keys])} />
      </fieldset>
      <fieldset className="question-field">
        <legend>Companies</legend>
        {!all && <QuestionTags name="companies" options={names} selected={companies} onChange={setCompanies} />}
        <label className="check">
          <input type="checkbox" name="all" checked={all} onChange={event => setAll(event.target.checked)} />
          All companies
        </label>
        {all && <small>Includes companies you add later.</small>}
      </fieldset>
      {q?.type === "Behavioral" && type === "Behavioral" && (
        <details className="question-roles">
          <summary>Evaluation details</summary>
          <label>
            Competency or signal
            <textarea name="detail" value={detail} onChange={event => setDetail(event.target.value)} />
          </label>
          <fieldset className="question-field">
            <legend>Evaluate these criteria (leave blank for all)</legend>
            {Object.keys(criteria).map(name => (
              <label className="check" key={name}>
                <input type="checkbox" name="criteria" value={name} defaultChecked={q.criteria?.includes(name)} />
                {name}
              </label>
            ))}
          </fieldset>
        </details>
      )}
      {!!company?.roles.length && (all || companies.includes(company.id)) && (
        <fieldset className="question-field">
          <legend>Roles at {company.name} (optional)</legend>
          <QuestionTags name="roles" options={new Map(company.roles.map(r => [r.id,roleName(r)]))}
            selected={roles} onChange={setRoles} />
          <small>Leave empty for company-wide use.</small>
        </fieldset>
      )}
    </>
  );
}
type BankProps = Pick<Workspace, "plan" | "save"> & {
  triggerOnly?: boolean;
  origin?: string;
  bankView?: ReturnType<typeof questionView>;
  entry?: { open?: Session; selectionKey?: string };
  company?: Company;
  update?: Context["update"];
};

function answerEntryKey() {
  const navigation = (window as Window & { navigation?: {
    currentEntry: NavigationHistoryEntry | null;
    entries(): NavigationHistoryEntry[];
  } }).navigation;
  let entry = navigation?.currentEntry;
  if (!navigation || !entry?.url?.includes("#")) return entry?.key;
  const history = navigation.entries();
  const location = entry.url.split("#")[0];
  while (entry.index > 0 && entry.url?.includes("#") &&
    history[entry.index - 1].url?.split("#")[0] === location) {
    entry = history[entry.index - 1];
  }
  return entry.key;
}

function selectedDraft(key: string) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function rememberDraft(key: string, id?: string) {
  try {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
  } catch {
    return;
  }
}

type DraftScope = Pick<Session, "question" | "role" | "round">;

function restartKey(owner: Company | undefined, { question, role, round }: DraftScope) {
  return "offerbound.restart." + JSON.stringify([owner?.id, question.id, question.type, role, round]);
}

function resumeDraft(sessions: Session[], owner: Company | undefined, scope: DraftScope, fallbackKey?: string) {
  const matches = sessions.filter(s => matchesDraft(s, scope));
  if (matches.length < 2) return matches[0];
  const restarted = selectedDraft(restartKey(owner, scope));
  const selected = fallbackKey && selectedDraft(fallbackKey);
  return matches.find(s => s.id === restarted) ?? matches.find(s => s.id === selected) ?? matches.at(-1);
}

export function questionView(
  plan: Workspace["plan"], company: Company | undefined, { query, pathname }: Pick<NextRouter, "query" | "pathname">,
) {
  const global = pathname === "/practice";
  const target = company?.roles.find(r => r.id === query.role);
  const round = global ? undefined : target?.stages
    ?.flatMap(s => s.interviews).find(r => r.id === query.round);
  const role = round || global ? target?.id ?? "" :
    String(query.bankRole ?? (query.filterRole === "1" ? target?.id ?? "" : ""));
  const type = round && round.type !== "Other" ? round.type : String(query.type ?? "");
  const requestedCategory = String(query.category ?? "");
  const label = round && target ? roundLabel(target, round) : "Standalone";
  const entries = questionBank(plan, company);
  const catalog = global && !round ? catalogPrompts(company, target) : [];
  // Two independent backups may contain different IDs for the same tag.
  // Match by label across imports, but keep the original IDs when editing.
  const tags = new Map<string, {id:string;label:string}>();
  const labelsById = new Map<string,string>();
  const bank = questionBank(plan);
  const snapshots = (company ?? plan).sessions ?? [];
  for (const {question} of [...bank, ...snapshots]) {
    for (const tag of question.tags ?? []) {
      const key = tag.label.toLowerCase();
      labelsById.set(tag.id,key);
      if (!tags.has(key)) tags.set(key,tag);
    }
  }
  const filters = new Map(categoryNames);
  for (const { id, label } of tags.values()) {
    filters.set(id, label + " · Shared tag");
  }
  const filterTag = labelsById.get(requestedCategory);
  const category = filterTag ? tags.get(filterTag)!.id :
    categoryNames.has(requestedCategory) ? requestedCategory : "";
  function inCategory(q:Prompt) {
    return !category || q.categoryIds?.some(id => id === category) ||
      q.tags?.some(tag => tag.label.toLowerCase() === filterTag);
  }
  const companyWide = !global && !round && query.companyWide === "1";
  const visible = entries.filter(({ question: q }) =>
    (!type || type === q.type) &&
    inCategory(q) && (!companyWide || !q.roles.length) &&
    (!role || !q.roles.length || q.roles.includes(role)));
  const drafts = (company ?? plan).sessions?.filter(s => !s.finished && s.round === round?.id) ?? [];
  const chosen = String(query.answerRole ?? role);
  const context = company ?? (chosen ? plan.companies.find(c => c.roles.some(r => r.id === chosen)) : undefined);
  function resolve() {
    const key = query.answer && !query.draft && !query.resume ? answerEntryKey() : undefined;
    const entryKey = key && "offerbound.practice." + JSON.stringify([
      key, pathname, context?.id, query.answer, chosen, round?.id,
    ]);
    function fallbackKey(question: Prompt) {
      if (entryKey || query.draft || query.resume) return;
      return "offerbound.practice.fallback." + JSON.stringify([
        pathname, context?.id, question.id, question.type, chosen, round?.id,
      ]);
    }
    // The route fixes the attempt context. Freeze the version while editing,
    // including when another tab updates the question or completes a draft.
    function resolveSession() {
      if (query.draft) return drafts.find(s => s.id === query.draft && s.role === query.role && s.round === query.round);
      if (query.resume) return drafts.find(s => s.id === query.resume && s.question.id === query.answer &&
        (!role || s.role === role));
      if (chosen && (!context?.roles.some(r => r.id === chosen) || (role && chosen !== role))) return;
      const sessions = (context ?? plan).sessions;
      const selected = entryKey && selectedDraft(entryKey);
      const saved = selected && sessions?.find(s => s.id === selected && !s.finished &&
        s.question.id === query.answer && s.role === (chosen || undefined) && s.round === round?.id);
      if (saved) return saved;
      const publicQuestion = catalog.find(q => q.id === query.answer);
      const entry = visible.find(e => e.question.id === query.answer) ??
        (publicQuestion && { question: publicQuestion, owner: company });
      if (!entry) return;
      const { question, owner } = entry;
      if (!company && chosen && (owner !== context || !question.roles.includes(chosen))) return;
      if (question.roles.length && !question.roles.includes(chosen)) return;
      const attempt = { question, role: chosen || undefined, round: round?.id };
      return resumeDraft(sessions ?? [], context, attempt, fallbackKey(question)) ??
        startPractice({ ...attempt, label: !context && question.type === "Behavioral" ? "Independent practice" : label });
    }
    const open = resolveSession();
    const selectionKey = entryKey || (open && fallbackKey(open.question));
    return { open, selectionKey };
  }
  return { global, target, round, role, type, requestedCategory, label, tags, labelsById, bank,
    snapshots, filters, filterTag, category, inCategory, companyWide, visible, drafts, context, resolve, catalog };
}

export function Questions({ company, plan, save, update, triggerOnly, origin, bankView, entry }: BankProps) {
  const router = useRouter();
  const { query, pathname } = router;
  const { global, target, round, role, type, requestedCategory, label, tags, labelsById, bank,
    snapshots, filters, filterTag, category, inCategory, companyWide, visible, drafts, context, resolve, catalog } =
    bankView ?? questionView(plan, company, router);
  const [{ open, selectionKey }] = useState(() => entry ?? resolve());
  const shownCatalog = catalog.filter(q => (!type || type === q.catalog?.type.name) && !category);
  const visibleIds = new Set([...visible.map(({ question }) => question.id), ...shownCatalog.map(q => q.id)]);
  // Keep typed text until its own navigation settles, so a slower earlier
  // update cannot replace newer keystrokes.
  const [typed, setTyped] = useState<string>();
  const search = global ? typed ?? String(query.q ?? "") : "";
  const [notice, setNotice] = useState<BankNotice>();
  function scope(question: Prompt) {
    return { question, round: round?.id, role: role || undefined };
  }
  function questionQuery(changes: Record<string, string | undefined>, attempt?: DraftScope) {
    const params: Record<string, string | string[] | undefined> = {
      ...query, ...(global && { q: search || undefined, submission: undefined }), ...changes,
    };
    if (company && params.fromOpening && (!origin || !setupOrigin(company, params, attempt)))
      delete params.fromOpening;
    for (const key in params) if (params[key] === undefined) delete params[key];
    return params;
  }
  function replace(changes: Record<string, string | undefined>) {
    return router.replace({ pathname, query: questionQuery(changes) }, undefined, { scroll: false });
  }
  function launch(q: Prompt, saved?: Session, chosenRole?: string) {
    void router.push({ pathname, query: questionQuery({
      answer: q.id, resume: saved?.id, answerRole: chosenRole,
    }, saved ?? { question: q, round: round?.id, role: chosenRole ?? role }) });
  }
  function updateCompany(c: Company) {
    return update ? update(c) : save({ ...plan, companies: put(plan.companies, c) });
  }
  useEffect(() => {
    if (selectionKey && open) rememberDraft(selectionKey, open.id);
  }, [selectionKey, open]);
  const [submission, setSubmission] = useState(() => snapshots.find(s =>
    s.id === query.submission && s.finished && !s.evaluated && s.question.type !== "Coding"));
  const staleSubmission = global && query.submission !== undefined && !submission && !query.answer && !query.draft;
  useEffect(() => {
    if (!staleSubmission) return;
    const params = { ...query };
    delete params.submission;
    void router.replace({ pathname, query: params }, undefined, { scroll: false });
  }, [staleSubmission, router, pathname, query]);
  function answerPage(content: ReactNode) {
    // Company supplies its own heading and answer styles. The bank borrows
    // those styles so both entry points show the same workspace.
    return global ? <>
      <h1 tabIndex={-1}>Question Bank</h1>
      <div className={companyStyles.workspace}>{content}</div>
    </> : content;
  }
  if (query.round && !round)
    return <p>Round unavailable. Return to Overview.</p>;
  if (query.draft || query.answer) {
    function close() {
      void replace({ answer: undefined, answerRole: undefined, resume: undefined, draft: undefined,
        ...(query.draft && target && !round && { filterRole: "1" }) }).then(() =>
          document.getElementById("question-" + open?.question.id)?.focus());
    }
    if (!open || (open.role && !context))
      return answerPage(<p>Draft unavailable. <button onClick={close}>Back to questions</button></p>);
    return answerPage(<PracticeWorkspace company={context} plan={plan} initial={open} label={round ? label : open.label}
      onDraftChange={id => {
        const key = query.draft ? "draft" : query.resume ? "resume" : undefined;
        if (key && query[key] !== id) {
          const params = { ...query, [key]: id };
          if (!origin) delete params.fromOpening;
          void router.replace({ pathname, query: params }, undefined, { scroll: false });
        } else if (selectionKey) rememberDraft(selectionKey, id);
        rememberDraft(restartKey(context, open));
      }}
      close={close} persist={(sessions, practice) => context
        ? updateCompany({ ...context, sessions, practice })
        : save({ ...plan, sessions })} />);
  }
  if (submission) return answerPage(<PracticeWorkspace company={company} plan={plan} initial={submission}
    label={submission.label} close={() => {
      if (query.submission) void replace({ submission: undefined });
      else setSubmission(undefined);
    }}
    persist={(sessions, practice) => company
      ? updateCompany({ ...company, sessions, practice })
      : save({ ...plan, sessions })} />);
  function restart(source: Session) {
    const pinned = pinDrafts(plan, company, source);
    const draft = restartDraft(plan, company, source, pinned);
    if (!draft) return false;
    const updated = put(pinned, draft);
    const saved = company ? updateCompany({ ...company, sessions: updated }) : save({ ...plan, sessions: updated });
    const remember = (ok: boolean) => {
      if (ok) rememberDraft(restartKey(company, draft), draft.id);
      return ok;
    };
    return typeof saved === "boolean" ? remember(saved) : saved.then(remember);
  }
  function historyEntry(s: Session) {
    return <SessionHistory key={s.id} session={s} company={company} restart={restart}
      view={entry => {
        // The bank keeps its list mounted while filters change, so an open
        // submission needs its own address.
        if (global) void router.push({ pathname, query: questionQuery({ submission: entry.id }) });
        else if (query.fromOpening && entry.role !== query.role) void replace({ submission: entry.id });
        else setSubmission(entry);
      }} />;
  }
  const names = new Map(plan.companies.map(c => [c.id, c.name]));
  function companyLabel(q: Prompt, owner?: Company) {
    return q.companies === "all" ? "All companies"
      : q.companies?.map(id => names.get(id)).join(", ") ?? (global ? owner?.name : "Company-wide");
  }
  function searchable(q: Prompt, owner?: Company) {
    return [q.text, q.type, q.detail, q.source, companyLabel(q, owner),
      ...q.tags?.map(tag => tag.label) ?? [], ...q.categoryIds?.map(id => categoryLabels[id]) ?? []].join(" ").toLowerCase();
  }
  const words = search.toLowerCase().split(/\s+/);
  function inSearch(q: Prompt, owner?: Company) {
    const text = searchable(q, owner) + (q.catalog ? " " + q.catalog.type.name.toLowerCase() : "");
    return words.every(word => text.includes(word));
  }
  // Compare with the list before searching, so a question hidden only by the
  // search does not reappear as a detached draft or past question.
  const historical = (company ?? plan).sessions?.filter(s =>
    s.finished && !visibleIds.has(s.question.id) &&
    (!round || s.round === round.id) && (!role || role === s.role) &&
    (!type || type === (s.question.catalog?.type.name ?? s.question.type)) &&
    inCategory(s.question) && inSearch(s.question) && (!companyWide || !s.question.roles.length)) ?? [];
  const detached = drafts.filter(s =>
    (!role || s.role === role) &&
    (!type || type === (s.question.catalog?.type.name ?? s.question.type)) &&
    inCategory(s.question) && inSearch(s.question) && (!companyWide || !s.question.roles.length) &&
    !visible.some(({ question }) => matchesDraft(s, scope(question))) &&
    !shownCatalog.some(question => matchesDraft(s, scope(question))));
  function bankIndex(plan: Workspace["plan"], id: string, query: BankQuery) {
    const view = questionView(plan, plan.companies.find(c => c.id === query.company), { query, pathname });
    return view.visible.filter(entry => inSearch(entry.question, entry.owner) || !query.q)
      .findIndex(entry => entry.question.id === id);
  }
  // Follow a saved question to its page. If the filters hide it, say so and
  // leave the current results alone.
  function reveal(plan: Workspace["plan"], id: string, changes: BankQuery) {
    const index = bankIndex(plan, id, bankFilters(questionQuery(changes)));
    const focus = index < 0 ? "bank-notice" : "details-" + id;
    setNotice(index < 0 ? { text: "Saved locally. This question is outside your current results.", question: id }
      : { text: "Question saved locally.", previous: notice?.previous });
    void replace({ ...changes, ...(index >= 0 && { page: bankPage(index) }) }).then(() =>
      document.getElementById(focus)?.focus());
  }
  function filter(changes: BankQuery) {
    setNotice(undefined);
    return replace({ page: undefined, ...changes });
  }
  function searchFor(text: string) {
    setTyped(text);
    void filter({ q: text || undefined }).then(() =>
      setTyped(current => current === text ? undefined : current));
  }
  function show(changes: BankQuery, next: BankNotice, focus: string) {
    setTyped(undefined);
    setNotice(next);
    void replace(changes).then(() => document.getElementById(focus)?.focus());
  }
  function editor(owner?: Company, q?: Prompt) {
    return (
      <Editor
        title={q ? "Edit question" : "Add question"}
        quiet={!!q}
        action="Save question"
        submit={async (get, data) => {
          if (!get("text").trim()) return "Enter a prompt.";
          const brief = focus
            .array()
            .safeParse(JSON.parse(get("focus") || "[]"));
          if (!brief.success) return "Enter a check for each focus area.";
          const companies = data.has("all") ? "all" : data.getAll("companies").map(String);
          if (!companies.length) return "Choose at least one company or All companies.";
          const type = get("type") as Prompt["type"];
          const selected = data.getAll("criteria").map(String);
          const prior = q?.type === "Behavioral" ? q.criteria : undefined;
          const criteriaChanged = selected.length !== (prior?.length ?? 0) ||
            selected.some(name => !prior?.includes(name));
          const criteria = type === "Behavioral" ? (criteriaChanged ? selected : prior) : undefined;
          const categoryIds = type === "Behavioral" ? data.getAll("categoryIds") as Prompt["categoryIds"] : undefined;
          const names = scoringNames({ type, criteria, categoryIds });
          const weights: NonNullable<Prompt["weights"]> = {};
          for (const target of level.options) {
            const group = q?.type === type && q.weights?.[target];
            if (!group) continue;
            const kept = Object.entries(group).filter(([name]) => names.includes(name));
            if (kept.length) weights[target] = Object.fromEntries(kept);
          }
          const selectedTags = data.getAll("tags").map(String);
          const id = q?.id ?? crypto.randomUUID();
          const questions = put((owner ?? plan).questions, {
              id,
              version: (q ? (q.version ?? 1) : 0) + 1,
              focus: type === "System design" && brief.data.length ? brief.data : undefined,
              weights: Object.keys(weights).length ? weights : undefined,
              criteria,
              companies,
              categoryIds,
              tags: selectedTags.length ? selectedTags.map(label =>
                q?.tags?.find(tag => tag.label.toLowerCase() === label.toLowerCase()) ??
                tags.get(label.toLowerCase()) ?? { id: crypto.randomUUID(), label }) : undefined,
              source: get("source") || undefined,
              type,
              text: get("text"),
              detail: get("detail"),
              roles: owner && (companies === "all" || companies.includes(owner.id))
                ? data.getAll("roles").map(String) : q?.roles ?? [],
          });
          const saved = await (owner ? updateCompany({ ...owner, questions }) : save({ ...plan, questions }));
          let category = query.category?.toString();
          if (saved && filterTag && q?.tags?.some(tag => tag.id === requestedCategory) &&
              !selectedTags.some(label => label.toLowerCase() === filterTag)) {
            const remaining = [...bank.filter(({question}) => question.id !== q.id), ...snapshots].flatMap(({ question }) => question.tags ?? []);
            category = remaining.find(tag => tag.label.toLowerCase() === filterTag)?.id;
            if (!global) void replace({ category });
          }
          if (saved && global) reveal(owner
            ? { ...plan, companies: put(plan.companies, { ...owner, questions }) }
            : { ...plan, questions }, id, { category });
          return saved;
        }}
      >
        <QuestionFields tags={tags} company={owner} q={q} names={names}
          initialType={global ? questionTypes.find(t => t === type) : undefined} />
      </Editor>
    );
  }
  if (triggerOnly) return editor(company);
  function record({ owner, question: q }: (typeof visible)[number]) {
    const past = company?.practice?.filter(
      (p) =>
        !p.paused &&
        p.question === q.id &&
        !company.sessions?.some((s) => s.id === p.id),
    );
    const history =
      (company ?? plan).sessions?.filter(
        (s) => s.finished && s.question.id === q.id,
      ) ?? [];
    const saved = resumeDraft(drafts, company, scope(q));
    const count = history.length + (past?.length ?? 0);
    return {
      saved,
      eligible: canPractice(q),
      roles: q.roles.length && !role && !saved ? owner?.roles.filter(r => q.roles.includes(r.id)) : undefined,
      companies: companyLabel(q, owner),
      history: !!count && (
        <details>
          <summary>Practice history ({count})</summary>
          {history.map(historyEntry)}
          {company && past?.map((p) => (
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
      ),
    };
  }
  const detachedDrafts = detached.map((s) => (
    <button key={s.id} className="quiet" onClick={() => launch(s.question, s)}>
      Resume {s.question.text} · {s.question.type} ·{" "}
      {s.role && company ? roleLabel(company, s.role) : label}
      {selectedDraft(restartKey(company, s)) === s.id && " · Restarted"}
    </button>
  ));
  const pastQuestions = !!historical.length && (
    <details>
      <summary>Past questions ({historical.length})</summary>
      {historical.map(historyEntry)}
    </details>
  );
  if (global) {
    const context = [company?.name ?? "Independent practice", target && roleName(target)].filter(Boolean).join(" · ");
    const catalogMatches = shownCatalog.filter(q => inSearch(q));
    return <BankList
      add={editor(company)}
      catalogTypes={[...new Set(catalog.flatMap(q => q.catalog ? [q.catalog.type.name] : []))]}
      hasCatalogResults={!!catalogMatches.length}
      rows={visible.filter(entry => inSearch(entry.question, entry.owner)).map(entry => ({
        ...record(entry), question: entry.question, ownerName: entry.owner?.name,
        roleNames: entry.owner?.roles.filter(r => entry.question.roles.includes(r.id)).map(roleName).join(" / "),
        edit: editor(entry.owner, entry.original),
        practice: (saved, roleId) => launch(entry.question, saved, roleId),
      }))}
      total={bank.length}
      context={context}
      page={Number(query.page)}
      turn={page => { setNotice(undefined); return replace({ page: page > 1 ? String(page) : undefined }); }}
      search={search} onSearch={searchFor}
      company={company?.id ?? ""} type={type} category={category} filters={filters}
      companies={plan.companies} onFilter={filter}
      clear={() => { setTyped(undefined); return filter(noFilters); }}
      notice={notice}
      view={id => show({ ...noFilters, page: bankPage(bankIndex(plan, id, {})) },
        { text: "Showing the saved question.", previous: bankFilters(questionQuery({})) }, "details-" + id)}
      restore={previous => show(previous, { text: "Previous results restored." }, "bank-notice")}
    >
      {!!detached.length && <details>
        <summary>Other drafts ({detached.length})</summary>
        {detachedDrafts}
      </details>}
      {!!catalogMatches.length && <section aria-label="Public catalog">
        <h2>Public catalog</h2>
        {catalogMatches.map(q => {
          const { saved, history } = record({ question: q, original: q });
          return <div key={q.id} className="record">
            <small>{q.catalog?.type.name}</small>
            <button id={"question-" + q.id} onClick={() => launch(q, saved)}>{saved ? "Resume " : ""}{q.text}</button>
            {history}
          </div>;
        })}
      </section>}
      {pastQuestions}
      <StarterHistory company={company} attempts={plan.attempts.filter(a =>
        a.company === (company?.id ?? null) && (!target || a.role === target.id))} />
    </BankList>;
  }
  return (
    <section className="panel question-list">
      <div className="actions spread">
        <h2>Company questions</h2>
        {editor(company)}
      </div>
      {round && company ? (
        <>
          <p>
            Preparing for {label} · {roleLabel(company, role)}
          </p>
          <Link href={setupUrl(company, target, origin, "Questions")}>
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
        {company && <label>
          Role
          <select
            disabled={!!round}
            aria-label="Filter by role"
            value={companyWide ? "wide" : role}
            onChange={e => void replace({ bankRole: e.target.value === "wide" ? undefined : e.target.value || undefined,
              companyWide:e.target.value === "wide" ? "1" : undefined, filterRole: undefined })}
          >
            <option value="">All roles</option>
            <option value="wide">Company-wide only</option>
            {company.roles.map((r) => (
              <option key={r.id} value={r.id}>
                {roleName(r)}
              </option>
            ))}
          </select>
        </label>}
        <label>
          Type
          <select
            disabled={!!round && round.type !== "Other"}
            aria-label="Filter by type"
            value={type}
            onChange={e => void replace({ type: e.target.value || undefined,
              category: category || undefined })}
          >
            <option value="">All types</option>
            {questionTypes.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <details open={!!category || undefined}>
          <summary>More filters{category ? " · " + filters.get(category) : ""}</summary>
          <QuestionTags name="categoryFilter" options={filters} labelsById={labelsById} selected={category ? [category] : []}
            onChange={ids => void replace({category:ids.at(-1)})} />
        </details>
      </div>
      {!round && (category || role || type || companyWide) && <button className="quiet"
        onClick={() => void replace({bankRole:undefined, filterRole:undefined,companyWide:undefined,type:undefined,category:undefined})}>Clear filters</button>}
      {detachedDrafts}
      {!visible?.length && <p>No questions in this view.</p>}
      {visible.map(entry => {
        const { owner, original, question: q } = entry;
        const { saved, eligible, roles, companies, history } = record(entry);
        return (
          <article className="record" key={q.id}>
            <div className="actions spread">
              <span className="caption">{q.type}</span>
              {editor(owner, original)}
            </div>
            {!eligible || roles ? (
              <strong className="response">{q.text}</strong>
            ) : (
              <button
                id={"question-" + q.id}
                className="quiet response question-prompt"
                onClick={() => launch(q, saved)}
              >
                {q.text}
              </button>
            )}
            {q.source && <small>Source · {q.source}</small>}
            {q.detail && <p className="response">{q.detail}</p>}
            {!!q.tags?.length && <div className="question-tags">{q.tags.map(tag => <small key={tag.id}>{tag.label}</small>)}</div>}
            {!!q.categoryIds?.length && <div className="question-tags">
              {q.categoryIds.map(id => <small key={id}>{categoryLabels[id]}</small>)}
            </div>}
            <small>
              {companies}
              {!!q.roles.length && owner && " · " + owner.roles
                .filter(r => q.roles.includes(r.id)).map(roleName).join(" / ")}
            </small>
            {eligible && (roles && owner ? (
              <div className="actions">
                <small>Choose a role at {owner.name}</small>
                {roles.map(r =>
                  <button key={r.id} onClick={() => launch(q, undefined, r.id)}>{roleName(r)}</button>)}
              </div>
            ) : (
              <div className="actions">
                <button onClick={() => launch(q, saved)}>
                  {saved ? "Resume practice" : "Practice question"}
                </button>
                {saved && saved.question.version !== q.version && (
                  <small>Saved question v{saved.question.version ?? 1}</small>
                )}
              </div>
            ))}
            {history}
          </article>
        );
      })}
      {pastQuestions}
    </section>
  );
}

function StarterHistory({ company, attempts }: { company?: Company; attempts: Workspace["plan"]["attempts"] }) {
  return !!attempts.length && (
    <details>
      <summary>Starter history ({attempts.length})</summary>
      {attempts.map(a => (
        <div key={a.id} className="record">
          <strong>{a.prompt}</strong>
          <small>
            {new Date(a.date).toLocaleString()}
            {company && a.role && ` · ${roleLabel(company, a.role)}`}
          </small>
          <p className="response">{a.response}</p>
          <Link href={"/assess?id=" + a.id}>Review attempt</Link>
        </div>
      ))}
    </details>
  );
}
