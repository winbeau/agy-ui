import { BrainIcon, CheckIcon, ChevronDownIcon, CpuIcon, FilePenLineIcon, ListTodoIcon, LockIcon, type LucideIcon, SearchIcon, ShieldAlertIcon, ShieldIcon, SlidersHorizontalIcon } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { ConfigOption } from "~/api/types";
import { useT } from "~/i18n";
import { PRIMARY_AGENT } from "~/lib/primaryAgent";
import { cn } from "~/lib/utils";
import { useStore } from "~/state/store";
import {
  Menu,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
  Popover,
  PopoverPopup,
  PopoverTrigger,
} from "../ui/overlay";
import { type Choice, optionText, prepare } from "./optionChoices";

const categoryIcons = {
  model: CpuIcon,
  thought_level: BrainIcon,
  mode: ShieldIcon,
  other: SlidersHorizontalIcon,
} as const;

/** How a permission mode is drawn, by the words agents use for it. */
function modeIcon({ value, danger }: Pick<Choice, "value" | "danger">): LucideIcon {
  if (danger) return ShieldAlertIcon;
  if (/plan/i.test(value)) return ListTodoIcon;
  if (/edit/i.test(value)) return FilePenLineIcon;
  return /default|review|ask/i.test(value) ? LockIcon : ShieldIcon;
}

const SEARCHABLE_AFTER = 12;

// Trigger styling follows T3 Code's ComposerControl (MIT).
export const composerControlClass =
  "relative inline-flex h-7 shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-base text-secondary-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground data-popup-open:bg-secondary data-popup-open:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-64 sm:text-[0.8125rem] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:-mx-0.5 [&_svg:not([class*='text-'])]:text-muted-foreground [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4";


function sections(choices: Choice[]) {
  const map = new Map<string, Choice[]>();
  for (const choice of choices) map.set(choice.section, [...(map.get(choice.section) ?? []), choice]);
  return [...map.entries()];
}

/** Similar names often differ only at the end, so a long one wraps; past two lines, hovering shows it in full. */
function ChoiceLabel({ label, className }: { label: string; className?: string }) {
  return (
    <span
      className={cn("line-clamp-2 min-w-0 wrap-anywhere", className)}
      onPointerEnter={(event) => {
        const element = event.currentTarget;
        element.title = element.scrollHeight > element.clientHeight ? label : "";
      }}
    >
      {label}
    </span>
  );
}

/** Renders any agent-reported setting the same way: the agent decides which ones exist. */
export function OptionPicker({
  option,
  onChange,
  disabled,
  iconOnly,
  fullWidth,
}: {
  option: ConfigOption;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** A narrow composer shows the setting by its icon; the name and value stay in the tooltip. */
  iconOnly?: boolean;
  /** In a list of settings the value may take the whole row. */
  fullWidth?: boolean;
}) {
  const t = useT();
  const defaultMode = useStore((s) => s.agents.find((agent) => agent.id === PRIMARY_AGENT)?.defaultMode);
  const choices = useMemo(() => prepare(option, t, defaultMode), [option, t, defaultMode]);
  const name = optionText(t, option.name);
  const [menuOpen, setMenuOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  useCurrentInView(menuOpen, () => groupRef.current?.parentElement);
  const current = choices.find((choice) => choice.value === option.currentValue);
  const danger = !!current?.danger;
  const isMode = option.category === "mode";
  const Icon = current && (isMode || danger) ? modeIcon(current) : categoryIcons[option.category];
  const label = current?.label || name;
  const description = current?.description ?? (option.description && optionText(t, option.description));
  const tooltip = description ? `${name}: ${label} — ${description}` : `${name}: ${label}`;
  const triggerClass = cn(
    composerControlClass,
    iconOnly
      ? "px-1.5"
      : fullWidth
        ? "min-w-0 max-w-full shrink"
        : "min-w-0 max-w-[11rem] shrink @max-[24rem]:px-1.5",
  );
  const trigger = (
    <>
      {option.category !== "model" || danger || iconOnly ? <Icon /> : null}
      {iconOnly ? null : <span className={cn("min-w-0 truncate", !fullWidth && "@max-[24rem]:hidden", !current && "text-muted-foreground")}>{label}</span>}
      <ChevronDownIcon className="-me-0.5 size-3.5 shrink-0" />
    </>
  );
  if (choices.length > SEARCHABLE_AFTER)
    return <SearchablePicker option={option} name={name} choices={choices} onChange={onChange} disabled={disabled} trigger={trigger} triggerClass={triggerClass} tooltip={tooltip} />;
  return (
    <Menu open={menuOpen} onOpenChange={setMenuOpen}>
      <MenuTrigger disabled={disabled} className={triggerClass} aria-label={name} title={tooltip}>
        {trigger}
      </MenuTrigger>
      <MenuPopup side="top" align={isMode ? "end" : "start"} sideOffset={8} className={cn("w-max min-w-[min(16rem,calc(100vw-2rem))] rounded-xl", isMode ? "max-w-[min(26rem,calc(100vw-2rem))]" : "max-w-[min(20rem,calc(100vw-2rem))]")}>
        <MenuGroupLabel>{name}</MenuGroupLabel>
        <MenuRadioGroup ref={groupRef} value={option.currentValue} onValueChange={(value) => onChange(String(value))}>
          {sections(choices).map(([section, list], index) => (
            <div key={section || index}>
              {index > 0 ? <MenuSeparator /> : null}
              {section ? <MenuGroupLabel className="pt-1 pb-0.5 text-2xs uppercase tracking-wide">{section}</MenuGroupLabel> : null}
              {list.map((choice) => {
                const ChoiceIcon = isMode || choice.danger ? modeIcon(choice) : null;
                return (
                  <MenuRadioItem key={choice.value} value={choice.value} className="gap-2.5 rounded-lg py-1.5 pe-9">
                    {ChoiceIcon ? <ChoiceIcon /> : null}
                    <span className="flex min-w-0 flex-col">
                      <ChoiceLabel label={choice.label} />
                      {choice.description ? <span className="text-xs text-muted-foreground">{choice.description}</span> : null}
                    </span>
                  </MenuRadioItem>
                );
              })}
            </div>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

/** Opens a list that is taller than its popup at the current choice instead of at the top. */
function useCurrentInView(open: boolean, scroller: () => HTMLElement | null | undefined) {
  const reveal = useEffectEvent(() => {
    const list = scroller();
    const current = list?.querySelector('[aria-selected="true"], [aria-checked="true"]');
    if (!list || !current) return;
    const box = list.getBoundingClientRect();
    const row = current.getBoundingClientRect();
    list.scrollTop += row.top + row.height / 2 - (box.top + box.height / 2);
  });
  // The popup gets its height limit when it is positioned, just before the next frame.
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => reveal());
    return () => cancelAnimationFrame(frame);
  }, [open]);
}

function SearchablePicker({
  option,
  name,
  choices,
  onChange,
  disabled,
  trigger,
  triggerClass,
  tooltip,
}: {
  option: ConfigOption;
  name: string;
  choices: Choice[];
  onChange: (value: string) => void;
  disabled?: boolean;
  trigger: React.ReactNode;
  triggerClass: string;
  tooltip: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useCurrentInView(open, () => listRef.current);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = choices.filter((choice) => {
    const haystack = `${choice.label} ${choice.name} ${choice.value} ${choice.section}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
  const grouped = sections(filtered);
  const ordered = grouped.flatMap(([, list]) => list);
  const pick = (choice: Choice | undefined) => {
    if (!choice) return;
    onChange(choice.value);
    setOpen(false);
  };
  let index = -1;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery("");
          setActive(Math.max(0, sections(choices).flatMap(([, list]) => list).findIndex((choice) => choice.value === option.currentValue)));
        }
      }}
    >
      <PopoverTrigger disabled={disabled} className={triggerClass} aria-label={name} title={tooltip}>
        {trigger}
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" className="w-80 max-w-[calc(100vw-2rem)]" initialFocus={inputRef}>
        <div className="flex items-center gap-2 border-b px-3">
          <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            placeholder={`${name}…`}
            aria-label={t("sidebar.search")}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
              if (listRef.current) listRef.current.scrollTop = 0;
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const delta = event.key === "ArrowDown" ? 1 : -1;
                const next = (active + delta + ordered.length) % Math.max(1, ordered.length);
                setActive(next);
                listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
              } else if (event.key === "Enter") {
                event.preventDefault();
                pick(ordered[active]);
              }
            }}
            className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-placeholder"
          />
        </div>
        <div ref={listRef} role="listbox" aria-label={name} className="max-h-[min(22rem,var(--available-height))] overflow-y-auto p-1">
          {filtered.length === 0 ? <div className="px-2 py-1.5 text-sm text-muted-foreground">{t("palette.empty")}</div> : null}
          {grouped.map(([section, list]) => (
            <div key={section}>
              {section ? <div className="px-2 pt-1.5 pb-0.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">{section}</div> : null}
              {list.map((choice) => {
                index += 1;
                const current = index;
                const selected = choice.value === option.currentValue;
                return (
                  <button
                    key={choice.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-index={current}
                    onMouseMove={() => setActive(current)}
                    onClick={() => pick(choice)}
                    className={cn("flex min-h-7 w-full items-start gap-2 rounded-sm px-2 py-1 text-left text-sm", current === active && "bg-accent")}
                  >
                    {choice.danger ? <ShieldAlertIcon className="h-lh w-3.5 shrink-0 text-muted-foreground" /> : null}
                    <ChoiceLabel label={choice.label} className="flex-1" />
                    {selected ? <CheckIcon className="h-lh w-3.5 shrink-0" /> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
