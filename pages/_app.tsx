import type { AppProps } from "next/app";
import Head from "next/head";
import Link from "next/link";
import { Monitor } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePlan } from "../plan";
import "../styles.css";

const sections = {
  "/": "Today",
  "/targets": "Targets",
  "/practice": "Practice",
};

export default function App({ Component, router }: AppProps) {
  const workspace = usePlan();
  const [status, setStatus] = useState<{
    message: string;
    pendingNavigation: boolean;
  } | null>(null);
  useEffect(() => {
    const navigated = () =>
      setStatus((current) =>
        current?.pendingNavigation ? { ...current, pendingNavigation: false } : null,
      );
    router.events.on("routeChangeComplete", navigated);
    return () => router.events.off("routeChangeComplete", navigated);
  }, [router.events]);
  const section = sections[router.pathname as keyof typeof sections];
  const ready = typeof workspace !== "string" && router.isReady;
  const previousPath = useRef(router.asPath);
  useEffect(() => {
    if (ready && previousPath.current !== router.asPath)
      document.querySelector("h1")?.focus({ preventScroll: true });
    if (ready) previousPath.current = router.asPath;
  }, [router.asPath, ready]);

  return (
    <>
      <Head>
        <title>{section ?? "Page unavailable"} | Offerbound</title>
      </Head>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <header>
        <div className="bar">
          <Link href="/" className="brand">
            <span aria-hidden="true" />
            Offerbound
          </Link>
          <small>
            <Monitor size={16} />
            This browser only
          </small>
        </div>
        <nav aria-label="Sections">
          {Object.entries(sections).map(([path, label]) => (
            <Link
              key={path}
              href={path}
              aria-current={section === label ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </header>
      <main id="main">
        <div role="status" aria-live="polite">
          {status?.message}
        </div>
        {workspace === "unavailable" ? (
          <p role="alert">
            Could not read this browser’s plan. Check site storage and reload.
            Nothing was overwritten.
          </p>
        ) : ready ? (
          <Component
            key={router.asPath}
            {...workspace}
            clearStatus={() => setStatus(null)}
            onSaved={(message: string) =>
              setStatus({ message, pendingNavigation: true })
            }
          />
        ) : (
          <p role="status">Loading plan…</p>
        )}
      </main>
    </>
  );
}
