import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CpuIcon, GaugeIcon, RefreshCwIcon } from "lucide-react";
import { useMemo, useState } from "react";
import type { ConfigOption } from "~/api/types";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { actions } from "~/state/store";
import { ModelMark } from "../ModelMark";
import { Menu, MenuGroupLabel, MenuItem, MenuPopup, MenuSeparator, MenuSub, MenuSubPopup, MenuSubTrigger, MenuTrigger } from "../ui/overlay";
import { rememberedEffort } from "./modelEfforts";
import { limitFor } from "./modelLimits";
import { composerControlClass } from "./OptionPicker";
import { type Choice, prepare, recordedLabel } from "./optionChoices";
import { limitLevel, QuotaDetails, quotaGroups, type RateLimitSource, resetLabel } from "./RateLimits";

const EFFORT_OPTION = "thought_level";

/** One menu for the model and how hard it thinks: choosing a model keeps the effort last used with
 * it, and its submenu picks both at once. */
export function ModelPicker({
  agentId,
  model,
  effort,
  efforts,
  limits,
  hint,
  disabled,
  onChange,
  onRefresh,
}: {
  agentId: string | null;
  model: ConfigOption;
  effort: ConfigOption | undefined;
  /** Effort levels by model, where the agent has listed them. */
  efforts: Record<string, string[]>;
  limits: RateLimitSource;
  /** Why the shown model may not be the one the conversation uses. */
  hint?: string;
  disabled?: boolean;
  /** `level` comes with a model whose effort was chosen in the same step. */
  onChange: (optionId: string, value: string, level?: { optionId: string; value: string }) => void;
  onRefresh?: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const models = useMemo(() => prepare(model, t), [model, t]);
  const levels = useMemo(() => (effort ? prepare(effort, t) : []), [effort, t]);
  const effortId = effort?.id ?? EFFORT_OPTION;
  const current = models.find((choice) => choice.value === model.currentValue);
  const level = levels.find((choice) => choice.value === effort?.currentValue);
  const limitOf = (choice: Pick<Choice, "label">) => {
    const limit = limitFor(limits.limits, choice.label);
    const tone = limit && limitLevel(limit);
    return limit && tone ? { tone, title: [limit.label, resetLabel(limit, Date.now(), t)].filter(Boolean).join(" · ") } : null;
  };
  const gauge = (choice: Pick<Choice, "label">) => {
    const limit = limitOf(choice);
    return limit ? (
      <span title={limit.title} className={cn("shrink-0", limit.tone === "error" ? "text-error" : "text-warning")}>
        <GaugeIcon className="size-3.5 text-current" />
      </span>
    ) : null;
  };

  const levelsOf = (choice: Choice) => {
    if (choice.value === model.currentValue && levels.length > 0) return levels.map(({ value, label }) => ({ value, label }));
    return (efforts[choice.value] ?? []).map((value) => ({ value, label: recordedLabel(effort, value, t) }));
  };
  const levelIn = (choice: Choice) => (choice.value === model.currentValue ? effort?.currentValue : rememberedEffort(agentId, choice.value, effortId));

  const pickModel = (choice: Choice) => {
    if (choice.value !== model.currentValue) onChange(model.id, choice.value);
  };
  const pickLevel = (choice: Choice, value: string) => {
    if (choice.value !== model.currentValue) onChange(model.id, choice.value, { optionId: effortId, value });
    else if (value !== effort?.currentValue) onChange(effortId, value);
  };

  const groups = quotaGroups(limits.limits);
  const openMenu = (next: boolean) => {
    setOpen(next);
    if (next && groups.length > 0) void actions.refreshLimits().catch(() => undefined);
  };
  return (
    <Menu open={open} onOpenChange={openMenu}>
      <MenuTrigger
        disabled={disabled}
        aria-label={`${t("composer.model")}: ${[current?.label ?? model.currentValue, level?.label].filter(Boolean).join(" ")}`}
        title={hint}
        className={cn(composerControlClass, "min-w-0 shrink ps-2 pe-1.5", hint && "text-muted-foreground")}
      >
        <ModelMark model={model.currentValue} fallback={<CpuIcon />} />
        <span className="min-w-0 truncate">
          {current?.label ?? model.currentValue}
          {level ? <span className="text-muted-foreground"> {level.label}</span> : null}
        </span>
        {current ? gauge(current) : null}
        <ChevronDownIcon className="size-3.5 shrink-0" />
      </MenuTrigger>
      <MenuPopup side="top" align="start" sideOffset={8} className="w-80 rounded-xl">
        <div className="flex h-7 items-center ps-2 pe-1">
          <MenuGroupLabel className="flex-1 p-0">{t("composer.model")}</MenuGroupLabel>
          {onRefresh ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={t("composer.refreshOptions")}
              title={t("composer.refreshOptions")}
              onClick={onRefresh}
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <RefreshCwIcon className="size-3.5" />
            </button>
          ) : null}
        </div>
        {models.map((choice) => {
          const selected = choice.value === model.currentValue;
          const offered = levelsOf(choice);
          const chosen = levelIn(choice);
          const row = (
            <>
              <ModelMark model={choice.value} fallback={<CpuIcon className="size-4 shrink-0 text-muted-foreground" />} />
              <span className="min-w-0 truncate">
                {choice.label}
                {chosen ? <span className="text-muted-foreground"> {offered.find((entry) => entry.value === chosen)?.label ?? recordedLabel(effort, chosen, t)}</span> : null}
              </span>
              {gauge(choice)}
              {selected ? <CheckIcon className="ms-auto size-4 text-foreground" /> : offered.length > 0 ? <ChevronRightIcon className="ms-auto size-3.5" /> : null}
            </>
          );
          const className = cn("rounded-lg", selected && "text-foreground");
          if (offered.length === 0) {
            return (
              <MenuItem key={choice.value} title={choice.description ?? undefined} className={className} onClick={() => pickModel(choice)}>
                {row}
              </MenuItem>
            );
          }
          return (
            <MenuSub key={choice.value}>
              <MenuSubTrigger
                className={className}
                onClick={() => {
                  setOpen(false);
                  pickModel(choice);
                }}
              >
                {row}
              </MenuSubTrigger>
              <MenuSubPopup className="rounded-xl">
                <MenuGroupLabel>{t("composer.effort")}</MenuGroupLabel>
                {offered.map((entry) => (
                  <MenuItem key={entry.value} className="rounded-lg" onClick={() => pickLevel(choice, entry.value)}>
                    <span className="flex-1">{entry.label}</span>
                    {selected && entry.value === chosen ? <CheckIcon className="size-4 text-foreground" /> : null}
                  </MenuItem>
                ))}
              </MenuSubPopup>
            </MenuSub>
          );
        })}
        {groups.length > 0 ? (
          <>
            <MenuSeparator />
            <MenuSub>
              <MenuSubTrigger className="rounded-lg">
                <GaugeIcon />
                <span className="flex-1">{t("usage.view")}</span>
                <ChevronRightIcon className="size-3.5" />
              </MenuSubTrigger>
              <MenuSubPopup className="w-80 rounded-xl">
                <QuotaDetails groups={groups} source={limits} />
              </MenuSubPopup>
            </MenuSub>
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
