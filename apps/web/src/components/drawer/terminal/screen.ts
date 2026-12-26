import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { type IBufferRange, type ILinkProvider, type ITheme, Terminal } from "@xterm/xterm";
import { copyText } from "~/lib/utils";
import { isCopy, isSelectAll, leavesTerminal, type SelectionCommand, selectionCommand } from "./keys";
import { findLinks, type SelectionBox } from "./text";

const FONT_SIZE = 13;
const SCROLLBACK = 10_000;

export interface Screen {
  write: (bytes: Uint8Array) => void;
  /** Clears the screen and its modes for a new shell. */
  reset: () => void;
  /** Takes the size of the element it lies in. */
  fit: () => void;
  focus: () => void;
  size: () => { cols: number; rows: number };
  selected: () => string;
  clearSelection: () => void;
  dispose: () => void;
}

function fontFamily() {
  return getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || "monospace";
}

/** The terminal measures one character when it opens, so its font has to be there by then. */
export function loadFont() {
  return document.fonts.load(`${FONT_SIZE}px ${fontFamily()}`).then(
    () => undefined,
    () => undefined,
  );
}

/** xterm wants opaque colours it can parse; the tokens may be any CSS colour, see-through or mixed. */
function readColors<T extends string>(colors: Record<T, string>): Record<T, string> {
  const probe = document.body.appendChild(document.createElement("span"));
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const paint = (color: string) => {
    probe.style.color = color;
    context.fillStyle = getComputedStyle(probe).color;
    context.fillRect(0, 0, 1, 1);
  };
  const read = Object.entries<string>(colors).map(([name, color]) => {
    paint("var(--background)");
    paint(color);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return [name, `#${[red!, green!, blue!].map((value) => value.toString(16).padStart(2, "0")).join("")}`];
  });
  probe.remove();
  return Object.fromEntries(read) as Record<T, string>;
}

function theme(): ITheme {
  const purple = "color-mix(in oklab, var(--error), var(--info))";
  const teal = "color-mix(in oklab, var(--success), var(--info))";
  const strong = (color: string) => `color-mix(in oklab, ${color} 80%, var(--foreground))`;
  return readColors({
    background: "var(--background)",
    foreground: "var(--foreground)",
    cursor: "var(--foreground)",
    cursorAccent: "var(--background)",
    selectionBackground: "color-mix(in srgb, var(--primary) 26%, transparent)",
    selectionInactiveBackground: "var(--secondary)",
    scrollbarSliderBackground: "var(--app-scrollbar-thumb)",
    scrollbarSliderHoverBackground: "var(--app-scrollbar-thumb-hover)",
    scrollbarSliderActiveBackground: "var(--app-scrollbar-thumb-hover)",
    black: "#18181b",
    red: "var(--error)",
    green: "var(--success)",
    yellow: "var(--warning)",
    blue: "var(--info)",
    magenta: purple,
    cyan: teal,
    white: "#e4e4e7",
    brightBlack: "var(--muted-foreground)",
    brightRed: "var(--error-foreground)",
    brightGreen: "var(--success-foreground)",
    brightYellow: "var(--warning-foreground)",
    brightBlue: "var(--info-foreground)",
    brightMagenta: strong(purple),
    brightCyan: strong(teal),
    brightWhite: "#ffffff",
  });
}

function openLink(url: string) {
  if (/^https?:/i.test(url)) window.open(url, "_blank", "noopener,noreferrer");
}

/** Finds addresses in the output, also where one wraps onto the next row. */
function webLinks(terminal: Terminal): ILinkProvider {
  return {
    provideLinks(row, callback) {
      const buffer = terminal.buffer.active;
      let first = row - 1;
      while (first > 0 && buffer.getLine(first)?.isWrapped) first -= 1;
      let text = "";
      // A wide character takes two cells, so the place of each code unit is kept.
      const cells: { x: number; y: number }[] = [];
      for (let y = first; y === first || buffer.getLine(y)?.isWrapped; y += 1) {
        const line = buffer.getLine(y);
        if (!line) break;
        for (let x = 0; x < line.length; x += 1) {
          const cell = line.getCell(x);
          if (!cell || cell.getWidth() === 0) continue;
          const chars = cell.getChars() || " ";
          text += chars;
          for (let unit = 0; unit < chars.length; unit += 1) cells.push({ x: x + 1, y: y + 1 });
        }
      }
      const links = findLinks(text).map(({ url, start, end }) => {
        const range: IBufferRange = { start: cells[start]!, end: cells[end - 1]! };
        return { range, text: url, activate: () => openLink(url) };
      });
      callback(links.filter(({ range }) => range.start.y <= row && row <= range.end.y));
    },
  };
}

export interface ScreenEvents {
  onInput: (data: string) => void;
  onResize: () => void;
  /** The selection as it was just made, or null once it is gone or has moved. */
  onSelection: (box: SelectionBox | null) => void;
  /** Whether the command was carried out; otherwise the key goes where it goes without a selection. */
  onCommand: (command: SelectionCommand) => boolean;
}

/** Where the selection lies in `host`. */
function selectionBox(terminal: Terminal, host: HTMLElement): SelectionBox | null {
  const range = terminal.hasSelection() ? terminal.getSelectionPosition() : undefined;
  const area = host.querySelector(".xterm-screen");
  if (!range || !area) return null;
  const width = area.clientWidth / terminal.cols;
  const height = area.clientHeight / terminal.rows;
  const first = terminal.buffer.active.viewportY;
  return { x: range.end.x * width, top: (range.start.y - first) * height, bottom: (range.end.y - first + 1) * height };
}

export function createScreen(host: HTMLElement, events: ScreenEvents): Screen {
  const terminal = new Terminal({
    fontFamily: fontFamily(),
    fontSize: FONT_SIZE,
    theme: theme(),
    scrollback: SCROLLBACK,
    minimumContrastRatio: 4.5,
    macOptionClickForcesSelection: true,
    linkHandler: { activate: (_, url) => openLink(url) },
  });
  const fitting = new FitAddon();
  terminal.loadAddon(fitting);
  terminal.registerLinkProvider(webLinks(terminal));
  terminal.onData(events.onInput);
  terminal.onResize(events.onResize);
  terminal.onSelectionChange(() => events.onSelection(selectionBox(terminal, host)));
  terminal.onScroll(() => events.onSelection(null));
  terminal.attachCustomKeyEventHandler((event) => {
    if (event.type !== "keydown") return true;
    const command = terminal.hasSelection() ? selectionCommand(event) : null;
    if (command && events.onCommand(command)) {
      event.preventDefault();
      event.stopPropagation();
      return false;
    }
    if (isCopy(event) && terminal.hasSelection()) {
      event.preventDefault();
      event.stopPropagation();
      void copyText(terminal.getSelection()).then(() => terminal.focus());
      terminal.clearSelection();
      return false;
    }
    if (leavesTerminal(event) && !isSelectAll(event)) return false;
    event.stopPropagation();
    return true;
  });
  // A hidden panel has no size, and a shell must not be squeezed into it.
  const fit = () => {
    if (host.clientWidth > 0 && host.clientHeight > 0) fitting.fit();
  };
  terminal.open(host);
  fit();

  // Themes, palettes and fonts all arrive as classes and variables on the root element.
  let look = JSON.stringify([terminal.options.theme, terminal.options.fontFamily]);
  const observer = new MutationObserver(() => {
    const next = { theme: theme(), fontFamily: fontFamily() };
    const nextLook = JSON.stringify([next.theme, next.fontFamily]);
    if (nextLook === look) return;
    look = nextLook;
    terminal.options.theme = next.theme;
    if (terminal.options.fontFamily === next.fontFamily) return;
    void loadFont().then(() => {
      terminal.options.fontFamily = next.fontFamily;
      fit();
    });
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });

  return {
    write: (bytes) => terminal.write(bytes),
    reset: () => terminal.reset(),
    fit,
    focus: () => terminal.focus(),
    size: () => ({ cols: terminal.cols, rows: terminal.rows }),
    selected: () => terminal.getSelection(),
    clearSelection: () => terminal.clearSelection(),
    dispose: () => {
      observer.disconnect();
      terminal.dispose();
    },
  };
}
