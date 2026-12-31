import { useReviewChecks } from "../resume/ReviewChecks";
import { findingLabel, findings as checkFindings, matchesCheck, overrides } from "../resume/checks";
import { checkSelection } from "../resume/checkSelection";
import { flushSync } from "react-dom";
import { EarlierFinding, Evaluation } from "../resume/Feedback";
import type { Confirmation } from "../resume/protocol";
import { reviewStories } from "../resume/evaluation";
import { runbook } from "../resume/rubric";
import { useRouter } from "next/router";
import Link from "next/link";
import { applicationFilter, filterHash } from "../interviews";
import { setupOrigin, setupUrl } from "../readiness";
import { ResumeScan, type Entry } from "../resume/Sharing";
import { ScanFlow } from "../resume/ScanFlow";
import { canScanOriginal, isScanReceipt, useUploadScan } from "../resume/Scanning";
import { SourceReview } from "../resume/SourceReview";
import type { Scan } from "../resume/Live";
import { useMemo, useEffect, useEffectEvent, useLayoutEffect, useState, useRef } from "react";
import type { Workspace } from "../plan";
import { ReceiptView } from "../AgentControls";
import {
  library,
  submissions,
  deleteResume,
  DraftConflict,
  save,
  saveVersion,
  resumeName,
  hasResumeContent,
  matchesVersion,
  sameTemplate,
  sameReviewInputs,
  historyFor,
  preserve,
  approvedText,
  type Change,
  type Resume,
  independentResume,
} from "../resume/store";
import { DraftSharing } from "../resume/Reuse";
import { ResumeReview } from "../resume/ResumeReview";
import { reviewDocument } from "../resume/recognition";
import { BlankEditor, ResumeFields } from "../resume/BlankEditor";
import { Library, VersionHistory, DeleteResume, Preview } from "../resume/Library";
import { deletionChannel } from "../resume/channels";
import Import from "../resume/Import";
import { Editor } from "../resume/Editor";
import { download } from "../resume/download";
import { Requests } from "../resume/Requests";

// Keep failed writes in this tab across client-side navigation. A stale
// revision stays stale so recovery cannot overwrite newer edits.
const pending = new Map<string, { record: Resume; expected: number }>();

function initialSelection(rows: Resume[]) {
  if (
    rows.some(
      ({ draft }) => draft.archived || draft.versions?.length || draft.baseline,
    )
  )
    return null;
  return rows[0]?.id;
}

export default function Experience(workspace: Workspace) {
  const router = useRouter();
  const { query } = router;
  if (query.version !== undefined || query.resume !== undefined || query.application !== undefined) {
    const company = workspace.plan.companies.find((c) => c.id === query.company);
    const role = company?.roles.find((r) => r.id === query.role);
    const app = company?.applications?.find((a) => a.id === query.application && a.role === role?.id);
    const sent = app?.submitted;
    if (!company || !app || !sent || sent.resumeId !== query.resume || sent.versionId !== query.version)
      return <p role="alert">Submitted version unavailable. <Link href="/applications">Back to applications</Link></p>;
    const interview = app.schedule.find((s) => s.id === query.interview);
    const listRole = company.roles.find((r) => r.id === query.listRole);
    const origin = setupOrigin(company, {
      fromOpening: query.fromOpening,
      role: query.role,
      application: query.application,
      interview: query.interview,
    });
    const destination =
      query.list === "global"
        ? "/applications"
        : query.list === "company"
          ? setupUrl(company, listRole, origin, "Applications")
          : setupUrl(company, role, origin, "Applications") + "&application=" + app.id +
            (interview ? "&interview=" + interview.id : "");
    const back = destination + filterHash(applicationFilter(router.asPath));
    return (
      <div className="studio">
        <Link href={back}>Back to application</Link>
        <h1 tabIndex={-1}>Submitted resume</h1>
        <p>{company.name} · {app.title} · {sent.versionId.slice(0, 8)}</p>
        <Preview key={JSON.stringify([sent.resumeId, sent.versionId])} {...sent} close={() => void router.push(back)} />
      </div>
    );
  }
  return <ExperienceLibrary {...workspace} />;
}

function ExperienceLibrary(workspace: Workspace) {
  const router = useRouter();
  const [navigating, setNavigating] = useState(false);
  const [pushing, setPushing] = useState(false);
  useLayoutEffect(() => {
    const start = () => setNavigating(true);
    const finish = () => setNavigating(false);
    const events = router.events;
    events.on("routeChangeStart", start);
    events.on("routeChangeComplete", finish);
    events.on("hashChangeComplete", finish);
    events.on("routeChangeError", finish);
    return () => {
      events.off("routeChangeStart", start);
      events.off("routeChangeComplete", finish);
      events.off("hashChangeComplete", finish);
      events.off("routeChangeError", finish);
    };
  }, [router.events]);
  const [approvedScan, setApprovedScan] = useState<{
    id: string;
    approval: Entry;
  }>();
  const [records, setRecords] = useState<Resume[]>();
  const [selected, setSelected] = useState<string | null>();
  const current = records?.find((item) => item.id === selected);
  const [blank, setBlank] = useState(false);
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [follow, setFollow] = useState(true);
  const [importStatus, setImportStatus] = useState("");
  const [notice, setNotice] = useState("");
  const deletions = useRef<BroadcastChannel | null>(null);
  function remove(id: string, message: string) {
    setApprovedScan((a) => (a?.id === id ? undefined : a));
    pending.delete(id);
    if (current?.id === id) {
      void open(undefined, message);
      return;
    }
    setNotice(message);
    setRecords((rows) => rows?.filter((row) => row.id !== id));
  }
  const remoteDeletion = useEffectEvent((id: string) => {
    remove(id, "A resume was deleted in another tab.");
  });
  const [error, setError] = useState(false);
  useEffect(() => {
    const channel = new BroadcastChannel(deletionChannel);
    deletions.current = channel;
    channel.onmessage = ({ data }) => {
      if (typeof data !== "string") return;
      remoteDeletion(data);
    };
    let active = true;
    library()
      .then((rows) => {
        if (!active) return;
        rows.sort(
          (a, b) => Number(pending.has(b.id)) - Number(pending.has(a.id)),
        );
        setRecords(rows);
        // Restores add records without replacing an open editor or intake.
        setSelected((selection) => {
          if (selection !== undefined) return selection;
          if (!rows.length) return "";
          return pending.has(rows[0].id) ? rows[0].id : initialSelection(rows);
        });
      })
      .catch(() => setError(true));
    return () => {
      active = false;
      deletions.current = null;
      channel.close();
    };
  }, [workspace.plan.restoreId]);
  async function open(id: string | null | undefined, message = "") {
    setNotice(message);
    if (id !== "") {
      setRecords(undefined);
      try {
        const rows = await library();
        setRecords(rows);
        if (id === undefined) id = rows.find((r) => !r.draft.archived)?.id ?? (rows.length ? null : "");
        else if (id !== null && !rows.some((row) => row.id === id)) {
          setSelected(null);
          setNotice("This resume is no longer available.");
          return;
        }
      } catch {
        setError(true);
        return;
      }
    }
    setSelected(id);
    window.scrollTo(0, 0);
  }
  const ready = !!records;
  useEffect(() => {
    if (ready)
      document
        .querySelector<HTMLElement>("main h1")
        ?.focus({ preventScroll: true });
  }, [ready, selected, current?.id, blank]);
  if (error)
    return (
      <p role="alert">
        Cannot read your resume library. Check site storage and reload. Nothing
        was overwritten.
      </p>
    );
  if (!records) return <p role="status">Opening resume library…</p>;
  function deleted(id: string) {
    remove(id, "Resume deleted from this browser.");
    const channel = deletions.current ?? new BroadcastChannel(deletionChannel);
    channel.postMessage(id);
    if (!deletions.current) channel.close();
  }
  function startBlank() {
    setBlank(true);
    setNotice("");
    window.scrollTo(0, 0);
  }
  const navigationPending = pushing || navigating;
  const onBlank = navigationPending ? undefined : startBlank;
  if (!current)
    return (
      <>
        {blank && (
          <BlankEditor
            navigationPending={navigationPending}
            onTraverse={() => setNavigating(true)}
            exit={(saved, destination) => {
              setBlank(false);
              if (saved) void open(null);
              else window.scrollTo(0, 0);
              if (destination === undefined || destination === location.href) return;
              if (typeof destination === "number") {
                const origin = location.href;
                setNavigating(true);
                window.addEventListener("popstate", () => {
                  if (location.href === origin) setNavigating(false);
                }, { once: true });
                history.go(destination);
              } else {
                setPushing(true);
                const finish = () => setPushing(false);
                void router.push(destination).then(finish, finish);
              }
            }}
            close={(record) => {
              setBlank(false);
              if (record.latestVersion)
                void open(null, "Version 1 saved in this browser.");
              else {
                setRecords([record, ...records]);
                setSelected(record.id);
              }
              window.scrollTo(0, 0);
            }}
          />
        )}
        {/* Keep the intake mounted so Back preserves the chosen transfer scope. */}
        <div hidden={blank}>
          {notice && <p role="status">{notice}</p>}
          {records.length && selected !== "" ? (
            <Library
              onBlank={onBlank}
              busy={libraryBusy}
              setBusy={setLibraryBusy}
              records={records}
              open={open}
              plan={workspace.plan}
              removed={deleted}
            />
          ) : (
            <Import follow={follow} setFollow={setFollow}
              onBlank={onBlank}
              status={importStatus}
              setStatus={setImportStatus}
              onCancel={
                records.length ? () => open(null) : undefined
              }
              workspace={workspace}
              onCreate={(r, approval) => {
                setImportStatus("");
                setApprovedScan(approval ? { id: r.id, approval } : undefined);
                setRecords((rows) => [r, ...(rows ?? [])]);
                setSelected(r.id);
                setNotice("");
              }}
            />
          )}
        </div>
      </>
    );
  return (
    <Studio follow={follow} setFollow={setFollow}
      key={current.id}
      initial={current}
      approval={
        approvedScan?.id === current.id ? approvedScan.approval : undefined
      }
      workspace={workspace}
      duplicate={(copy, navigate) => {
        if (navigate) return void open(copy.id);
        setNotice("Copy available in Saved resumes.");
        setRecords((rows) =>
          rows && !rows.some((row) => row.id === copy.id) ? [copy, ...rows] : rows,
        );
      }}
      records={records.filter((r) => !r.draft.archived)}
      back={(message) => {
        setApprovedScan(undefined);
        void open(null, message);
      }}
      select={(i) => {
        setApprovedScan(undefined);
        void open(records.filter((r) => !r.draft.archived)[i]?.id ?? "");
      }}
      notice={notice}
      onDeleted={() => deleted(current.id)}
      onSaved={(r) => {
        setApprovedScan((a) => (a?.id === r.id ? undefined : a));
        setRecords((list) =>
          list?.map((item) => (item.id === r.id ? r : item)),
        );
      }}
    />
  );
}

function Studio({
  follow, setFollow,
  duplicate,
  initial,
  approval,
  workspace,
  records,
  select,
  back,
  onSaved,
  onDeleted,
  notice,
}: {
  follow: boolean;
  setFollow: (value: boolean) => void;
  duplicate: (copy: Resume, navigate: boolean) => void;
  onDeleted: () => void;
  notice: string;
  initial: Resume;
  approval?: Entry;
  workspace: Workspace;
  records: Resume[];
  select: (i: number) => void;
  back: (message: string) => void;
  onSaved: (r: Resume) => void;
}) {
  const retired = useRef(false);
  const request = useRef<AbortController | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    retired.current = false;
    return () => {
      retired.current = true;
    };
  }, []);
  const [recovery] = useState(() => pending.get(initial.id));
  const [record, setRecord] = useState(recovery?.record ?? initial);
  const latest = useRef(record);
  const saved = useRef(recovery?.expected ?? initial.draft.revision);
  const writing = useRef(false);
  const pendingWrite = useRef<Promise<boolean> | undefined>(undefined);
  const [state, setState] = useState<"Saved" | "Saving" | "Unsaved">(
    recovery ? "Unsaved" : "Saved",
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [scan, setScan] = useState<Scan>();
  const [legacyBusy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [copies, setCopies] = useState<Awaited<ReturnType<typeof historyFor>>>(
    [],
  );
  useEffect(() => {
    historyFor(initial.id)
      .then(setCopies)
      .catch(() => setMessage("Copy history unavailable."));
  }, [initial.id]);
  const upload = useUploadScan(record, approval, change, request);
  function invalidate(external = true) {
    if (scan?.storyIds) {
      request.current?.abort();
      setScan(undefined);
    }
    upload.invalidate(external);
  }
  const revisionChannel = "offerbound-resume-revisions-" + initial.id;
  const externalSave = useEffectEvent((revision: number) => {
    if (revision > saved.current) invalidate();
  });
  useEffect(() => {
    const channel = new BroadcastChannel(revisionChannel);
    channel.onmessage = ({ data }) => externalSave(data);
    return () => channel.close();
  }, [revisionChannel]);
  const [tools, setTools] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const [pendingCopies, setPendingCopies] = useState(0);
  const [committing, setCommitting] = useState(false);
  const [versionError, setVersionError] = useState("");
  const busy = legacyBusy || upload.running || committing;
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    if (state !== "Saved" || busy)
      window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state, busy]);
  function savedDraft(next: Resume, reviewChanged: boolean) {
    saved.current = next.draft.revision;
    if (reviewChanged) {
      const channel = new BroadcastChannel(revisionChannel);
      channel.postMessage(saved.current);
      channel.close();
    }
    onSaved(next);
  }
  async function flush(agentBase?: Resume) {
    if (writing.current) return false;
    writing.current = true;
    setState("Saving");
    try {
      while (saved.current !== latest.current.draft.revision) {
        const next = latest.current;
        const reviewChanged = await save(next.id, next.draft, saved.current);
        savedDraft(next, reviewChanged);
        const waiting = pending.get(next.id);
        if (waiting?.record === next) pending.delete(next.id);
        else if (waiting) waiting.expected = saved.current;
      }
      setState("Saved");
      return true;
    } catch (error) {
      if (
        error instanceof DraftConflict &&
        agentBase &&
        saved.current === agentBase.draft.revision &&
        latest.current.draft.revision === saved.current + 1
      ) {
        latest.current = agentBase;
        pending.delete(agentBase.id);
        setRecord(agentBase);
        if (!error.stored || !sameReviewInputs(error.stored, agentBase.draft))
          invalidate();
        setMessage("Another tab saved a newer revision. Reopen before continuing.");
        setState("Saved");
        return false;
      }
      setState("Unsaved");
      return false;
    } finally {
      writing.current = false;
    }
  }
  async function change(edit: Parameters<Change>[0], restoring = false) {
    if (retired.current) return false;
    const draft = structuredClone(latest.current.draft);
    edit(draft);
    if (draft.evaluation && !matchesCheck(draft.evaluation, checkSelection(draft, draft.evaluation.summary, undefined, draft.evaluation.version).task)) {
      (draft.earlierEvaluations ??= []).push(draft.evaluation);
      delete draft.evaluation;
    }
    const previous = latest.current;
    const receipt = draft.receipts[previous.draft.receipts.length];
    const companiesChanged =
      JSON.stringify(draft.companies) !==
      JSON.stringify(previous.draft.companies);
    if (!receipt || !isScanReceipt(receipt)) {
      const contentChanged =
        companiesChanged ||
        !sameTemplate(draft.template, previous.draft.template);
      if (contentChanged) invalidate(false);
      else {
        if (
          restoring &&
          draft.name === previous.draft.name &&
          draft.targetCompany === previous.draft.targetCompany &&
          draft.targetRole === previous.draft.targetRole
        ) return true;
        draft.metadataWrites = (draft.metadataWrites ?? 0) + 1;
      }
    }
    draft.revision++;
    if (draft.baseline && companiesChanged) draft.baseline.changed = true;
    latest.current = { ...latest.current, draft };
    pending.set(record.id, { record: latest.current, expected: saved.current });
    setRecord(latest.current);
    setMessage("");
    if (writing.current) return false;
    pendingWrite.current = flush(receipt ? previous : undefined);
    return pendingWrite.current;
  }
  const { draft, source } = record;
  const approved = approvedText(record);
  const book = draft.runbooks?.at(-1) ?? runbook;
  const rows = reviewStories(draft.companies);
  const baseline = draft.baseline;
  const findings = [baseline?.link?.selection.length === baseline?.count ? baseline : undefined, ...draft.findings.slice().reverse()].flatMap(item =>
    item?.link && item.requestId ? [{ ...item, link: item.link, requestId: item.requestId }] : []);
  const progress = scan?.storyIds ? {
    ids: scan.storyIds, label: scan.label,
    text: scan.storyIds.length === 1 && scan.cards[0]?.type === "finding" ? scan.cards[0].fields.finding : undefined,
  } : upload.review?.pending && upload.review.storyIds ? {
    ids: upload.review.storyIds, label: "Overall review",
    text: upload.review.storyIds.length === 1 ? upload.review.preview : undefined,
  } : undefined;
  const versions = draft.versions ?? [];
  const empty = !hasResumeContent(draft);
  const unchanged = matchesVersion(record);
  const canNavigate = !busy && !deleting && state === "Saved";
  const ready = canNavigate && pendingCopies === 0;
  const readyRef = useRef(false);
  useLayoutEffect(() => {
    readyRef.current = ready;
  }, [ready]);
  async function applyRewrite(id: string, confirmation: Confirmation, signal: AbortSignal) {
    const next = structuredClone(record.draft);
    const story = next.companies
      .flatMap((company) => company.roles.flatMap((role) => role.stories))
      .find((item) => item.id === id);
    if (!story) return false;
    if (story.detected) story.detected = false;
    story.wording = confirmation.wording;
    story.approved = false;
    story.confirmation = confirmation;
    if (next.baseline) next.baseline.changed = true;
    return commitRewrite(next, signal);
  }
  async function commitRewrite(next: Resume["draft"], signal: AbortSignal) {
    next.revision++;
    let locked = false;
    try {
      const changed = await save(record.id, next, draft.revision, () => {
        signal.throwIfAborted();
        if (retired.current || !readyRef.current || writing.current ||
            latest.current !== record || !workspace.isCurrent()) throw Error("Stale rewrite");
        locked = true;
        flushSync(() => setCommitting(true));
      });
      const accepted = { ...record, draft: next };
      latest.current = accepted;
      setRecord(accepted);
      savedDraft(accepted, changed);
      invalidate(false);
      setMessage("");
      return true;
    } catch (error) {
      if (error instanceof DraftConflict && !signal.aborted && latest.current === record) {
        if (!error.stored || !sameReviewInputs(error.stored, draft)) invalidate();
        setMessage("Another tab saved a newer revision. Reopen before continuing.");
      }
      return false;
    } finally {
      if (locked) setCommitting(false);
    }
  }
  const canSnapshot = ready && !empty && !unchanged;
  async function snapshot() {
    if (!canSnapshot || writing.current) return;
    return commitVersion(record);
  }
  async function commitVersion(current: Resume) {
    setCommitting(true);
    setVersionError("");
    try {
      const next = await saveVersion(current);
      onSaved(next);
      back(
        "Version " + next.draft.versions!.length + " saved in this browser.",
      );
    } catch {
      setVersionError(
        "Could not save a version. Check storage and retry, or reload if another tab changed this draft.",
      );
      setCommitting(false);
    }
  }
  async function discard() {
    if (state !== "Saved" || deleting) return;
    retired.current = true;
    request.current?.abort();
    setDeleting(true);
    try {
      await deleteResume(record);
      onDeleted();
    } catch {
      retired.current = false;
      setDeleting(false);
      setMessage(
        "Could not delete. Check other tabs and reload to review the latest version.",
      );
    }
  }
  async function exportText(copy: boolean) {
    try {
      const entry = await preserve(record);
      setCopies((list) => [...list, entry]);
      if (copy) await navigator.clipboard.writeText(entry.text);
      else
        download(
          new Blob([entry.text], { type: "text/plain" }),
          "approved-stories.txt",
        );
      setMessage(
        copy ? "Approved text copied." : "Approved text prepared for download.",
      );
    } catch {
      setMessage(
        "Could not save or export this version. Check storage and clipboard access, then retry.",
      );
    }
  }
  // Leaving an inline field can start the last draft write on pointer-down.
  // A single click must include that revision, even on slow storage.
  async function saveReview() {
    checks.stop();
    if (writing.current && !(await pendingWrite.current)) return;
    if (retired.current || latest.current.draft.revision !== saved.current) return;
    if (matchesVersion(latest.current)) return back("");
    if (hasResumeContent(latest.current.draft)) await commitVersion(latest.current);
  }
  const document = useMemo(() => reviewDocument(source, draft), [source, draft]);
  const [localRun, setLocalRun] = useState(0);
  const checks = useReviewChecks(record, workspace, ready && !tools && !upload.running, upload.stale, () => latest.current, change, {busy, setBusy, activeRef: request, commitRewrite});
  if (!source.blank && !tools) {
    const part = upload.progress ? upload.progress.part : "profile";
    const stopped = upload.retry && upload.run > localRun;
    const shown = upload.running ? upload.progress?.document : stopped ? undefined : document;
    const activity = upload.running ? {
      completed: upload.progress?.completed, target: upload.progress?.target, visible: upload.progress?.visible ?? ["profile" as const],
      part, paused: upload.paused, togglePause: upload.togglePause,
      stop: () => request.current?.abort(),
    } : undefined;
    return <div className="studio" inert={committing}>
      <ResumeReview completion={!upload.running && !upload.stale && state!=="Unsaved" ? upload.completion : undefined} checks={shown && !upload.running ? checks : undefined} follow={follow} setFollow={setFollow} name={resumeName(record)} rename={value => change(d => { d.name = value; })} document={shown} change={change}
        original={source.text && <>
          <strong>{source.name}</strong>
          <div className="source" tabIndex={0} aria-label="Original resume text">{source.text}</div>
          <button onClick={() => download(source.file ?? new Blob([source.text], { type: "text/plain" }),
            source.file?.name ?? "original.txt")}>Download original</button>
        </>}
        footer={!upload.running && (
          <div className="actions">
            <button disabled={!canNavigate || !!checks.live} onClick={() => back("")}>Saved resumes</button>
            <button disabled={!canNavigate || !!checks.live} onClick={() => { setTools(true); window.scrollTo(0, 0); }}>Resume tools</button>
            <small role="status">{state} in this browser</small>
          </div>
        )}
        activity={activity} save={shown && !busy && !empty && !upload.stale && state !== "Unsaved" ? saveReview : undefined}
        status={upload.running ? (part ? "Scanning " + (part === "experience" ? "Work Experience" : part) : "Checking results") + " · " + upload.status :
          stopped ? "Scan stopped. Retry or review the local extraction." :
          (upload.run && !upload.retry ? upload.status + " " : "") + "Check the details. Changes apply to this resume."}>
        {notice && <p role="status">{notice}</p>}
        {(message || versionError) && <p role="alert">{message || versionError}</p>}
        {state === "Unsaved" && <p role="alert">Could not save changes in this browser.
          <button onClick={() => flush()}>Retry save</button></p>}
        {!upload.running && stopped && <button onClick={() => setLocalRun(upload.run)}>Review local results</button>}
        {!upload.running && upload.stale && <p role="alert">Another tab changed this draft. Reopen before editing.</p>}
        {!upload.running && upload.retry && (upload.run > 0 || approval?.warning) &&
          <p role="alert">{upload.status}</p>}
        {!checks.live && !upload.running && !upload.stale && canScanOriginal(draft) && upload.retry && upload.run > 0 &&
          <ResumeScan workspace={workspace} source={source.text} start={upload.start} />}
      </ResumeReview>
    </div>;
  }
  return (
    <div className="studio" inert={committing}>
      {!source.blank && <button disabled={!ready} onClick={() => { setTools(false); window.scrollTo(0, 0); }}>Back to review</button>}
      {notice && <p role="status">{notice}</p>}
      <div className={upload.running ? "intro scanning" : "intro"}>
        <span className="cap">
          {upload.running
            ? source.name
            : scan
              ? "Resume scan"
              : "Resume studio"}
        </span>
        <h1 tabIndex={-1}>
          {upload.running ? (
            <>
              Your <em>structured resume.</em>
            </>
          ) : scan ? (
            <>
              Watch your resume <em>take shape.</em>
            </>
          ) : (
            <>
              Your <em>resume</em>
            </>
          )}
        </h1>
        {upload.running ? null : scan ? (
          <div className="section running actions">
            <span className="orb3" aria-hidden="true" />
            <div>
              <small>Scan activity</small>
              <strong>{scan.label}</strong>
            </div>
            <button onClick={() => request.current?.abort()}>Stop scan</button>
          </div>
        ) : (
          <p>
            {source.blank
              ? "Review your profile and experience in one draft."
              : "Original preserved · Check the detected fields and any unassigned text before sharing."}
          </p>
        )}
        {!upload.running && (
          <>
            <div className="actions">
              <button
                className="main"
                disabled={!canSnapshot}
                onClick={snapshot}
              >
                {versions.length || source.blank
                  ? "Save version"
                  : "Save as a resume"}
              </button>
              <button
                disabled={!canNavigate}
                onClick={() => back("")}
              >
                Saved resumes
              </button>
              {empty && <small>Add resume content to save a version.</small>}
              {unchanged && (
                <small>Draft matches version {versions.length}</small>
              )}
            </div>
            {versionError && <p role="alert">{versionError}</p>}
            <ResumeFields record={record} change={change} />
            <VersionHistory
              record={record}
              duplicate={(copy, active) =>
                duplicate(
                  copy,
                  active && readyRef.current && !writing.current &&
                    !retired.current && latest.current.draft.revision === draft.revision,
                )
              }
              restore={(edit) => {
                void change(edit, true);
                setEditorKey((key) => key + 1);
              }}
              linked={submissions(workspace.plan, record.id)}
              disabled={!canNavigate}
            />
          </>
        )}
        <div className="actions">
          <button
            disabled={!canNavigate}
            onClick={() => select(-1)}
          >
            Import another resume
          </button>
          <DeleteResume
            record={record}
            linked={!!submissions(workspace.plan, record.id).size}
            disabled={deleting || state !== "Saved"}
            remove={discard}
          />
          <small role="status">{state} in this browser</small>
        </div>
        {message && <p role="status">{message}</p>}
        {state === "Unsaved" && (
          <div role="alert">
            Save failed. Check storage or another tab for changes. Copy your
            work before leaving.<button onClick={() => flush()}>Retry save</button>
          </div>
        )}
        {records.length > 1 && (
          <label>
            Resume library
            <select
              disabled={!canNavigate}
              value={records.findIndex((r) => r.id === record.id)}
              onChange={(e) => select(Number(e.target.value))}
            >
              {records.map((r, i) => (
                <option key={r.id} value={i}>
                  {i + 1} · {resumeName(r)}
                </option>
              ))}
            </select>
          </label>
        )}
        {!source.blank && !upload.running && <SourceReview rows={document.rows} />}
        {source.blank ? (
          <span className="pill">{independentResume(source) ? "Restored import" : "Blank draft"}</span>
        ) : (
          <details>
            <summary>Show original resume · {source.name}</summary>
            <div className="source" tabIndex={0}>
              {source.text}
            </div>
            <button
              onClick={() =>
                download(
                  source.file ??
                    new Blob([source.text], { type: "text/plain" }),
                  source.file?.name ?? "original.txt",
                )
              }
            >
              Download original
            </button>
          </details>
        )}
      </div>
      {deleting ? (
        <p role="status">Deleting resume…</p>
      ) : (
        <>
          {!source.blank &&
            !upload.stale &&
            !busy &&
            state === "Saved" &&
            canScanOriginal(draft) && (
              <details className="restart" open={upload.retry}>
                <summary>
                  {upload.retry
                    ? "Connect or resume scan"
                    : "Scan saved original"}
                </summary>
                <ResumeScan
                  workspace={workspace}
                  source={source.text}
                  book={book}
                  start={upload.start}
                />
              </details>
            )}
          <ScanFlow {...{ upload }} stop={() => request.current?.abort()}>
            <Evaluation.Provider value={{
              record, rows, findings, book,
              busy, setBusy, workspace, activeRef: request, ready,
              change, applyRewrite, answers,
              setAnswer: (id, value) => setAnswers(previous => ({ ...previous, [id]: value })),
              stale: upload.stale, pending: upload.stale ? undefined : progress,
            }}>
            <DraftSharing value={{ independent: independentResume(source), setPendingCopies, record, canShare: state === "Saved" && !upload.stale }}>
              <Editor
                key={editorKey}
                record={record}
                change={change}
                scan={scan}
                preview={upload.view}
              />
            </DraftSharing>
            </Evaluation.Provider>
          </ScanFlow>
          <div hidden={upload.running}>
            <Requests
              savedRecord={() => latest.current.draft.revision === saved.current ? latest.current : undefined}
              stale={upload.stale}
              ready={ready}
              {...{
                record,
                change,
                workspace,
                busy,
                setBusy,
                activeRef: request,
                scan,
                setScan,
              }}
            />
          </div>
          {findings.map(item => {
            const answer = answers[item.requestId];
            if (!answer || rows.some(row => row.id === item.link.storyId)) return null;
            return <EarlierFinding key={item.requestId} item={item} answer={answer} />;
          })}
          {draft.previousBaselines?.map((item, i) => (
            <details key={item.requestId ?? i}>
              <summary>Earlier scan · {item.version}</summary>
              <p>{item.finding}</p>
              <q>{item.excerpt}</q>
              <p className="response">{item.selection}</p>
              {item.requestId && answers[item.requestId] && (
                <label>
                  Your answer
                  <textarea readOnly rows={3} value={answers[item.requestId]} />
                </label>
              )}
            </details>
          ))}
          {!!draft.findings.length && (
            <section className="section">
              <h2>Whole-resume findings</h2>
              {draft.findings.map((item) => (
                <article key={item.requestId} className="card">
                  <span className="cap">{item.target}</span>
                  <h3>{item.criterion}</h3>
                  <p>{item.finding}</p>
                  <details>
                    <summary>Evidence at review time</summary>
                    <q>{item.excerpt}</q>
                    <p className="response">{item.selection}</p>
                  </details>
                </article>
              ))}
            </section>
          )}
          <section className="section">
            <h2>Approved wording</h2>
            <p>
              Copy these stories into your own layout. Only approved wording is
              included. Changing a fact reopens approval.
            </p>
            {approved && <div className="source">{approved}</div>}
            <div className="actions">
              <button
                className="main"
                disabled={!approved || state !== "Saved"}
                onClick={() => exportText(true)}
              >
                Copy approved text
              </button>
              <button
                disabled={!approved || state !== "Saved"}
                onClick={() => exportText(false)}
              >
                Export TXT
              </button>
            </div>
            {!!copies.length && (
              <details>
                <summary>Approved text history ({copies.length})</summary>
                {copies.map((entry, i) => (
                  <div key={i}>
                    <small>{entry.date.toLocaleString()}</small>
                    <div className="source">{entry.text}</div>
                  </div>
                ))}
              </details>
            )}
          </section>
          {!!draft.earlierEvaluations?.length && (
            <details>
              <summary>Earlier evaluations ({draft.earlierEvaluations.length})</summary>
              {draft.earlierEvaluations.map(result => (
                <details key={result.requestId}>
                  <summary>{result.rubric.version} · Revision {result.revision} · {result.records.length} checked</summary>
                  {result.document && <>
                    <strong>{result.document.filename} · v{result.document.version}</strong>
                    <pre className="source">{result.document.markdown}</pre>
                  </>}
                  {Object.entries(result.document ? overrides(result.rubric) : result.rubric.criteria).map(([key,text]) => <p key={key}>{key} · {text}</p>)}
                  {result.report && <>
                    <strong>{result.report.assessment}</strong>
                    {result.report.priorities.map((r, i) => <p key={"priority" + i}>
                      Fix first {i + 1} · “{r.evidence.quote}” · {r.problem} {r.nextStep}
                    </p>)}
                    {result.report.strengths.map((r, i) => <p key={"strength" + i}>
                      Worth keeping · “{r.evidence.quote}” · {r.reason}
                    </p>)}
                  </>}
                  {result.records.map(row => row.review ? <div key={row.itemId}>
                    <strong>{row.review.verdict}</strong>
                    {row.review.recommendations.map((r, i) => <p key={i}>
                      {r.action} · {r.evidence.map(e => "“" + e.quote + "”").join(" + ")} · {r.reason} {r.question}
                    </p>)}
                  </div> : checkFindings(row).map(gap => <p key={row.itemId + gap.criterion}>
                    <strong>{findingLabel(gap)}</strong> · “{gap.quote}” {gap.reason} {gap.question}
                  </p>))}
                  {result.report?.questions.map((r, i) => <p key={"question" + i}>
                    Fact to confirm · {r.question} {r.resolves}
                  </p>)}
                </details>
              ))}
            </details>
          )}
          {!!draft.receipts.length && (
            <details>
              <summary>Agent receipts ({draft.receipts.length})</summary>
              {draft.receipts.map((entry) => (
                <ReceiptView key={entry.id} entry={entry} task={entry.task} />
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}
