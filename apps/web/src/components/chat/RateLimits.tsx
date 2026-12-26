import { ArrowRightIcon, RefreshCwIcon } from "lucide-react";
import { Fragment, useState } from "react";
import type { AgentInfo, RateLimit } from "~/api/types";
import { type Translate, useT } from "~/i18n";
import { PRIMARY_AGENT } from "~/lib/primaryAgent";
import { cn } from "~/lib/utils";
import { type UsageDisplay, usePrefs } from "~/state/prefs";
import { actions, useStore } from "~/state/store";
import { useNow } from "../hooks";
import { Popover, PopoverClose, PopoverPopup, PopoverTrigger, Tip } from "../ui/overlay";
import { Ring } from "../ui/primitives";
import { limitFor } from "./modelLimits";

export interface RateLimitSource {
  limits: RateLimit[];
  /** When the limits were read. */
  updatedAt: number | null;
  provider: string | null;
  source: string | null;
}

/** What an agent has left. Limits belong to the account, so the agent's latest reading counts and
 * never the copy that some thread got when its last turn ended. */
export function rateLimitSource(agent: AgentInfo | null | undefined, now: number): RateLimitSource {
  const external = Boolean(agent?.rateLimitsExternal);
  return {
    limits: (agent?.rateLimits ?? []).map((limit) => asOf(limit, now)),
    updatedAt: agent?.rateLimitsUpdatedAt ?? null,
    provider: external ? null : (agent?.auth.provider ?? null),
    source: external ? (agent?.rateLimitsSource ?? null) : null,
  };
}

/** A window that started over since it was read has everything left again. */
function asOf(limit: RateLimit, now: number): RateLimit {
  return limit.resetsAt !== null && limit.resetsAt <= now ? { ...limit, usedPercent: 0, resetsAt: null } : limit;
}

/** Rounds, but shows 0 and 100 only when nothing or everything is used. */
export function usedPercent({ usedPercent: used }: RateLimit) {
  if (used <= 0 || used >= 100) return used <= 0 ? 0 : 100;
  return Math.max(1, Math.min(99, Math.round(used)));
}
export const remainingPercent = (limit: RateLimit) => 100 - usedPercent(limit);

export function shownPercent(limit: RateLimit, display: UsageDisplay) {
  return display === "used" ? usedPercent(limit) : remainingPercent(limit);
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
  if (limit.resetsAt == null || limit.resetsAt <= now) return null;
  return t("usage.resetsIn", { time: formatLeft(limit.resetsAt - now, t) });
}

/** The two largest units, as in "3h 24m". */
function formatLeft(ms: number, t: Translate) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const [large, small] =
    hours >= 24
      ? [t("time.days", { n: Math.floor(hours / 24) }), hours % 24 && t("time.hours", { n: hours % 24 })]
      : [hours && t("time.hours", { n: hours }), minutes % 60 && t("time.minutes", { n: minutes % 60 })];
  return [large, small].filter(Boolean).join(" ");
}

export function snapshotAge(updatedAt: number | null, now: number, t: Translate) {
  if (updatedAt == null) return null;
  const age = now - updatedAt;
  return age < 60_000 ? t("usage.updatedNow") : t("usage.updated", { time: formatSpan(age, t) });
}

/** "codex (5h)", "5-hour" or "weekly" become "5h" / "7d" for the inline pill; a multi-word group
 * such as "Gemini Models (5h)" keeps its first word ("Gemini 5h") so groups stay apart, and its
 * whole name when a sibling label would shorten the same way. Tooltips keep the agent's label. */
function shortLimitLabel(label: string, siblings: readonly string[] = []) {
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

/** The group a model draws on. Without one, the first that the agent reports. */
export function groupInUse(groups: readonly QuotaGroup[], model: string | null): QuotaGroup | null {
  const windows = groups.flatMap((group) => group.windows);
  const limit = model ? limitFor(windows.map((window) => window.limit), model) : undefined;
  return groups.find((group) => group.windows.some((window) => window.limit === limit)) ?? groups[0] ?? null;
}

function quotaTone(limit: RateLimit) {
  return limitLevel(limit) ?? "success";
}

function windowLabel(span: string, t: Translate) {
  return span === "7d" || span === "1w" ? t("usage.weekly") : t("usage.window", { span });
}

/** How much is left of what the open conversation's model draws on. It opens every group's limits. */
export function QuotaRing() {
  const t = useT();
  const agent = useStore((s) => s.agents.find((candidate) => candidate.id === PRIMARY_AGENT));
  const model = useStore((s) => (s.route.view === "thread" ? ((s.threads[s.route.threadId] ?? s.open[s.route.threadId]?.summary)?.model ?? null) : null));
  const display = usePrefs((s) => s.usageDisplay);
  const source = rateLimitSource(agent, useNow(30_000));
  const groups = quotaGroups(source.limits);
  const group = groupInUse(groups, model);
  if (!group) return null;

  const [limit] = headline(group.windows.map((window) => window.limit)).sort((a, b) => b.usedPercent - a.usedPercent);
  const valueKey = display === "used" ? "usage.used" : "usage.remaining";
  const summary = group.windows.map((window) => `${windowLabel(window.span, t)}: ${t(valueKey, { n: shownPercent(window.limit, display) })}`).join(", ");
  return (
    <Popover onOpenChange={(open) => void (open && actions.refreshLimits().catch(() => undefined))}>
      <PopoverTrigger
        type="button"
        aria-label={`${group.name ?? t("usage.limits")}, ${summary}`}
        title={[group.name, summary].filter(Boolean).join(" · ")}
        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-sidebar-row-active"
      >
        <Ring percent={shownPercent(limit!, display)} tone={quotaTone(limit!)} />
      </PopoverTrigger>
      <PopoverPopup side="top" align="end" sideOffset={8} className="w-[min(21rem,calc(100vw-1rem))] rounded-xl p-0">
        <QuotaDetails
          groups={groups}
          source={source}
          action={
            <PopoverClose
              onClick={() => actions.navigate({ view: "settings", section: "agents" })}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm text-foreground outline-none hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("usage.seeAll")}
              <ArrowRightIcon className="size-3.5" />
            </PopoverClose>
          }
        />
      </PopoverPopup>
    </Popover>
  );
}

const BAR = { error: "bg-error", warning: "bg-warning", success: "bg-success" } as const;

export function QuotaDetails({ groups, source, action }: { groups: QuotaGroup[]; source: RateLimitSource; action?: React.ReactNode }) {
  const t = useT();
  return (
    <div className="flex max-h-[min(32rem,70vh)] flex-col gap-3.5 overflow-y-auto px-3 pt-2.5 pb-3 text-sm">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="min-w-0 truncate text-muted-foreground">{t("usage.title")}</span>
        {action}
      </div>
      <QuotaLimits groups={groups} source={source} />
    </div>
  );
}

/** Every group's limits: what is left, when it comes back, and a bar for each. Below them, how old
 * the numbers are and a way to read them again. */
export function QuotaLimits({ groups, source }: { groups: QuotaGroup[]; source: RateLimitSource }) {
  const t = useT();
  const display = usePrefs((s) => s.usageDisplay);
  const now = useNow(30_000);
  const valueKey = display === "used" ? "usage.used" : "usage.remaining";
  const origin = source.source ?? (source.provider ? t("usage.viaLocal", { provider: source.provider }) : null);
  const meta = [origin, snapshotAge(source.updatedAt, now, t)].filter(Boolean).join(" · ");
  const [state, setState] = useState<"idle" | "reading" | "failed">("idle");
  const refresh = () => {
    setState("reading");
    actions.refreshLimits().then(
      () => setState("idle"),
      () => setState("failed"),
    );
  };
  return (
    <>
      {groups.map((group) => (
        <section key={group.name} className="flex flex-col gap-2.5">
          {group.name ? <h3 className="truncate font-medium text-foreground">{group.name}</h3> : null}
          {group.windows.map(({ limit, span }) => {
            const percent = shownPercent(limit, display);
            const tone = quotaTone(limit);
            return (
              <div key={limit.label} className="flex flex-col gap-1.5">
                <div className="flex items-baseline gap-2 text-xs text-muted-foreground tabular-nums">
                  <span className="shrink-0 text-sm text-secondary-foreground">{windowLabel(span, t)}</span>
                  <span className="min-w-0 flex-1 truncate text-end">{resetLabel(limit, now, t)}</span>
                  <span className={cn("shrink-0 font-medium", tone === "error" ? "text-error-foreground" : tone === "warning" ? "text-warning-foreground" : "text-secondary-foreground")}>{t(valueKey, { n: percent })}</span>
                </div>
                <span aria-hidden className="h-1 overflow-hidden rounded-full bg-muted-foreground/20">
                  {percent > 0 ? <span className={cn("block h-full rounded-full", BAR[tone])} style={{ width: `max(${percent}%, 4px)` }} /> : null}
                </span>
                {limit.detail ? <span className="truncate text-2xs text-muted-foreground">{limit.detail}</span> : null}
              </div>
            );
          })}
        </section>
      ))}
      <div className="-mb-1 flex items-center justify-between gap-2 text-2xs text-muted-foreground">
        <span role="status" className={cn("min-w-0 truncate", state === "failed" && "text-error-foreground")}>
          {state === "failed" ? t("usage.refreshFailed") : meta}
        </span>
        <button
          type="button"
          aria-label={t("usage.refresh")}
          title={t("usage.refresh")}
          disabled={state === "reading"}
          onClick={refresh}
          className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"
        >
          <RefreshCwIcon className={cn("size-3", state === "reading" && "animate-spin motion-reduce:animate-none")} />
        </button>
      </div>
    </>
  );
}
