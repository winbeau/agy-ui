import type { Translate } from "~/i18n";

const MINUTE = 60_000;

/** How long nothing has happened, as a length of time that also reads well past a month, unlike a
 * relative date. Null under a minute. */
export function quietFor(since: number, t: Translate, now: number) {
  const minutes = Math.floor((now - since) / MINUTE);
  if (minutes < 1) return null;
  if (minutes < 60) return t("time.minutes", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("time.hours", { n: hours });
  const days = Math.floor(hours / 24);
  return days < 14 ? t("time.days", { n: days }) : t("time.weeks", { n: Math.floor(days / 7) });
}
