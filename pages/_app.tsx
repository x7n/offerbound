import { initialFilters } from "../targetList";
import { useHistoryIndex } from "../resume/history";
import { Monitoring } from "../Monitoring";
import type { AppProps } from "next/app";
import Head from "next/head";
import Link from "next/link";
import { useRouter, type NextRouter } from "next/router";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import {
  BriefcaseBusiness, CalendarDays, ChevronDown, CircleCheck, CornerDownRight, FileText, MessagesSquare,
  PanelLeft, Settings, Target,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AgentStatus, useAgent } from "../AgentControls";
import { defaultModel, usePlan } from "../plan";
import { FloatingBot } from "../floating/FloatingBot";
import { currentChatContext } from "../floating/context";
import { LocalDateProvider } from "../LocalDate";
import "../styles.css";
import "../resume/studio.css";
import "@excalidraw/excalidraw/index.css";

const sections = {
  "/": "Today",
  "/targets": "Targets",
  "/applications": "Applications",
  "/experience": "Resume",
  "/practice": "Question Bank",
  "/agents": "Settings",
};
const icons = {
  "/": CalendarDays,
  "/targets": Target,
  "/applications": BriefcaseBusiness,
  "/experience": FileText,
  "/practice": MessagesSquare,
  "/agents": Settings,
};

// Search, filters and pages update the bank in place. Keeping one key for them
// preserves typing and focus. Opening an answer still starts a fresh view.
function updatesInPlace({ pathname, query }: NextRouter) {
  return pathname === "/applications" || (pathname === "/practice" &&
    !["question", "answer", "draft", "submission"].some(key => key in query));
}

function editorKey(router: NextRouter) {
  return updatesInPlace(router) ? router.pathname : router.asPath.split("#", 1)[0];
}

export default function App({ Component, pageProps }: AppProps) {
  const router = useRouter();
  useHistoryIndex();
  const workspace = usePlan();
  const agent = useAgent(workspace);
  const { setMessage } = agent;
  const [sidebar, setSidebar] = useState(true);
  const [openings, setOpenings] = useState(true);
  const openingsToggle = useRef<HTMLButtonElement>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [saveError, setSaveError] = useState("");
  const [status, setStatus] = useState<{
    message: string;
    pendingNavigation: boolean;
  } | null>(null);
  useEffect(() => {
    const clearError = () => {
      setSaveError("");
      setMessage("");
    };
    const navigated = () =>
      setStatus((current) =>
        current?.pendingNavigation
          ? { ...current, pendingNavigation: false }
          : null,
      );
    router.events.on("routeChangeStart", clearError);
    router.events.on("routeChangeComplete", navigated);
    return () => {
      router.events.off("routeChangeStart", clearError);
      router.events.off("routeChangeComplete", navigated);
    };
  }, [router.events, setMessage]);
  const section = router.pathname === "/openings" ? "Openings" : sections[router.pathname as keyof typeof sections];
  const active = section === "Openings" ? "Targets" : router.pathname === "/assess" ? "Question Bank" : section;
  const ready = typeof workspace !== "string" && router.isReady;
  const agentPage = ready && (router.pathname === "/agents" || router.pathname === "/assess");
  // Keep one editor in memory during a Settings visit. Its query must stay
  // intact while hidden. Keep effects mounted so returning cannot replay a scan.
  const settings = router.pathname === "/agents";
  const [editor, setEditor] = useState({ Component, router, independent: false });
  if (!settings && (editor.router !== router || editor.Component !== Component))
    setEditor({
      Component, router,
      independent: editor.independent && editorKey(editor.router) === editorKey(router),
    });
  const Editor = editor.Component;
  const pageKey = updatesInPlace(router) ? router.pathname : router.asPath;
  const previousPath = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || previousPath.current === pageKey) return;
    const fragment = window.location.hash.slice(1);
    const destination = fragment.startsWith("round-") || fragment.startsWith("opening-")
      ? document.getElementById(fragment)
      : null;
    if (destination) destination.focus();
    // Returning from an answer may already have focused its question.
    else if (previousPath.current !== null && !document.activeElement?.id.startsWith("question-"))
      document.querySelector("h1")?.focus({ preventScroll: true });
    previousPath.current = pageKey;
  }, [pageKey, ready]);

  return (
    <LocalDateProvider>
      <Head>
        <title>
          {section ?? (router.pathname === "/assess" ? "Assessment" : "Page unavailable")}{" "}
          | Offerbound
        </title>
        <link rel="icon" type="image/png" sizes="32x32" href="/prism-light-small.png" />
        <link
          rel="icon"
          type="image/png"
          sizes="32x32"
          media="(prefers-color-scheme: dark)"
          href="/prism-dark-small.png"
        />
      </Head>
      <a
        href="#main"
        className="skip"
        onClick={(event) => {
          event.preventDefault();
          const main = document.getElementById("main");
          main?.focus({ preventScroll: true });
          main?.scrollIntoView();
        }}
      >
        Skip to content
      </a>
      <header>
        <button
          type="button"
          className="sidebar-toggle"
          aria-controls="sidebar"
          aria-expanded={sidebar}
          aria-label={sidebar ? "Hide sidebar" : "Show sidebar"}
          title={sidebar ? "Hide sidebar" : "Show sidebar"}
          onClick={() => setSidebar(!sidebar)}
        >
          <PanelLeft aria-hidden="true" />
        </button>
      </header>
      <nav id="sidebar" aria-label="Sections" hidden={!sidebar}>
        {Object.entries(sections).map(([path, label]) => {
          const Icon = icons[path as keyof typeof icons];
          const link = (
            <Link key={path} href={path} aria-current={active === label ? "page" : undefined}>
              <Icon aria-hidden="true" />
              {label}
            </Link>
          );
          if (path !== "/targets") return link;
          return (
            <div className="target-nav" key={path} onKeyDown={event => {
              if (event.key !== "Escape" || !openings) return;
              setOpenings(false);
              openingsToggle.current?.focus();
            }}>
              {link}
              <button ref={openingsToggle} type="button" aria-label="Targets menu"
                aria-controls="target-menu" aria-expanded={openings} onClick={() => setOpenings(!openings)}>
                <ChevronDown aria-hidden="true" />
              </button>
              <Link id="target-menu" href="/openings" hidden={!openings}>
                <CornerDownRight aria-hidden="true" />
                {router.query.company ? "All openings" : "Openings"}
              </Link>
            </div>
          );
        })}
      </nav>
      <main id="main" tabIndex={-1}>
        <div role="status" aria-live="polite">
          {status && (
            <>
              <CircleCheck aria-hidden="true" />
              {status.message}
            </>
          )}
        </div>
        {saveError && <p role="alert">{saveError}</p>}
        {!agentPage && (agent.running || agent.pending) && (
          <AgentStatus agent={agent} />
        )}
        {workspace === "unavailable" ? (
          <p role="alert">
            Could not read this browser’s plan. Check site storage and reload.
            Nothing was overwritten.
          </p>
        ) : ready ? (
          <Monitoring plan={workspace.plan} probe={router.query.view === "Openings"}>
            {settings && <Component {...pageProps} {...workspace} agent={agent} />}
            {editor.router.pathname !== "/agents" && (
              <div hidden={settings} inert={settings} style={{ display: settings ? "none" : "contents" }}>
                <RouterContext.Provider value={editor.router}>
                  <Editor
                    key={editorKey(editor.router)}
                    {...(editor.router.pathname === "/targets" && { filters, setFilters })}
                    {...workspace}
                    {...(editor.router.pathname === "/practice" && {
                      independent: editor.independent,
                      onIndependent: () => setEditor({ ...editor, independent: true }),
                    })}
                    {...(editor.router.pathname === "/assess" && { agent, showStatus: !settings })}
                    clearStatus={() => {
                      setStatus(null);
                      setSaveError("");
                    }}
                    onSaveError={(message: string) => {
                      setStatus(null);
                      setSaveError(message);
                    }}
                    onSaved={(message: string, pendingNavigation: boolean) =>
                      setStatus({ message, pendingNavigation })
                    }
                  />
                </RouterContext.Provider>
              </div>
            )}
          </Monitoring>
        ) : (
          <p role="status">Loading plan…</p>
        )}
      </main>
      {ready && active && <FloatingBot
        context={currentChatContext(workspace.plan, router, section, editor.independent)}
        pageKey={router.asPath}
        model={defaultModel(workspace.plan)}
      />}
    </LocalDateProvider>
  );
}
