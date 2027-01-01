import Link from "next/link";
import { Ellipsis, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { contextLabel, suggestionsFor } from "./context";
import { chatRequest, chatResponse, excerptLimit, messageLimit, type ChatContext } from "./protocol";
import { newConversation, readChat, subscribeChat, updateChat, updateConversation, type Message } from "./conversations";
import type { defaultModel } from "../plan";
import styles from "./FloatingBot.module.css";

type View = "closed" | "chat" | "history";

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
  const [view, setView] = useState<View>("closed");
  const currentView = useRef<View>("closed");
  const [menu, setMenu] = useState(false);
  const [selection, setSelection] = useState({ page: "", text: "" });
  const [working, setWorking] = useState<string>();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const { chat, saveFailed } = useSyncExternalStore(subscribeChat, readChat);
  const active = chat.conversations.find(item => item.id === chat.active)!;
  const { draft, clip, messages } = active;
  const unread = chat.conversations.some(item => item.unread);
  const history = chat.conversations.filter(item => item.draft || item.clip || item.messages.length);
  const status = working
    ? messages.some(item => item.id === working) ? "Working…" : "Another chat is waiting for a reply."
    : copied;
  const open = view !== "closed";
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const historyTitle = useRef<HTMLHeadingElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const openingSelection = useRef("");
  const pending = useRef(false);
  const excerpt = context.resume && clip?.page === pageKey ? clip.text : "";
  const selected = context.resume && selection.page === pageKey ? selection.text : "";

  const show = useCallback((next: View) => {
    currentView.current = next;
    setView(next);
    setMenu(false);
  }, []);

  const close = useCallback(() => {
    show("closed");
    launcher.current?.focus({ preventScroll: true });
  }, [show]);

  function openConversation(id: string) {
    updateChat(state => ({
      active: id,
      conversations: state.conversations.map(item => item.id === id && item.unread ? { ...item, unread: false } : item),
    }));
    setError("");
    setCopied("");
    show("chat");
  }

  function startConversation() {
    const conversation = newConversation(crypto.randomUUID());
    updateChat(state => ({
      active: conversation.id,
      conversations: [conversation, ...state.conversations.filter(item => item.draft || item.clip || item.messages.length)],
    }));
    setError("");
    setCopied("");
    show("chat");
    composer.current?.focus();
  }

  function setDraft(text: string) {
    updateConversation(active.id, item => ({ ...item, draft: text }));
  }

  function setClip(text: string) {
    updateConversation(active.id, item => ({ ...item, clip: text ? { page: pageKey, text } : undefined }));
  }

  function restoreMessage(turn: Message) {
    const restored = {
      draft: turn.message,
      clip: turn.excerpt && turn.excerptPage ? { text: turn.excerpt, page: turn.excerptPage } : undefined,
    };
    updateChat(state => {
      const conversation = state.conversations.find(item => item.id === active.id)!;
      if (conversation.draft || conversation.clip) {
        const recovered = { ...newConversation(crypto.randomUUID()), ...restored };
        return { active: recovered.id, conversations: [recovered, ...state.conversations] };
      }
      return {
        ...state,
        conversations: state.conversations.map(item => item.id === active.id ? { ...item, ...restored } : item),
      };
    });
    setError("");
    composer.current?.focus();
  }

  useEffect(() => {
    if (view === "chat") composer.current?.focus({ preventScroll: true });
    if (view === "history") historyTitle.current?.focus({ preventScroll: true });
  }, [view, active.id]);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.composedPath().some(target => target === panel.current || target === launcher.current)) return;
      show("closed");
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        if (menu) {
          setMenu(false);
          menuButton.current?.focus();
        } else {
          close();
        }
      }
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open, menu, close, show]);

  useEffect(() => () => { currentView.current = "closed"; }, []);

  useEffect(() => {
    if (view === "chat" && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [messages, view]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || pending.current || !model) return;
    const id = crypto.randomUUID();
    const current = { id, context, message: draft.trim(), excerpt: excerpt || undefined, excerptPage: excerpt ? pageKey : undefined };
    const previous = messages.filter(m => m.reply && !m.context.resume && !m.excerpt).slice(-3)
      .map(m => ({ context: m.context, message: m.message, answer: m.reply!.text }));
    const body = { provider: model.provider, engine: model.engine, chat: { context, message: current.message, excerpt: current.excerpt, previous } };
    while (previous.length && new TextEncoder().encode(JSON.stringify(body)).length > 65536) previous.shift();
    const input = chatRequest.safeParse(body);
    if (!input.success) {
      setError("This message or its page context is too long.");
      return;
    }
    if (location.hostname !== "127.0.0.1" || location.protocol !== "http:") {
      setError("Start the local Offerbound server to send messages.");
      return;
    }
    pending.current = true;
    setWorking(id);
    setError("");
    setCopied("");
    setSelection({ page: "", text: "" });
    updateConversation(active.id, item => ({
      ...item, draft: "", clip: excerpt ? undefined : item.clip, messages: [...item.messages, current],
    }));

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
      setWorking(undefined);
    }
    updateChat(state => ({
      ...state,
      conversations: state.conversations.map(item => item.id === active.id ? {
        ...item,
        unread: item.unread || (!!turn.reply && (currentView.current !== "chat" || state.active !== item.id)),
        messages: item.messages.map(message => message.id === id ? turn : message),
      } : item),
    }));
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
      aria-label={unread ? "Floating Bot, unread reply" : "Floating Bot"} aria-expanded={open} aria-controls="floating-chat"
      onPointerDown={() => { openingSelection.current = context.resume ? resumeSelection() : ""; }}
      onFocus={event => {
        if (context.resume && !openingSelection.current) openingSelection.current = resumeSelection(event.relatedTarget);
      }}
      onClick={() => {
        if (open) close();
        else {
          setSelection({ page: pageKey, text: context.resume ? openingSelection.current : "" });
          openingSelection.current = "";
          openConversation(readChat().chat.active);
        }
      }}>
      <Prism />
      {unread && <span className={styles.unread} aria-hidden="true" />}
    </button>
    <span aria-live="polite" className={styles.announcement}>{unread ? "Floating Bot has an unread reply." : ""}</span>
    <section id="floating-chat" className={styles.panel} role="dialog" aria-labelledby="floating-title"
      ref={panel} hidden={!open}>
      <div className={styles.header}>
        <Prism />
        <h2 id="floating-title">Floating Bot</h2>
        <button type="button" aria-label="Chat menu" aria-expanded={menu} aria-controls="floating-actions"
          ref={menuButton} onClick={() => setMenu(value => !value)}><Ellipsis aria-hidden="true" size={18} /></button>
        <button type="button" aria-label="Close chat" onClick={close}><X aria-hidden="true" size={16} /></button>
      </div>
      <div id="floating-actions" className={styles.actions} hidden={!menu}>
        <button type="button" onClick={startConversation}>New chat</button>
        <button type="button" onClick={() => show("history")}>History</button>
      </div>
      {saveFailed && <p className={styles.notice} role="alert">Chat changes couldn’t be saved in this browser.</p>}
      {view === "history" ? (
        <div className={styles.scroll}>
          <div className={styles.historyHeader}>
            <h3 tabIndex={-1} ref={historyTitle}>History</h3>
            <button type="button" onClick={() => openConversation(active.id)}>Back to chat</button>
          </div>
          <ul className={styles.history}>
            {history.map(item => (
              <li key={item.id}>
                <button type="button" aria-current={item.id === active.id ? "true" : undefined}
                  onClick={() => openConversation(item.id)}>
                  <span>{item.messages[0]?.message || item.draft || "Résumé excerpt draft"}</span>
                  {item.unread && <small>Unread reply</small>}
                </button>
              </li>
            ))}
          </ul>
          {!history.length && <p>No saved conversations.</p>}
        </div>
      ) : <>
      <div className={styles.context}>
        <div><strong>Current page</strong> <span aria-live="polite">{contextLabel(context)}</span></div>
        {context.resume && <div>Only excerpts you attach are shared.</div>}
      </div>
      <div className={styles.scroll} ref={transcript} tabIndex={0} aria-label="Conversation">
        <div role="log" aria-label="Messages">
          {messages.map(turn => <div key={turn.id}>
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
            {!turn.reply && turn.id !== working && <div>
              <p role="alert">{turn.error || "The reply was interrupted. Restore the message to try again."}</p>
              <button type="button" onClick={() => restoreMessage(turn)}>
                {turn.excerpt ? "Restore message and excerpt" : "Restore message"}
                {draft || clip ? " in new chat" : ""}
              </button>
            </div>}
          </div>)}
        </div>
        <p role="status" hidden={!status}>{status}</p>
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
            setClip(selected);
            setSelection({ page: "", text: "" });
          }}>Attach selection</button>}
          <details>
            <summary>Attach excerpt</summary>
            <textarea aria-label="Résumé excerpt" placeholder="Paste the excerpt you want to share"
              maxLength={excerptLimit} value={excerpt}
              onChange={event => setClip(event.target.value)} />
            {excerpt && <button type="button" onClick={() => setClip("")}>Remove excerpt</button>}
          </details>
          {excerpt && <p className={styles.preview}>Attached excerpt · {excerpt}</p>}
        </div>}
        {error && <p role="alert">{error}</p>}
        <div className={styles.composeRow}>
          <textarea aria-label="Message" placeholder="Ask a question…" value={draft}
            ref={composer} maxLength={messageLimit} rows={1} onChange={event => setDraft(event.target.value)} />
          <button type="submit" disabled={!model || !draft.trim() || !!working}>Send</button>
        </div>
        {!model && <p><Link href="/agents">Set a default model in Settings</Link> to send messages.</p>}
        {model && !context.resume && context.company && <small>Web research shares the company and opening or role labels.</small>}
      </form>
      </>}
    </section>
  </>;
}
