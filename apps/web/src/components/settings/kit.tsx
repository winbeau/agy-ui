import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { HostTag } from "../HostSwitcher";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/overlay";
import { Input, Spinner, Switch, Textarea } from "../ui/primitives";
import { Segmented } from "../ui/segmented";
import { SETTINGS, type SettingId } from "./catalog";

/** A titled card of rows. With `setting` the whole card is one setting, which also gives the title. */
export function Group({
  title,
  note,
  action,
  setting,
  className,
  children,
}: {
  title?: string;
  note?: ReactNode;
  action?: ReactNode;
  setting?: SettingId;
  className?: string;
  children: ReactNode;
}) {
  const t = useT();
  const heading = title ?? (setting && t(SETTINGS[setting].label));
  return (
    <section data-setting={setting} tabIndex={setting && -1} className="mt-6 rounded-2xl outline-none">
      {heading || action ? (
        <div className="mb-2 flex items-center justify-between gap-3">
          {heading ? <h4 className="text-sm font-medium">{heading}</h4> : null}
          {action ? <div className="-my-1 ms-auto flex shrink-0 items-center gap-1.5">{action}</div> : null}
        </div>
      ) : null}
      {note ? <p className="-mt-1 mb-2 text-pretty text-xs text-muted-foreground">{note}</p> : null}
      <Card className={className}>{children}</Card>
    </section>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card", className)}>{children}</div>;
}

interface RowText {
  /** Supplies the label and hint and lets the search find the row. */
  setting?: SettingId;
  label?: ReactNode;
  hint?: ReactNode;
  /** The setting belongs to the machine shown, not to this one. */
  host?: boolean;
}

/** What a setting is called on the left, its control on the right, or below where both do not fit. */
export function Row({ setting, id, labelId, label, hint, host, children }: RowText & { id?: string; labelId?: string; children?: ReactNode }) {
  const t = useT();
  const info = setting && SETTINGS[setting];
  const title = label ?? (info && t(info.label));
  const below = hint ?? (info?.hint && t(info.hint));
  return (
    <div data-setting={id ?? setting} tabIndex={id || setting ? -1 : undefined} className="flex min-h-12 flex-wrap items-center gap-x-6 gap-y-2 px-3 py-2 outline-none">
      <div className="min-w-0 flex-[1_1_10rem]">
        <div id={labelId} className="text-sm">{host ? <span className="flex min-w-0 flex-wrap items-center gap-2">{title}<HostTag /></span> : title}</div>
        {below ? <div className="mt-0.5 text-pretty text-xs text-muted-foreground">{below}</div> : null}
      </div>
      {children ? <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function SwitchRow({ checked, disabled, onChange, ...text }: Omit<RowText, "setting" | "label"> & { setting: SettingId; label?: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  const t = useT();
  return (
    <Row {...text}>
      <Switch checked={checked} disabled={disabled} aria-label={text.label ?? t(SETTINGS[text.setting].label)} onCheckedChange={onChange} />
    </Row>
  );
}

export function ChoiceRow<T extends string>({ value, options, disabled, onChange, ...text }: Omit<RowText, "setting" | "label"> & { setting: SettingId; value: T; options: Parameters<typeof Segmented<T>>[0]["options"]; disabled?: boolean; onChange: (value: T) => void }) {
  const t = useT();
  return (
    <Row {...text}>
      <Segmented<T> label={t(SETTINGS[text.setting].label)} value={value} options={options} disabled={disabled} onChange={onChange} />
    </Row>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** Shown after the label, in the list and on the button. */
  detail?: string;
  lang?: string;
}

/** One of a few values, picked from a menu. A value the list does not know is shown as it is. */
export function Select<T extends string>({
  label,
  value,
  options,
  disabled,
  keepOpen,
  className,
  onChange,
}: {
  label: string;
  value: T;
  options: SelectOption<T>[];
  disabled?: boolean;
  /** Stays open after a choice, for choices that are tried out. */
  keepOpen?: boolean;
  className?: string;
  onChange: (value: T) => void;
}) {
  const current = options.find((option) => option.value === value) ?? { value, label: value };
  return (
    <Menu>
      <MenuTrigger disabled={disabled} aria-label={`${label}: ${current.label}`} render={<Button variant="outline" className={cn("max-w-full min-w-36 shrink justify-between", className)} />}>
        <span lang={current.lang} className="truncate">
          {current.label}
          {current.detail ? <span className="font-mono text-xs text-muted-foreground"> · {current.detail}</span> : null}
        </span>
        <ChevronDownIcon className="size-3.5" />
      </MenuTrigger>
      <MenuPopup align="end" className="min-w-(--anchor-width)">
        <MenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <MenuRadioItem key={option.value} value={option.value} lang={option.lang} closeOnClick={!keepOpen}>
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.detail ? <span className="shrink-0 font-mono text-xs text-muted-foreground">{option.detail}</span> : null}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

export function SelectRow<T extends string>({ setting, hint, host, ...select }: Omit<RowText, "setting" | "label"> & { setting: SettingId } & Omit<Parameters<typeof Select<T>>[0], "label">) {
  const t = useT();
  return (
    <Row setting={setting} hint={hint} host={host}>
      <Select<T> label={t(SETTINGS[setting].label)} {...select} />
    </Row>
  );
}

/** A setting too wide to sit beside its label. */
export function Field({ setting, label, hint, children }: { setting?: SettingId; label?: string; hint?: string; children: ReactNode }) {
  const t = useT();
  const info = setting && SETTINGS[setting];
  const name = label ?? (info && t(info.label));
  const below = hint ?? (info?.hint && t(info.hint));
  return (
    <div data-setting={setting} tabIndex={setting && -1} className="flex flex-col gap-1.5 px-3 py-2.5 outline-none">
      {name ? <span className="text-sm">{name}</span> : null}
      {children}
      {below ? <span className="text-pretty text-xs text-muted-foreground">{below}</span> : null}
    </div>
  );
}

/** Rows most people never need, under a line that opens them. */
export function Disclosure({ id, label, disabled, children }: { id?: string; label: string; disabled?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        data-setting={id}
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-60"
      >
        <ChevronDownIcon className={cn("size-3.5 shrink-0 transition-transform", !open && "-rotate-90")} />
        {label}
      </button>
      {open ? children : null}
    </div>
  );
}

/** A line for the whole page: what cannot be changed here, or what went wrong. */
export function Notice({ tone = "plain", children }: { tone?: "plain" | "info" | "error"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : undefined}
      className={cn(
        "mt-4 rounded-xl px-3 py-2 text-pretty text-xs [overflow-wrap:anywhere]",
        tone === "plain" && "bg-muted text-muted-foreground",
        tone === "info" && "bg-info/8 text-info-foreground",
        tone === "error" && "bg-error-surface text-error-foreground",
      )}
    >
      {children}
    </p>
  );
}

/** Stands in for a page that is still being read, or could not be. */
export function Pending({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  const t = useT();
  if (!error) return <Spinner className="mx-auto my-10 block text-muted-foreground" />;
  return (
    <div className="mt-6 flex items-center justify-between gap-3">
      <p role="alert" className="text-sm text-destructive-foreground">{error}</p>
      <Button size="sm" variant="outline" onClick={onRetry}>{t("common.retry")}</Button>
    </div>
  );
}

export function Progress({ percent, label, detail }: { percent: number; label: string; detail: string }) {
  return (
    <div className="flex flex-col gap-1.5 px-3 py-3">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground">
        <span>{label}</span>
        <span>{detail}</span>
      </div>
    </div>
  );
}

/** A text setting that saves when it loses focus and reverts to the last saved value if rejected. */
export function CommitText({
  label,
  value,
  disabled,
  placeholder,
  multiline,
  prose,
  rows,
  onCommit,
}: {
  label: string;
  value: string;
  disabled: boolean;
  placeholder: string;
  multiline?: boolean;
  prose?: boolean;
  rows?: number;
  onCommit: (value: string) => Promise<boolean> | boolean | void;
}) {
  const [draft, setDraft] = useState(value);
  const focusedRef = useRef(false);
  const draftRef = useRef(value);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  useEffect(() => {
    if (!focusedRef.current) {
      draftRef.current = value;
      setDraft(value);
    }
  }, [value]);

  const commit = () => {
    focusedRef.current = false;
    const submitted = draftRef.current;
    if (submitted === latestValueRef.current) return;
    void Promise.resolve(onCommit(submitted)).then((saved) => {
      if (saved === false && !focusedRef.current && draftRef.current === submitted) {
        draftRef.current = latestValueRef.current;
        setDraft(latestValueRef.current);
      }
    });
  };
  const shared = {
    value: draft,
    disabled,
    placeholder,
    "aria-label": label,
    onFocus: () => {
      focusedRef.current = true;
    },
    onBlur: commit,
    className: prose ? undefined : "font-mono text-xs sm:text-xs",
  };
  const updateDraft = (next: string) => {
    draftRef.current = next;
    setDraft(next);
  };
  return multiline ? (
    <Textarea {...shared} rows={rows} onChange={(event) => updateDraft(event.target.value)} />
  ) : (
    <Input {...shared} onChange={(event) => updateDraft(event.target.value)} onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && event.currentTarget.blur()} />
  );
}

export function displayPath(path: string | null) {
  return path?.startsWith("\\\\?\\") ? path.slice(4) : (path ?? "");
}
