import Link from "next/link";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { contextLabel, suggestionsFor } from "./context";
import { chatRequest, chatResponse, excerptLimit, messageLimit, type ChatContext, type ChatResponse } from "./protocol";
import type { defaultModel } from "../plan";
import styles from "./FloatingBot.module.css";

type Message = {
  context: ChatContext;
  message: string;
  excerpt?: string;
  reply?: ChatResponse;
  error?: string;
};

function Prism() {
  return <span className={styles.prism} aria-hidden="true" />;
}

function resumeSelection(input: EventTarget | null = document.activeElement) {
  const selection = window.getSelection();
  if (input instanceof HTMLTextAreaElement && input.closest("#main .studio")) {
    return input.value.slice(input.selectionStart, input.selectionEnd).trim();
  }
  if (selection?.rangeCount &&
      document.querySelector("#main .studio")?.contains(selection.getRangeAt(0).commonAncestorContainer)) {
    return selection.toString().trim();
  }
  return "";
}

export function FloatingBot({ context, pageKey, model }: {
  context: ChatContext;
  pageKey: string;
  model: ReturnType<typeof defaultModel>;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [clip, setClip] = useState({ page: "", text: "" });
  const [selection, setSelection] = useState({ page: "", text: "" });
  const [messages, setMessages] = useState<Message[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const openingSelection = useRef("");
  const pending = useRef(false);
  const excerpt = context.resume && clip.page === pageKey ? clip.text : "";
  const selected = context.resume && selection.page === pageKey ? selection.text : "";

  function close() {
    setOpen(false);
    launcher.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    composer.current?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      if (event.composedPath().some(target => target === panel.current || target === launcher.current)) return;
      setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        close();
      }
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  useEffect(() => {
    if (open && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [messages.length, open]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || pending.current || !model) return;
    const current = { context, message: draft.trim(), excerpt: excerpt || undefined };
    const previous = messages.filter(m => m.reply && !m.context.resume && !m.excerpt).slice(-3)
      .map(m => ({ context: m.context, message: m.message, answer: m.reply!.text }));
    const body = { provider: model.provider, engine: model.engine, chat: { ...current, previous } };
    while (previous.length && new TextEncoder().encode(JSON.stringify(body)).length > 65536) previous.shift();
    const input = chatRequest.safeParse({
      provider: model.provider, engine: model.engine, chat: { ...current, previous },
    });
    if (!input.success) {
      setError("This message or its page context is too long.");
      return;
    }
    if (location.hostname !== "127.0.0.1" || location.protocol !== "http:") {
      setError("Start the local Offerbound server to send messages.");
      return;
    }
    pending.current = true;
    setWorking(true);
    setError("");
    setCopied("");
    setDraft("");
    setClip({ page: "", text: "" });
    setSelection({ page: "", text: "" });
    setMessages(list => [...list, current]);

    let turn: Message;
    try {
      const response = await fetch("/local-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.data),
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.timeout(95000),
      });
      if (!response.ok) {
        throw Error(response.status === 429 ? "An agent is already working. Try again when it finishes."
          : response.status === 404 ? "Start the local Offerbound server to send messages."
          : "The agent couldn’t answer. Try again.");
      }
      const { feedback } = await response.json();
      turn = { ...current, reply: chatResponse.parse(feedback) };
    } catch (cause) {
      turn = { ...current, error: cause instanceof Error && cause.name === "Error"
        ? cause.message : "The agent couldn’t answer. Try again." };
    } finally {
      pending.current = false;
      setWorking(false);
    }
    setMessages(list => [...list.slice(0, -1), turn]);
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied");
    } catch {
      setCopied("Clipboard unavailable. Select the rewrite to copy it.");
    }
  }

  return <>
    <button className={styles.launcher} ref={launcher} type="button"
      aria-label="Floating Bot" aria-expanded={open} aria-controls="floating-chat"
      onPointerDown={() => { openingSelection.current = context.resume ? resumeSelection() : ""; }}
      onFocus={event => {
        if (context.resume && !openingSelection.current) openingSelection.current = resumeSelection(event.relatedTarget);
      }}
      onClick={() => {
        if (open) close();
        else {
          setSelection({ page: pageKey, text: context.resume ? openingSelection.current : "" });
          openingSelection.current = "";
          setOpen(true);
        }
      }}>
      <Prism />
    </button>
    <section id="floating-chat" className={styles.panel} role="dialog" aria-labelledby="floating-title"
      ref={panel} hidden={!open}>
      <div className={styles.header}>
        <Prism />
        <h2 id="floating-title">Floating Bot</h2>
        <button type="button" aria-label="Close chat" onClick={close}><X aria-hidden="true" size={16} /></button>
      </div>
      <div className={styles.context}>
        <div><strong>Current page</strong> <span aria-live="polite">{contextLabel(context)}</span></div>
        {context.resume && <div>Only excerpts you attach are shared.</div>}
      </div>
      <div className={styles.scroll} ref={transcript} tabIndex={0} aria-label="Conversation">
        <div role="log" aria-label="Messages">
          {messages.map((turn, index) => <div key={index}>
            <div className={styles.question}>
              <small>{contextLabel(turn.context)}</small>
              <p>{turn.message}</p>
              {turn.excerpt && <blockquote>{turn.excerpt}</blockquote>}
            </div>
            {turn.reply && <div className={styles.answer}>
              <p>{turn.reply.text}</p>
              {turn.reply.rewrite && turn.excerpt && <button type="button" onClick={() => void copy(turn.reply!.text)}>Copy</button>}
              {turn.reply.sources.length > 0 && <details>
                <summary>Sources ({turn.reply.sources.length})</summary>
                <ul>{turn.reply.sources.map(source => <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
                </li>)}</ul>
              </details>}
              {turn.reply.searchUnavailable && <small>Web search unavailable.</small>}
            </div>}
            {turn.error && <div role="alert">
              <p>{turn.error}</p>
              <button type="button" onClick={() => {
                setDraft(turn.message);
                composer.current?.focus();
              }}>Restore message</button>
            </div>}
          </div>)}
        </div>
        <p role="status" hidden={!working && !copied}>{working ? "Working…" : copied}</p>
        <ul className={styles.suggestions} aria-label="Suggestions">
          {suggestionsFor(context).map(suggestion => <li key={suggestion}>
            <button type="button" onClick={() => {
              setDraft(suggestion);
              composer.current?.focus();
            }}>{suggestion}</button>
          </li>)}
        </ul>
      </div>
      <form className={styles.composer} onSubmit={event => void send(event)}>
        {context.resume && <div className={styles.attachment}>
          {selected && !excerpt && <button type="button" onClick={() => {
            if (selected.length > excerptLimit) {
              setError("Select an excerpt of up to 4,000 characters.");
              return;
            }
            setClip({ page: pageKey, text: selected });
            setSelection({ page: "", text: "" });
          }}>Attach selection</button>}
          <details>
            <summary>Attach excerpt</summary>
            <textarea aria-label="Résumé excerpt" placeholder="Paste the excerpt you want to share"
              maxLength={excerptLimit} value={excerpt}
              onChange={event => setClip({ page: pageKey, text: event.target.value })} />
            {excerpt && <button type="button" onClick={() => setClip({ page: "", text: "" })}>Remove excerpt</button>}
          </details>
          {excerpt && <p className={styles.preview}>Attached excerpt · {excerpt}</p>}
        </div>}
        {error && <p role="alert">{error}</p>}
        <div className={styles.composeRow}>
          <textarea aria-label="Message" placeholder="Ask a question…" value={draft}
            ref={composer} maxLength={messageLimit} rows={1} onChange={event => setDraft(event.target.value)} />
          <button type="submit" disabled={!model || !draft.trim() || working}>Send</button>
        </div>
        {!model && <p><Link href="/agents">Set a default model in Settings</Link> to send messages.</p>}
        {model && !context.resume && context.company && <small>Web research shares the company and opening or role labels.</small>}
      </form>
    </section>
  </>;
}
