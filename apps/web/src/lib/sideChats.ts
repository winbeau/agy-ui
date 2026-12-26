import type { SideAnswer } from "~/api/types";
import { messageParts } from "./quote";

/** A side question of this window that has no answer. */
export interface PendingSideQuestion {
  chat: string;
  question: string;
  askedAt: number;
  /** Null while the agent is answering. */
  error: string | null;
}

export interface SideChat {
  /** Also the id of its side panel tab. */
  id: string;
  /** Its first question on one line. */
  title: string;
  /** Questions asked in it. */
  count: number;
  updatedAt: number;
  running: boolean;
}

/** The side chat an answer belongs to. One recorded without a chat is a chat of its own. */
export function sideChatOf(answer: SideAnswer): string {
  return answer.chat ?? answer.id;
}

function titleOf(question: string): string {
  const parts = messageParts(question.replace(/^\s*\/btw(?=\s|$)/i, "").trim());
  const asked = parts.findLast((part) => part.kind === "text") ?? parts.at(-1);
  return (asked?.text ?? question).replace(/\s+/g, " ").trim();
}

/** The side chats of a thread, the one with the newest activity first. */
export function sideChatList(answers: readonly SideAnswer[], pending: readonly PendingSideQuestion[]): SideChat[] {
  const chats = new Map<string, SideChat>();
  const add = (id: string, question: string, at: number, running: boolean) => {
    const chat = chats.get(id);
    if (!chat) {
      chats.set(id, { id, title: titleOf(question), count: 1, updatedAt: at, running });
      return;
    }
    chat.count += 1;
    chat.updatedAt = Math.max(chat.updatedAt, at);
    chat.running ||= running;
  };
  for (const answer of answers) add(sideChatOf(answer), answer.question, answer.ts, false);
  for (const entry of pending) add(entry.chat, entry.question, entry.askedAt, entry.error === null);
  return [...chats.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}
