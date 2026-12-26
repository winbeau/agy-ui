export type MentionPart = { text: string; name?: string };

/** Splits text at the `@name`s that `known` holds, the way Antigravity reads them: at a word start
 * and not followed by more name characters. */
export function splitMentions(text: string, known: ReadonlySet<string>): MentionPart[] {
  if (!text.includes("@")) return [{ text }];
  const parts: MentionPart[] = [];
  let last = 0;
  for (const match of text.matchAll(/(?<![\w@])@([\w-]+)/g)) {
    const name = match[1]!;
    if (!known.has(name)) continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: match[0], name });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

const ALERT = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n|$)/i;
export type AlertKind = "note" | "tip" | "important" | "warning" | "caution";

/** GitHub writes an alert as a quote whose first line is `[!NOTE]`. */
export function alertOf(quote: string): { kind: AlertKind; body: string } | null {
  const match = ALERT.exec(quote);
  return match ? { kind: match[1]!.toLowerCase() as AlertKind, body: quote.slice(match[0].length) } : null;
}
