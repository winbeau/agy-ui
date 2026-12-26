import { expect, it } from "vitest";
import { sideChatList } from "./sideChats";

const answer = (id: string, ts: number, question: string, chat?: string) => ({ id, ts, question, answer: "because", ...(chat ? { chat } : {}) });
const asked = (chat: string, askedAt: number, question: string, error: string | null = null) => ({ chat, askedAt, question, error });

it("lists the side chats of a thread, newest activity first", () => {
  const answers = [answer("1", 10, "First?", "a"), answer("2", 20, "Other?", "b"), answer("3", 30, "And then?", "a")];
  expect(sideChatList(answers, [])).toEqual([
    { id: "a", title: "First?", count: 2, updatedAt: 30, running: false },
    { id: "b", title: "Other?", count: 1, updatedAt: 20, running: false },
  ]);
  expect(sideChatList([], [])).toEqual([]);
});

it("treats an answer recorded without a chat as a chat of its own, which can go on", () => {
  const answers = [answer("old", 10, "Why?"), answer("older", 5, "Why?"), answer("new", 20, "So?", "old")];
  expect(sideChatList(answers, []).map(({ id, title, count }) => [id, title, count])).toEqual([
    ["old", "Why?", 2],
    ["older", "Why?", 1],
  ]);
});

it("includes questions that have no answer yet", () => {
  const list = sideChatList([answer("1", 10, "First?", "a")], [asked("b", 40, "Still running?"), asked("a", 50, "Failed?", "overloaded")]);
  expect(list).toEqual([
    { id: "a", title: "First?", count: 2, updatedAt: 50, running: false },
    { id: "b", title: "Still running?", count: 1, updatedAt: 40, running: true },
  ]);
  expect(sideChatList([answer("1", 10, "First?", "a")], [asked("a", 60, "More?")])[0]).toMatchObject({ title: "First?", count: 2, updatedAt: 60, running: true });
});

it("names a side chat by its first question on one line, without the command or a quote", () => {
  const title = (question: string) => sideChatList([answer("1", 1, question)], [])[0]!.title;
  expect(title("/btw  what is\n  this?")).toBe("what is this?");
  expect(title("/btwx stays")).toBe("/btwx stays");
  expect(title("> quoted text\n\nWhat does it mean?")).toBe("What does it mean?");
  expect(title("> only a quote")).toBe("only a quote");
});
