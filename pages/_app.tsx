import { Monitoring } from "../Monitoring";
import type { AppProps } from "next/app";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { ClipboardList, BriefcaseBusiness, ExternalLink, FileText, Settings, Orbit, Target, BookOpen, CircleCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AgentStatus, useAgent } from "../AgentControls";
import { questions, usePlan } from "../plan";
import { LocalDateProvider } from "../LocalDate";
import "../styles.css";
import "../resume/studio.css";
import "@excalidraw/excalidraw/index.css";

const sections = {
  "/": { label: "Today", icon: Orbit },
  "/targets": { label: "Targets", icon: Target },
  "/openings": { label: "Openings", icon: BriefcaseBusiness },
  "/applications": { label: "Applications", icon: ClipboardList },
  "/experience": { label: "Experience", icon: FileText },
  "/practice": { label: "Practice", icon: BookOpen },
};

export default function App({ Component }: AppProps) {
  const router = useRouter();
  const workspace = usePlan();
  const agent = useAgent(workspace);
  const { setMessage } = agent;
  const [hasDraft, setHasDraft] = useState(false);
  const [search, setSearch] = useState("");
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
  const section = sections[router.pathname as keyof typeof sections]?.label;
  const ready = typeof workspace !== "string" && router.isReady;
  const agentPage = ready && (router.pathname === "/agents" || router.pathname === "/assess");
  const editing =
    hasDraft ||
    router.pathname === "/experience" ||
    router.pathname === "/targets" ||
    router.pathname === "/assess" ||
    (router.pathname === "/practice" &&
      questions.some((q) => q.id === router.query.question));
  const pageKey = router.pathname === "/applications" ? router.pathname : router.asPath;
  const previousPath = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || previousPath.current === pageKey) return;
    const fragment = window.location.hash.slice(1);
    const destination = fragment.startsWith("round-") || fragment.startsWith("opening-")
      ? document.getElementById(fragment)
      : null;
    if (destination) destination.focus();
    else if (previousPath.current !== null)
      document.querySelector("h1")?.focus({ preventScroll: true });
    previousPath.current = pageKey;
  }, [pageKey, ready]);

  return (
    <LocalDateProvider>
      <Head>
        <title>
          {section ??
            (router.pathname === "/agents"
              ? "Agents"
              : router.pathname === "/assess"
                ? "Assessment"
                : "Page unavailable")}{" "}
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
        <div className="bar">
          <Link href="/" className="brand">
            <span aria-hidden="true" />
            Offerbound
          </Link>
          <Link
            href="/agents"
            target={editing ? "_blank" : undefined}
            rel={editing ? "noopener" : undefined}
            aria-label={editing ? "Agents (opens in a new tab)" : undefined}
          >
            {editing ? <ExternalLink size={18} /> : <Settings size={18} />}
            Agents
          </Link>
        </div>
        <nav aria-label="Sections">
          {Object.entries(sections).map(([path, { label, icon: Icon }]) => (
            <Link
              key={path}
              href={path}
              aria-label={path === "/openings" && router.query.company ? "All openings" : undefined}
              aria-current={section === label ? "page" : undefined}
            >
              <Icon aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
      </header>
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
            <Component
              key={pageKey}
              {...(router.pathname === "/targets" && { search, setSearch })}
              {...((router.pathname === "/" || router.pathname === "/openings") && {
                hasDraft,
                setHasDraft,
              })}
              {...workspace}
              agent={agentPage ? agent : undefined}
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
          </Monitoring>
        ) : (
          <p role="status">Loading plan…</p>
        )}
      </main>
    </LocalDateProvider>
  );
}
