import { cn } from "~/lib/utils";

type Mark = [glyph: string, colour: string];

const PYTHON: Mark = ["py", "text-success"];
const TYPESCRIPT: Mark = ["ts", "text-info"];
const JAVASCRIPT: Mark = ["js", "text-warning"];
const DATA: Mark = ["{}", "text-warning"];
const PROSE: Mark = ["md", "text-info"];
const SHELL: Mark = ["$_", "text-success"];
const STYLE: Mark = ["#", "text-info"];
const MARKUP: Mark = ["<>", "text-error"];
const CONFIG: Mark = ["::", "text-muted-foreground"];
const IMAGE: Mark = ["◪", "text-success"];
const TEXT: Mark = ["≡", "text-muted-foreground"];

const MARKS: Record<string, Mark> = {
  py: PYTHON, pyi: PYTHON, ipynb: PYTHON,
  ts: TYPESCRIPT, tsx: TYPESCRIPT, mts: TYPESCRIPT, cts: TYPESCRIPT,
  js: JAVASCRIPT, jsx: JAVASCRIPT, mjs: JAVASCRIPT, cjs: JAVASCRIPT,
  json: DATA, jsonl: DATA, jsonc: DATA,
  md: PROSE, mdx: PROSE,
  sh: SHELL, bash: SHELL, zsh: SHELL, fish: SHELL, ps1: SHELL,
  css: STYLE, scss: STYLE, less: STYLE,
  html: MARKUP, xml: MARKUP, svg: MARKUP, vue: MARKUP, svelte: MARKUP,
  yml: CONFIG, yaml: CONFIG, toml: CONFIG, ini: CONFIG, env: CONFIG, lock: CONFIG,
  png: IMAGE, jpg: IMAGE, jpeg: IMAGE, gif: IMAGE, webp: IMAGE, ico: IMAGE,
  rs: ["rs", "text-error"],
  go: ["go", "text-info"],
  c: ["c", "text-info"], h: ["h", "text-info"], cc: ["c+", "text-info"], cpp: ["c+", "text-info"], hpp: ["h+", "text-info"], cs: ["c#", "text-success"],
  java: ["jv", "text-error"], kt: ["kt", "text-warning"], swift: ["sw", "text-error"], rb: ["rb", "text-error"], php: ["ph", "text-info"],
  sql: ["db", "text-warning"],
};

/** Two letters or a sign in the colour of the file's language. The name beside it says the rest. */
export function FileMark({ path, className }: { path: string; className?: string }) {
  const [glyph, colour] = MARKS[/\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase() ?? ""] ?? TEXT;
  return (
    <span aria-hidden className={cn("inline-flex w-4 shrink-0 select-none justify-center font-mono text-[10px] leading-none font-bold tracking-tighter", colour, className)}>
      {glyph}
    </span>
  );
}
