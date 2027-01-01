import { z } from "zod";
import { chatContext, chatResponse, excerptLimit, messageLimit } from "./protocol";

const message = z.object({
  id: z.string(),
  context: chatContext,
  message: z.string().min(1).max(messageLimit),
  excerpt: z.string().max(excerptLimit).optional(),
  excerptPage: z.string().optional(),
  reply: chatResponse.optional(),
  error: z.string().optional(),
});
const conversation = z.object({
  id: z.string(),
  draft: z.string().max(messageLimit),
  clip: z.object({ page: z.string(), text: z.string().max(excerptLimit) }).optional(),
  messages: z.array(message),
  unread: z.boolean(),
});
const savedChat = z.object({
  active: z.string(),
  conversations: z.array(conversation),
}).refine(chat => chat.conversations.some(item => item.id === chat.active));

export type Message = z.infer<typeof message>;
export type Conversation = z.infer<typeof conversation>;
export function newConversation(id: string): Conversation {
  return { id, draft: "", messages: [], unread: false };
}

const key = "offerbound.floating-chat.v1";
const empty = { active: "initial", conversations: [newConversation("initial")] };
let raw: string | null = null;
let snapshot = { chat: empty, saveFailed: false };
const listeners = new Set<() => void>();

export function readChat() {
  try {
    const stored = localStorage.getItem(key);
    if (stored !== raw) {
      raw = stored;
      snapshot = { chat: stored ? savedChat.parse(JSON.parse(stored)) : empty, saveFailed: false };
    }
  } catch {
    // Keep the last usable session if storage is blocked or the saved record is malformed.
  }
  return snapshot;
}

export function subscribeChat(listener: () => void) {
  function external(event: StorageEvent) {
    if (event.key === key || event.key === null) listener();
  }
  listeners.add(listener);
  window.addEventListener("storage", external);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", external);
  };
}

export function updateChat(update: (chat: z.infer<typeof savedChat>) => z.infer<typeof savedChat>) {
  const current = readChat().chat;
  const chat = update(current);
  if (chat === current) return;
  try {
    const serialized = JSON.stringify(chat);
    localStorage.setItem(key, serialized);
    raw = serialized;
    snapshot = { chat, saveFailed: false };
  } catch {
    snapshot = { chat, saveFailed: true };
  }
  listeners.forEach(listener => listener());
}

export function updateConversation(id: string, update: (conversation: Conversation) => Conversation) {
  updateChat(chat => {
    const current = chat.conversations.find(item => item.id === id);
    if (!current) return chat;
    const next = update(current);
    return next === current ? chat : {
      ...chat,
      conversations: chat.conversations.map(item => item.id === id ? next : item),
    };
  });
}
