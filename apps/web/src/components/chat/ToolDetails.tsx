import { useMemo } from "react";
import type { JsonValue, ToolContent } from "~/api/types";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { relativeToCwd } from "~/lib/format";
import { useStore } from "~/state/store";
import { DiffView } from "../drawer/review/DiffView";
import { diffRows, knowsLines } from "../drawer/review/diffRows";
import { OpenFileButton } from "../OpenFileButton";
import { diffStats } from "./diffLines";
import { useHighlighter } from "./highlight";
import { Markdown } from "./Markdown";
import { useThreadCwd } from "./threadContext";
import { promptFolder } from "./workSteps";

const card = "min-w-0 overflow-hidden rounded-lg border bg-card text-sm text-card-foreground";
const mono = "font-mono text-[length:var(--chat-code-size,0.9em)] leading-relaxed";

/** A command as it stood in a terminal: the prompt with its folder, then what it printed. */
export function TerminalBlock({ command, cwd, output, exitCode, running }: { command: string | null; cwd: string | null; output: string; exitCode: number | null; running?: boolean }) {
  const t = useT();
  const home = useStore((s) => s.app?.homeDir);
  const threadCwd = useThreadCwd();
  const failure = exitCode ? <span className="shrink-0 text-xs text-error-foreground">{t("item.exitCode", { code: exitCode })}</span> : null;
  const showOutput = output !== "" || running;
  return (
    <div className={card}>
      {command || failure ? (
        <div className={cn(mono, "flex items-start gap-2 px-3 py-1.5", showOutput && "border-b")}>
          <span className="max-h-40 min-w-0 flex-1 overflow-y-auto whitespace-pre-wrap wrap-anywhere">
            <span className="select-none text-muted-foreground">{promptFolder(cwd ?? threadCwd, home)} $ </span>
            {command}
          </span>
          {failure}
        </div>
      ) : null}
      {showOutput ? (
        <pre data-quote-source className={cn(mono, "max-h-72 overflow-auto whitespace-pre-wrap px-3 py-2 wrap-anywhere")}>
          {output}
          {running ? <span className="inline-block h-3 w-1.5 translate-y-0.5 animate-pulse bg-muted-foreground/60" /> : null}
        </pre>
      ) : null}
    </div>
  );
}

export function DiffBlock({ block }: { block: Extract<ToolContent, { type: "diff" }> }) {
  const t = useT();
  const cwd = useThreadCwd();
  const { additions, deletions } = useMemo(() => diffStats([block]), [block]);
  return (
    <div className={card}>
      <div className="group/diff-header flex h-8 items-center gap-2 border-b px-3 text-xs">
        <span className="min-w-0 flex-1 truncate font-mono text-foreground" title={block.path}>
          {relativeToCwd(block.path, cwd)}
        </span>
        <OpenFileButton cwd={cwd} path={block.path} className="opacity-0 group-hover/diff-header:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" />
        {block.oldText === null && !block.unified ? <span className="text-muted-foreground">{t("item.newFile")}</span> : null}
        <span className="shrink-0 font-mono tabular-nums">
          <span className="text-diff-addition-foreground">+{additions}</span>{" "}
          <span className="text-diff-deletion-foreground">−{deletions}</span>
        </span>
      </div>
      <DiffView rows={diffRows(block, { split: false, hideWhitespace: false })} path={block.path} numbers={knowsLines(block)} className="max-h-96 overflow-auto" />
    </div>
  );
}

export function JsonBlock({ label, value }: { label: string; value: JsonValue }) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const highlight = useHighlighter();
  const html = useMemo(() => (typeof value === "string" || !highlight ? null : highlight(text, "json")), [highlight, text, value]);
  return (
    <div className={card}>
      <div className="border-b px-3 py-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      {html ? (
        <pre className={cn(mono, "max-h-64 overflow-auto px-3 py-2")} dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className={cn(mono, "max-h-64 overflow-auto whitespace-pre-wrap break-words px-3 py-2 text-secondary-foreground")}>{text}</pre>
      )}
    </div>
  );
}

/** What the agent itself shows for a step, set off by a bar. */
export function MarkdownBlock({ text }: { text: string }) {
  return (
    <div data-quote-source className="max-h-96 min-w-0 overflow-auto border-s-4 border-muted ps-4 text-sm text-foreground">
      <Markdown text={text} />
    </div>
  );
}

export function TextBlock({ text }: { text: string }) {
  return <pre className={cn(mono, "max-h-64 overflow-auto whitespace-pre-wrap break-words text-secondary-foreground")}>{text}</pre>;
}
