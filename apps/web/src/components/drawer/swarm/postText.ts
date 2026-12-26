const LEADING_NAMES = /^(?:@[\w-]+[\s,:–—-]*)+/;
const DONE_TAG = /^(?:\*\*|\*|`|_)*\[done\](?:\*\*|\*|`|_)*[\s:,.–—-]*/i;
const SAYS_DONE = /\b(?:done|completed?|approved)\b|已完成/i;
const NOT_DONE = /\b(?:not|never|until|unless|when|once|if|before|almost|nearly|half|partly|to be|isn['’]t|aren['’]t)\b[^.;]{0,24}\b(?:done|completed?|approved)\b/i;

/** Markdown as one line of plain words, for places that have room for one. */
export function plainLine(text: string) {
  return text
    .replace(/```[^\n]*/g, " ")
    .replace(/^\s*\|.*$/gm, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|[-*+]|>|\d+\.)\s+/gm, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** What a post says, without the names it calls on and its `[done]` tag. */
export function postLine(text: string) {
  return plainLine(text.trim().replace(LEADING_NAMES, "").replace(DONE_TAG, "")).slice(0, 240);
}

/** Members close a task with a `[done]` tag, or say so in the first line of their last post. */
export function saysDone(text: string) {
  const body = text.trim().replace(LEADING_NAMES, "");
  if (DONE_TAG.test(body)) return true;
  const first = body.split("\n", 1)[0]!.slice(0, 200);
  return SAYS_DONE.test(first) && !NOT_DONE.test(first);
}

export function closesSwarm(text: string) {
  return DONE_TAG.test(text.trim().replace(LEADING_NAMES, ""));
}

const TITLE_WORDS = 14;

/** A short title: no remarks in brackets, no closing full stop, a limited number of words. */
export function shortTitle(text: string) {
  const words = plainLine(text)
    .replace(/\s*\([^)]*\)/g, "")
    .trim()
    .split(" ");
  const cut = words.slice(0, TITLE_WORDS).join(" ");
  return words.length > TITLE_WORDS ? `${cut.replace(/[,;:.]$/, "")}…` : cut.replace(/\.$/, "");
}

/** Briefs address the member ("@ui You own the sidebar."); as a title only the work counts. */
export function briefTitle(brief: string, name: string) {
  const sentence = plainLine(brief.trim().replace(LEADING_NAMES, "")).split(/(?<=[.!?])\s/, 1)[0]!;
  const work = sentence
    .replace(/^(?:you\s+(?:are|own|handle|run|lead)|your\s+(?:role|job|task|goal)\s+is(?:\s+to)?|(?:role|task|assignment)\s*:)\s+/i, "")
    .replace(new RegExp(`^@?${name.replace(/[^\w-]/g, "\\$&")}(?![\\w-])\\s*[,:–—-]?\\s*`, "i"), "")
    .replace(/^(?:the|an?)\s+/i, "")
    .trim();
  return work ? work[0]!.toUpperCase() + work.slice(1) : "";
}

/** The board names an effort only when it is unusual: `gemini-4-neon-high` reads `gemini-4-neon`. */
export function shortModel(model: string) {
  return model.replace(/-(?:high|medium)$/i, "");
}

/** `#540` in a post names another post. Marks the ones before `seq` as links to it, outside code,
 * links and addresses. */
export function linkPosts(text: string, seq: number) {
  if (!text.includes("#")) return text;
  return text.replace(/```[\s\S]*?(?:```|$)|(`+)[^`][\s\S]*?\1|\[[^\]\n]*\]\([^)\n]*\)|\b[a-z][a-z0-9+.-]*:\/\/\S+|(?<![\w&/#[])#(\d{1,6})(?![\w-])/gi, (match, _ticks, target?: string) => {
    const number = Number(target);
    return target && number > 0 && number < seq ? `[#${target}](#${target})` : match;
  });
}
