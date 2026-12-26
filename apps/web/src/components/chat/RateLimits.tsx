import { Fragment } from "react";
import type { AgentInfo, RateLimit, ThreadUsage } from "~/api/types";
import { type Translate, useT } from "~/i18n";
import { PRIMARY_AGENT } from "~/lib/primaryAgent";
import { cn } from "~/lib/utils";
import { type UsageDisplay, usePrefs } from "~/state/prefs";
import { useStore } from "~/state/store";
import { useNow } from "../hooks";
import { Popover, PopoverPopup, PopoverTrigger, Tip } from "../ui/overlay";

export interface RateLimitSource {
  limits: RateLimit[];
  /** Set when the limits come from the agent's stored snapshot rather than the live thread. */
  updatedAt: number | null;
  provider: string | null;
  source: string | null;
}

/** The core decides between the agent's own reading and the external feed. When the agent's own
 * reading won, the live thread's copy of it is fresher than the stored snapshot. */
export function rateLimitSource(usage: ThreadUsage | null | undefined, agent: AgentInfo | null | undefined): RateLimitSource {
  const external = Boolean(agent?.rateLimitsExternal);
  const provider = external ? null : (agent?.auth.provider ?? null);
  const source = external ? (agent?.rateLimitsSource ?? null) : null;
  if (!external && usage?.rateLimits && usage.rateLimits.length > 0) return { limits: usage.rateLimits, updatedAt: null, provider, source };
  return { limits: agent?.rateLimits ?? [], updatedAt: agent?.rateLimitsUpdatedAt ?? null, provider, source };
}

const clampPercent = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

export const remainingPercent = (limit: RateLimit) => clampPercent(100 - limit.usedPercent);
export const usedPercent = (limit: RateLimit) => clampPercent(limit.usedPercent);

export function shownPercent(limit: RateLimit, display: UsageDisplay) {
  return display === "used" ? usedPercent(limit) : remainingPercent(limit);
}

export function limitTone(limit: RateLimit) {
  const level = limitLevel(limit);
  if (level === "error") return "text-destructive";
  if (level === "warning") return "text-warning";
  return "text-muted-foreground";
}

export function limitBarTone(limit: RateLimit) {
  const level = limitLevel(limit);
  if (level === "error") return "bg-destructive";
  if (level === "warning") return "bg-warning";
  return "bg-muted-foreground/60";
}

export type UsageTone = "error" | "warning" | null;

export function limitLevel(limit: RateLimit): UsageTone {
  if (limit.usedPercent >= 100) return "error";
  if (limit.usedPercent >= 80) return "warning";
  return null;
}

export function formatSpan(ms: number, t: Translate) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return t("time.minutes", { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("time.hours", { n: hours });
  return t("time.days", { n: Math.round(hours / 24) });
}

export function resetLabel(limit: RateLimit, now: number, t: Translate) {
  if (limit.resetsAt == null) return null;
  if (limit.resetsAt <= now) return t("usage.reset");
  return t("usage.resetsIn", { time: formatSpan(limit.resetsAt - now, t) });
}

export function snapshotAge(updatedAt: number | null, now: number, t: Translate) {
  if (updatedAt == null) return null;
  const age = now - updatedAt;
  return age < 60_000 ? t("usage.updatedNow") : t("usage.updated", { time: formatSpan(age, t) });
}

/** "codex (5h)", "5-hour" or "weekly" become "5h" / "7d" for the inline pill; a multi-word group
 * such as "Gemini Models (5h)" keeps its first word ("Gemini 5h") so groups stay apart, and its
 * whole name when a sibling label would shorten the same way. Tooltips keep the agent's label. */
export function shortLimitLabel(label: string, siblings: readonly string[] = []) {
  const short = shortParts(label);
  if (!short.group) return short.window;
  const clash = siblings.some((other) => other !== label && shortParts(other).short === short.short);
  return clash ? `${short.group} ${short.window}` : short.short;
}

function shortParts(label: string) {
  const named = /^(.+?)\s*\(([^)]+)\)$/.exec(label.trim());
  const window = shortWindow((named?.[2] ?? label).trim());
  const group = named?.[1]?.trim() || null;
  if (!group) return { window, group, short: window };
  return { window, group, short: /\s/.test(group) ? `${group.split(/\s+/)[0]} ${window}` : window };
}

function shortWindow(inner: string) {
  const lower = inner.toLowerCase();
  const worded = /^(one|two|three|four|five|six|seven|eight|nine|ten|twelve|\d+)[_\s-](hour|day|week)s?(?:[_\s-](.+))?$/.exec(lower);
  if (worded) {
    const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
    const count = numbers[worded[1]!] ?? Number(worded[1]);
    const scope = worded[3] ? ` ${worded[3].replace(/_/g, " ")}` : "";
    return `${count}${worded[2]![0]}${scope}`;
  }
  if (lower === "weekly") return "7d";
  if (lower === "daily") return "1d";
  const span = /^(\d+)\s*-?\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?)$/.exec(lower);
  return span ? `${span[1]}${span[2]![0]}` : inner;
}

/** The two most constrained windows, kept in the order the agent reported them. */
function headline(limits: RateLimit[]) {
  const top = [...limits].sort((a, b) => b.usedPercent - a.usedPercent).slice(0, 2);
  return limits.filter((limit) => top.includes(limit));
}

// Usage chips follow the label / hairline / value rows of T3 Code's ThreadDetailsUsage (MIT).
export const usageChipClass =
  "inline-flex h-6 shrink-0 cursor-default items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs leading-none outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-accent";

export function usageValueClass(tone: UsageTone) {
  return cn(
    "font-medium tabular-nums",
    tone === "error" ? "text-error-foreground" : tone === "warning" ? "text-warning-foreground" : "text-foreground/80",
  );
}

export function usageFillClass(tone: UsageTone) {
  if (tone === "error") return "bg-error";
  if (tone === "warning") return "bg-warning";
  return "bg-foreground/80";
}

export function UsageHairline({ fill, tone, className }: { fill: number; tone: UsageTone; className?: string }) {
  return (
    <span aria-hidden className={cn("relative h-[3px] shrink-0 rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20", className)}>
      {fill > 0 ? (
        <span className={cn("absolute inset-y-0 left-0 rounded-full", usageFillClass(tone))} style={{ width: `max(${fill}%, 3px)` }} />
      ) : null}
    </span>
  );
}

export function RateLimitBadge({ source }: { source: RateLimitSource }) {
  const t = useT();
  const display = usePrefs((s) => s.usageDisplay);
  const now = useNow(30_000);
  const shown = headline(source.limits);
  const age = snapshotAge(source.updatedAt, now, t);
  const primaryKey = display === "used" ? "usage.used" : "usage.remaining";
  const secondaryKey = display === "used" ? "usage.remaining" : "usage.used";
  const labels = source.limits.map((limit) => limit.label);
  const summary = shown.map((limit) => `${shortLimitLabel(limit.label, labels)} ${t(primaryKey, { n: shownPercent(limit, display) })}`).join(", ");
  const details = (
    <div className="flex min-w-0 flex-col gap-1.5 py-0.5">
      <span className="font-medium text-foreground">{t("usage.limits")}</span>
      <div className="grid grid-cols-[auto_2.5rem_auto_auto_auto] items-center gap-x-2.5 gap-y-1 tabular-nums">
        {source.limits.map((limit) => {
          const tone = limitLevel(limit);
          const reset = resetLabel(limit, now, t);
          const other = display === "used" ? remainingPercent(limit) : usedPercent(limit);
          return (
            <Fragment key={limit.label}>
              <span className="max-w-36 truncate text-muted-foreground">{limit.label}</span>
              <UsageHairline fill={shownPercent(limit, display)} tone={tone} className="w-full" />
              <span className={usageValueClass(tone)}>{t(primaryKey, { n: shownPercent(limit, display) })}</span>
              <span className="text-muted-foreground">{t(secondaryKey, { n: other })}</span>
              <span className="text-muted-foreground">{reset ?? ""}</span>
              {limit.detail ? <span className="col-span-5 -mt-0.5 text-[11px] text-muted-foreground/80">{limit.detail}</span> : null}
            </Fragment>
          );
        })}
      </div>
      {age || source.source || source.provider ? (
        <div className="flex flex-col gap-0.5 text-muted-foreground">
          {source.source ? <span>{source.source}</span> : null}
          {age ? <span>{age}</span> : null}
          {!source.source && source.provider ? <span>{t("usage.routed", { provider: source.provider })}</span> : null}
        </div>
      ) : null}
    </div>
  );
  return (
    <Tip label={details} className="max-w-[min(28rem,calc(100vw-2rem))] px-2.5 py-1.5">
      <span role="img" tabIndex={0} aria-label={`${t("usage.limits")}: ${summary}`} className={cn(usageChipClass, "gap-2.5")}>
        {shown.map((limit) => {
          const tone = limitLevel(limit);
          const percent = shownPercent(limit, display);
          return (
            <span key={limit.label} className="inline-flex items-center gap-1.5">
              <span className="text-muted-foreground">{shortLimitLabel(limit.label, labels)}</span>
              <UsageHairline fill={percent} tone={tone} className="w-5" />
              <span className={usageValueClass(tone)}>{percent}%</span>
            </span>
          );
        })}
      </span>
    </Tip>
  );
}

export interface QuotaWindow {
  limit: RateLimit;
  /** "5h" or "7d". */
  span: string;
}

export interface QuotaGroup {
  /** The models that share these limits, when the agent names them. */
  name: string | null;
  /** From the shortest window to the longest. */
  windows: QuotaWindow[];
}

const SPAN_MINUTES: Record<string, number> = { m: 1, h: 60, d: 1440, w: 10_080 };

function spanMinutes(span: string) {
  const parsed = /^(\d+)([mhdw])/.exec(span);
  return parsed ? Number(parsed[1]) * SPAN_MINUTES[parsed[2]!]! : Number.MAX_SAFE_INTEGER;
}

export function quotaGroups(limits: readonly RateLimit[]): QuotaGroup[] {
  const groups = new Map<string | null, QuotaGroup>();
  for (const limit of limits) {
    const { group: name, window: span } = shortParts(limit.label);
    if (!groups.has(name)) groups.set(name, { name, windows: [] });
    groups.get(name)!.windows.push({ limit, span });
  }
  for (const group of groups.values()) group.windows.sort((a, b) => spanMinutes(a.span) - spanMinutes(b.span));
  return [...groups.values()];
}

/** The group that runs out first. */
export function tightestGroup(groups: readonly QuotaGroup[]): QuotaGroup | null {
  const used = (group: QuotaGroup) => Math.max(...group.windows.map(({ limit }) => limit.usedPercent));
  return groups.reduce<QuotaGroup | null>((tightest, group) => (tightest && used(tightest) >= used(group) ? tightest : group), null);
}

/** The model quota above the sidebar's settings row. It opens every group's limits. */
export function QuotaSummary() {
  const t = useT();
  const agent = useStore((s) => s.agents.find((candidate) => candidate.id === PRIMARY_AGENT));
  const loading = useStore((s) => s.agentsLoading && s.agents.length === 0);
  const display = usePrefs((s) => s.usageDisplay);
  const source = rateLimitSource(null, agent);
  const groups = quotaGroups(source.limits);
  const tightest = tightestGroup(groups);
  if (!tightest) return <p className="truncate px-2 py-1.5 text-xs text-muted-foreground">{loading ? t("common.loading") : t("usage.unavailable")}</p>;

  const shown = headline(tightest.windows.map(({ limit }) => limit));
  const windows = tightest.windows.filter(({ limit }) => shown.includes(limit));
  const name = tightest.name ?? t("usage.limits");
  const valueKey = display === "used" ? "usage.used" : "usage.remaining";
  const summary = windows.map(({ limit, span }) => `${span} ${t(valueKey, { n: shownPercent(limit, display) })}`).join(", ");
  return (
    <Popover>
      <PopoverTrigger
        type="button"
        aria-label={`${t("usage.limits")}: ${name}, ${summary}`}
        className="flex w-full flex-col gap-1 rounded-lg bg-muted px-2 py-1.5 text-start text-xs outline-none transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-secondary"
      >
        <span className="truncate text-muted-foreground">{name}</span>
        {windows.map(({ limit, span }) => {
          const tone = limitLevel(limit);
          const percent = shownPercent(limit, display);
          return (
            <span key={limit.label} className="flex h-4 items-center gap-2 tabular-nums">
              <span className="min-w-5 shrink-0 text-muted-foreground">{span}</span>
              <UsageHairline fill={percent} tone={tone} className="h-1 min-w-0 flex-1" />
              <span className={cn("min-w-8 shrink-0 text-end", usageValueClass(tone))}>{percent}%</span>
            </span>
          );
        })}
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" sideOffset={8} className="w-[min(20rem,calc(100vw-2rem))] p-0">
        <QuotaDetails groups={groups} source={source} />
      </PopoverPopup>
    </Popover>
  );
}

export function QuotaDetails({ groups, source }: { groups: QuotaGroup[]; source: RateLimitSource }) {
  const t = useT();
  const display = usePrefs((s) => s.usageDisplay);
  const now = useNow(30_000);
  const valueKey = display === "used" ? "usage.used" : "usage.remaining";
  const origin = source.source ?? (source.provider ? t("usage.viaLocal", { provider: source.provider }) : null);
  const meta = [origin, snapshotAge(source.updatedAt, now, t)].filter(Boolean).join(" · ");
  return (
    <div className="flex max-h-[min(32rem,70vh)] flex-col gap-3 overflow-y-auto p-3 text-xs">
      <div className="flex items-baseline justify-between gap-3">
        <span className="shrink-0 font-medium text-foreground">{t("usage.limits")}</span>
        {meta ? <span className="min-w-0 truncate text-2xs text-muted-foreground">{meta}</span> : null}
      </div>
      {groups.map((group) => (
        <div key={group.name} className="flex flex-col gap-1">
          {group.name ? <span className="truncate text-secondary-foreground">{group.name}</span> : null}
          {group.windows.map(({ limit, span }) => {
            const tone = limitLevel(limit);
            const percent = shownPercent(limit, display);
            return (
              <div key={limit.label} className="flex flex-col gap-0.5">
                <div className="flex items-center gap-2 tabular-nums">
                  <span className="min-w-5 max-w-24 shrink-0 truncate text-muted-foreground">{span}</span>
                  <UsageHairline fill={percent} tone={tone} className="h-1 min-w-0 flex-1" />
                  <span className={cn("shrink-0 text-end", usageValueClass(tone))}>{t(valueKey, { n: percent })}</span>
                  <span className="w-24 shrink-0 truncate text-end text-muted-foreground">{resetLabel(limit, now, t)}</span>
                </div>
                {limit.detail ? <span className="truncate text-2xs text-muted-foreground">{limit.detail}</span> : null}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
