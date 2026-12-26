import { expect, it } from "vitest";
import { adoptSideChats } from "./sideChats";

const answer = (id: string, question = "why?", text = "because") => ({ id, ts: 1, question, answer: text });

it("keeps an answer in its tab when the core gives it its own id", () => {
  const chats = { "local:1": "tab" };
  expect(adoptSideChats([answer("local:1")], [answer("old", "what?"), answer("a1")], chats)).toEqual({ "local:1": "tab", a1: "tab" });
  expect(adoptSideChats([answer("a1")], [answer("a1"), answer("a2")], { a1: "tab" })).toEqual({ a1: "tab" });
  expect(adoptSideChats([], [answer("a1")], chats)).toBe(chats);
});

it("tells the same question asked in two tabs apart", () => {
  const chats = { "local:1": "one", "local:2": "two" };
  expect(adoptSideChats([answer("local:1"), answer("local:2")], [answer("a"), answer("b")], chats)).toMatchObject({ a: "one", b: "two" });
});
