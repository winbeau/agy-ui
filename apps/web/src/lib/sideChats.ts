import type { SideAnswer } from "~/api/types";

/** The core names an answer only after it was first shown, so what replaces a shown answer takes
 * over the tab it was shown in. Returns the same object when nothing changes hands. */
export function adoptSideChats(shown: readonly SideAnswer[], next: readonly SideAnswer[], chats: Record<string, string>): Record<string, string> {
  const orphans = shown.filter((answer) => chats[answer.id] && !next.some((entry) => entry.id === answer.id));
  let result = chats;
  for (const answer of next) {
    if (result[answer.id]) continue;
    const at = orphans.findIndex((orphan) => orphan.question === answer.question && orphan.answer === answer.answer);
    if (at < 0) continue;
    const [orphan] = orphans.splice(at, 1);
    result = { ...result, [answer.id]: result[orphan!.id]! };
  }
  return result;
}
