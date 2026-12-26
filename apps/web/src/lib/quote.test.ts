import { describe, expect, it } from "vitest";
import { draftOfMessage, expandQuotes, insertQuote, messageParts, quoteLabel, quoteRanges, repairQuoteEdit } from "./quote";

const empty = { text: "", quotes: [] };

describe("quotes in a draft", () => {
  it("stand as a short pill and go out whole", () => {
    const long = "首个红区大重构卡一落盘,\n立刻唤醒双门严审并推进剩余 40 发主攻弹药";
    const draft = insertQuote({ text: "关于这个", quotes: [] }, 4, 4, long);
    expect(draft.text).toBe("关于这个 ❝首个红区大重构卡一落盘,\u00a0立刻唤醒双门严审并推进剩… ");
    expect(draft.caret).toBe(draft.text.length);
    expect(expandQuotes(`${draft.text}为什么?`, draft.quotes)).toBe(`关于这个\n\n> 首个红区大重构卡一落盘,\n> 立刻唤醒双门严审并推进剩余 40 发主攻弹药\n\n为什么?`);
  });

  it("keep apart when they start alike", () => {
    const one = insertQuote(empty, 0, 0, "The same first twenty-five letters, one");
    const two = insertQuote(one, one.caret, one.caret, "The same first twenty-five letters, two");
    expect(two.quotes).toHaveLength(2);
    expect(expandQuotes(two.text, two.quotes)).toBe("> The same first twenty-five letters, one\n\n> The same first twenty-five letters, two");
  });

  it("are not confused with a shorter quote or with typed text", () => {
    const one = insertQuote(empty, 0, 0, "ab");
    const two = insertQuote(one, one.caret, one.caret, "abc");
    expect(quoteRanges(two.text, two.quotes).map((range) => range.quote.text)).toEqual(["ab", "abc"]);
    expect(expandQuotes("❝not a quote", one.quotes)).toBe("❝not a quote");
    expect(expandQuotes("plain  text ", [])).toBe("plain  text ");
  });

  it("are removed as one piece", () => {
    const { text, quotes } = insertQuote({ text: "see ok", quotes: [] }, 4, 4, "hello world");
    expect(text).toBe("see ❝hello\u00a0world ok");
    const end = text.indexOf(" ok");
    expect(repairQuoteEdit(text, text.slice(0, end - 1) + text.slice(end), quotes)).toEqual({ text: "see  ok", caret: 4 });
    expect(repairQuoteEdit(text, `${text.slice(0, 7)}x${text.slice(7)}`, quotes)).toEqual({ text: "see x ok", caret: 5 });
    expect(repairQuoteEdit(text, `${text}!`, quotes)).toBeNull();
    expect(repairQuoteEdit(text, "see  ok", quotes)).toBeNull();
  });
});

describe("quotes in a sent message", () => {
  it("are told apart from the writer's words", () => {
    expect(messageParts("As said\n\n> first\n> second\n\nwhy?")).toEqual([
      { kind: "text", text: "As said" },
      { kind: "quote", text: "first\nsecond" },
      { kind: "text", text: "why?" },
    ]);
  });

  it("leave code, alerts and comparisons alone", () => {
    for (const text of ["```\n> not a quote\n```", "> [!NOTE]\n> careful", "a > b", ">>> print(1)", "text"]) {
      expect(messageParts(text)).toEqual([{ kind: "text", text }]);
    }
  });

  it("come back as pills when the message is edited", () => {
    const sent = "As said\n\n> first line of a rather long quoted text\n\nwhy?";
    const draft = draftOfMessage(sent);
    expect(draft.text).toBe(`As said ❝${quoteLabel("first line of a rather long quoted text").replaceAll(" ", "\u00a0")} why?`);
    expect(expandQuotes(draft.text, draft.quotes)).toBe(sent);
  });
});
