import { alertOf } from "./mentions";

/** Text quoted into a message. The composer shows it as one short pill, whose characters stand in the
 * draft as `token`; the agent gets the whole text as a Markdown quote. */
export interface Quote {
  token: string;
  text: string;
}

const MARK = "❝";
const LABEL_LENGTH = 25;

/** Turns selected message text into a Markdown blockquote. Lines are kept as selected, including
 * indentation, trailing spaces and blank lines inside the selection, so quoted code keeps its shape. */
export function quoteMarkdown(selected: string): string {
  const lines = selected.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length && !lines[0]!.trim()) lines.shift();
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  return lines.map((line) => (line.trim() ? `> ${line}` : ">")).join("\n");
}

/** The start of a quote on one line, as its pill shows it. */
export function quoteLabel(text: string): string {
  const characters = [...text.replace(/\s+/g, " ").trim()];
  return characters.length > LABEL_LENGTH ? `${characters.slice(0, LABEL_LENGTH).join("").trimEnd()}…` : characters.join("");
}

/** Puts a quote between `start` and `end` of a draft, as a pill with a space after it. */
export function insertQuote(draft: { text: string; quotes: readonly Quote[] }, start: number, end: number, selected: string) {
  const text = selected.replace(/\r\n?/g, "\n").replace(/^(?:[^\S\n]*\n)+|\s+$/g, "");
  const base = MARK + quoteLabel(text).replaceAll(" ", "\u00a0");
  let token = base;
  for (let copy = 2; draft.quotes.some((quote) => quote.token === token && quote.text !== text); copy += 1) token = `${base}\u00a0(${copy})`;
  const before = draft.text.slice(0, start);
  const head = `${before}${before && !/\s$/.test(before) ? " " : ""}${token} `;
  return {
    text: head + draft.text.slice(end).replace(/^ /, ""),
    quotes: draft.quotes.some((quote) => quote.token === token) ? [...draft.quotes] : [...draft.quotes, { token, text }],
    caret: head.length,
  };
}

export interface QuoteRange {
  start: number;
  end: number;
  quote: Quote;
}

/** Where the pills stand in a draft. */
export function quoteRanges(text: string, quotes: readonly Quote[]): QuoteRange[] {
  if (quotes.length === 0) return [];
  const longestFirst = [...quotes].sort((a, b) => b.token.length - a.token.length);
  const ranges: QuoteRange[] = [];
  for (let at = text.indexOf(MARK); at >= 0; ) {
    const quote = longestFirst.find((entry) => text.startsWith(entry.token, at));
    const end = at + (quote?.token.length ?? 1);
    if (quote) ranges.push({ start: at, end, quote });
    at = text.indexOf(MARK, end);
  }
  return ranges;
}

/** Keeps pills whole: an edit that cuts into one takes the rest of it along. Returns null when the
 * edit left every pill intact. */
export function repairQuoteEdit(previous: string, next: string, quotes: readonly Quote[]): { text: string; caret: number } | null {
  const ranges = quoteRanges(previous, quotes);
  if (ranges.length === 0) return null;
  const shorter = Math.min(previous.length, next.length);
  let head = 0;
  while (head < shorter && previous[head] === next[head]) head += 1;
  let tail = 0;
  while (tail < shorter - head && previous[previous.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
  const from = head;
  const to = previous.length - tail;
  const cut = ranges.filter(({ start, end }) => (from === to ? start < from && from < end : start < to && end > from && (start < from || end > to)));
  if (cut.length === 0) return null;
  const start = Math.min(from, cut[0]!.start);
  const end = Math.max(to, cut.at(-1)!.end);
  const inserted = next.slice(from, next.length - tail);
  return { text: previous.slice(0, start) + inserted + previous.slice(end), caret: start + inserted.length };
}

/** What a draft says to the agent: every pill becomes a Markdown quote of the whole text. */
export function expandQuotes(text: string, quotes: readonly Quote[]): string {
  const blocks: string[] = [];
  let last = 0;
  for (const { start, end, quote } of quoteRanges(text, quotes)) {
    const before = last === 0 ? text.slice(0, start).trimEnd() : text.slice(last, start).trim();
    if (before) blocks.push(before);
    blocks.push(quoteMarkdown(quote.text));
    last = end;
  }
  if (last === 0) return text;
  const rest = text.slice(last).trimStart();
  if (rest) blocks.push(rest);
  return blocks.join("\n\n");
}

export type MessagePart = { kind: "text" | "quote"; text: string };

/** Splits a sent message into its own words and the text it quotes. Alerts and fenced code stay text. */
export function messageParts(message: string): MessagePart[] {
  if (!/^>/m.test(message)) return message ? [{ kind: "text", text: message }] : [];
  const parts: { kind: "text" | "quote"; lines: string[] }[] = [];
  let fence = "";
  for (const line of message.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const quoted = !fence && /^>(?: |$)/.test(line);
    if (!quoted && mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = "";
    }
    const kind = quoted ? "quote" : "text";
    const body = quoted ? line.slice(2) : line;
    if (parts.at(-1)?.kind === kind) parts.at(-1)!.lines.push(body);
    else parts.push({ kind, lines: [body] });
  }
  const read = parts.map(({ kind, lines }): MessagePart => {
    const text = lines.join("\n");
    if (kind === "quote" && (!text.trim() || alertOf(text))) return { kind: "text", text: lines.map((line) => (line ? `> ${line}` : ">")).join("\n") };
    return { kind, text };
  });
  return read
    .map((part, index) => {
      if (part.kind === "quote") return part;
      let { text } = part;
      if (read[index - 1]?.kind === "quote") text = text.replace(/^\s+/, "");
      if (read[index + 1]?.kind === "quote") text = text.trimEnd();
      return { ...part, text };
    })
    .filter((part) => part.text !== "");
}

/** A sent message as a draft again, its quotes back as pills. */
export function draftOfMessage(message: string): { text: string; quotes: Quote[] } {
  let draft: { text: string; quotes: Quote[] } = { text: "", quotes: [] };
  const parts = messageParts(message);
  if (!parts.some((part) => part.kind === "quote")) return { text: message, quotes: [] };
  for (const part of parts) {
    if (part.kind === "text") draft.text += part.text;
    else draft = insertQuote(draft, draft.text.length, draft.text.length, part.text);
  }
  return { text: draft.text, quotes: draft.quotes };
}

/** Text as it is compared when looking for the place a quote came from. */
export function plainWords(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
