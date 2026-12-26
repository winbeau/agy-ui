/** What is inside the sample projects: for each project folder, its files by path. */
export const projectFiles: Record<string, Record<string, string>> = {
  "agy-ui": {
    "README.md": `# AgyUI

A window over the Antigravity CLI already on your machine.

- What you type is what \`agy\` receives
- Your conversations stay where \`agy\` keeps them

## Work on it

\`\`\`bash
pnpm install
pnpm dev
\`\`\`
`,
    "docs/UI.md": `# Interface

The conversation is on the left, the side panel on the right. Both share one sheet.

| Part | File |
| --- | --- |
| Frame of the panel | \`src/components/RightDrawer.tsx\` |
| Tabs | \`src/components/drawer/PanelTabs.tsx\` |
| Swarm | \`src/components/drawer/swarm/\` |

## Rules

1. The panel never moves the conversation.
2. Every read has a loading, an empty and an error state.
3. New copy goes into all eight languages.
`,
    "docs/timings.csv": "version,open_ms,slowest_frame_ms\nall rows laid out,412,38\nskipping rows,96,9\nfirst 24 rows first,41,9\n",
    "crates/verre-store-antigravity/src/swarm.rs": `use std::io::{BufRead, BufReader, Seek, SeekFrom};

/// Reads the board from where the last read stopped.
pub fn read_after(file: &mut std::fs::File, offset: u64) -> std::io::Result<(Vec<Message>, u64)> {
    let len = file.metadata()?.len();
    // A shorter file is a new board: start over.
    let start = if len < offset { 0 } else { offset };
    file.seek(SeekFrom::Start(start))?;

    let mut messages = Vec::new();
    let mut read = start;
    for line in BufReader::new(file).split(b'\\n') {
        let line = line?;
        read += line.len() as u64 + 1;
        messages.extend(serde_json::from_slice::<Message>(&line).ok());
    }
    Ok((messages, read.min(len)))
}
`,
    "src/components/RightDrawer.tsx": `import { useRef, useState } from "react";
import { setDrawerWidth, usePrefs } from "../state/prefs";
import { PanelTabs } from "./drawer/PanelTabs";

export function RightDrawer({ threadId, children }: { threadId: string; children: React.ReactNode }) {
  const saved = usePrefs((s) => s.drawerWidth);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const opener = useRef(document.activeElement);

  const onPointerUp = () => {
    if (dragWidth !== null) setDrawerWidth(dragWidth);
    setDragWidth(null);
  };

  return (
    <aside style={{ width: dragWidth ?? saved }} onPointerUp={onPointerUp}>
      <PanelTabs threadId={threadId} onCloseLast={() => (opener.current as HTMLElement | null)?.focus()} />
      {children}
    </aside>
  );
}
`,
    "src/components/drawer/PanelTabs.tsx": `import { usePanelTabs } from "../../state/store";

export function PanelTabs({ threadId, onCloseLast }: { threadId: string; onCloseLast: () => void }) {
  const { tabs, active, select, close } = usePanelTabs(threadId);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step) select(tabs[(active + step + tabs.length) % tabs.length]!);
    if (event.key === "Delete") {
      close(tabs[active]!);
      if (tabs.length === 1) onCloseLast();
    }
  };

  return (
    <div role="tablist" onKeyDown={onKeyDown}>
      {tabs.map((tab, index) => (
        <button key={tab.key} role="tab" aria-selected={index === active} tabIndex={index === active ? 0 : -1} onClick={() => select(tab)}>
          {tab.title}
        </button>
      ))}
    </div>
  );
}
`,
    "src/components/drawer/swarm/Board.tsx": `import { memo } from "react";
import type { SwarmMessage } from "../../../api/types";
import { Markdown } from "../../chat/Markdown";

/** One message. It renders again only when its own text changes. */
export const MessageRow = memo(function MessageRow({ message, fresh }: { message: SwarmMessage; fresh: boolean }) {
  return (
    <article data-fresh={fresh || undefined} className="[content-visibility:auto]">
      <header>
        {message.agent} <time>{message.time}</time>
      </header>
      <Markdown text={message.text} />
    </article>
  );
});
`,
    "src/i18n/en.ts": `export const en = {
  "panel.toggle": "Show or hide the side panel",
  "panel.newTab": "New tab",
  "swarm.newMessages": "{count} new messages",
  "swarm.empty": "No swarm in this conversation",
};
`,
    "package.json": `{
  "name": "agy-ui",
  "private": true,
  "scripts": {
    "dev": "vite",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  }
}
`,
  },
  "atlas-api": {
    "README.md": `# Atlas API

Places, routes and opening hours for the map.

| Endpoint | Returns |
| --- | --- |
| \`GET /places/:id\` | One place |
| \`GET /search?q=\` | Places by name, 20 at a time |
| \`POST /upload\` | A job that imports a list of places |
`,
    "openapi.json": `{
  "openapi": "3.1.0",
  "info": { "title": "Atlas API", "version": "2.4.0" },
  "paths": {
    "/search": {
      "get": {
        "parameters": [
          { "name": "q", "in": "query", "required": true },
          { "name": "cursor", "in": "query" }
        ]
      }
    }
  }
}
`,
    "migrations/0042_search_cursor.sql": `create index concurrently places_created_id
  on places (created_at desc, id desc);
`,
    "src/search.ts": `import { db } from "./db";

const PAGE = 20;

interface Cursor {
  createdAt: string;
  id: string;
}

export const encode = (cursor: Cursor) => Buffer.from(JSON.stringify(cursor)).toString("base64url");
export const decode = (text: string): Cursor => JSON.parse(Buffer.from(text, "base64url").toString());

export async function search(query: string, after?: string) {
  const cursor = after ? decode(after) : null;
  const rows = await db.places.search(query, { before: cursor, limit: PAGE + 1 });
  const last = rows[PAGE - 1];
  return { places: rows.slice(0, PAGE), next: rows.length > PAGE && last ? encode(last) : null };
}
`,
    "src/upload/queue.ts": `export class UploadQueue {
  private running = 0;
  private waiting: (() => Promise<void>)[] = [];

  constructor(private readonly limit = 4) {}

  add(job: () => Promise<void>) {
    this.waiting.push(job);
    this.next();
  }

  private next() {
    while (this.running < this.limit && this.waiting.length > 0) {
      this.running += 1;
      void this.waiting.shift()!().finally(() => {
        this.running -= 1;
        this.next();
      });
    }
  }
}
`,
    "test/search.test.ts": `import { expect, it } from "vitest";
import { decode, encode } from "../src/search";

it("reads back the cursor it wrote", () => {
  const cursor = { createdAt: "2026-05-02T08:00:00Z", id: "plc_81" };
  expect(decode(encode(cursor))).toEqual(cursor);
});
`,
  },
  "field-notes": {
    "README.md": `# Field notes

Walks along the estuary, written down the same evening. The site is plain HTML, built from \`notes/\`.
`,
    "notes/2026/04-heron.md": `# Grey heron, low tide

*12 April, 06:40, light wind from the west*

One adult at the old jetty, standing in ankle-deep water for **eleven minutes** before the first strike.

| Time | What it did |
| --- | --- |
| 06:40 | Stood still |
| 06:51 | Caught a small flounder |
| 06:58 | Flew to the north bank |

> It took no notice of the dog.
`,
    "notes/2026/05-river-crossing.md": `# The river crossing

*3 May, 17:10, two hours before low tide*

The stones are dry about ninety minutes either side of low tide. See \`data/tides.csv\` for the week.

- [x] Measure the gap between the fourth and fifth stone
- [ ] Come back at spring tide
`,
    "data/tides.csv": `day,low,high,height_m
Monday,05:12,11:24,3.8
Tuesday,05:58,12:09,4.1
Wednesday,06:41,12:52,4.4
Thursday,07:22,13:34,4.6
Friday,08:03,14:16,4.6
Saturday,08:45,14:59,4.4
Sunday,09:30,15:46,4.0
`,
    "data/tides.ipynb": JSON.stringify({
      nbformat: 4,
      nbformat_minor: 5,
      metadata: { language_info: { name: "python" } },
      cells: [
        { cell_type: "markdown", metadata: {}, source: "# Tides of the week\n\nWhen can the river be crossed?" },
        {
          cell_type: "code",
          execution_count: 1,
          metadata: {},
          source: 'import csv\n\nrows = list(csv.DictReader(open("tides.csv")))\nmax(rows, key=lambda row: float(row["height_m"]))["day"]',
          outputs: [{ output_type: "execute_result", execution_count: 1, metadata: {}, data: { "text/plain": "'Thursday'" } }],
        },
      ],
    }),
    "site/index.html": `<!doctype html>
<html lang="en">
  <meta charset="utf-8" />
  <title>Field notes</title>
  <style>
    body { font: 17px/1.6 Georgia, serif; max-width: 34rem; margin: 3rem auto; padding: 0 1.5rem; color: #26322b; background: #f7f6f1; }
    h1 { font-weight: 400; }
    a { color: #2f6b4f; }
    time { color: #7b857e; }
  </style>
  <h1>Notes from the field, kept simple.</h1>
  <p><time>12 April</time><br /><a href="#">Grey heron, low tide</a></p>
  <p><time>3 May</time><br /><a href="#">The river crossing</a></p>
</html>
`,
    "site/print.css": `@media print {
  nav, .search { display: none; }
  article { font-size: 11pt; }
  article + article { break-before: page; }
  a[href^="http"]::after { content: " (" attr(href) ")"; }
}
`,
  },
};

export interface ProjectChange {
  path: string;
  status: "modified" | "untracked";
  /** The text before the change, for a file that Git knows. */
  before: string | null;
}

const changed = (project: string, path: string, edits: [now: string | RegExp, before: string][]): ProjectChange => ({
  path,
  status: "modified",
  before: edits.reduce((text, [now, before]) => text.replace(now, before), projectFiles[project]![path]!),
});

/** What Git reports for each project. A project that is not listed has no repository. */
export const projectChanges: Record<string, ProjectChange[]> = {
  "agy-ui": [
    changed("agy-ui", "src/components/RightDrawer.tsx", [
      ['import { useRef, useState } from "react";', 'import { useState } from "react";'],
      ["  const opener = useRef(document.activeElement);\n", ""],
      [" onCloseLast={() => (opener.current as HTMLElement | null)?.focus()}", ""],
    ]),
    changed("agy-ui", "src/components/drawer/PanelTabs.tsx", [
      ["{ threadId, onCloseLast }: { threadId: string; onCloseLast: () => void }", "{ threadId }: { threadId: string }"],
      ['    if (event.key === "Delete") {\n      close(tabs[active]!);\n      if (tabs.length === 1) onCloseLast();\n    }\n', '    if (event.key === "Delete") close(tabs[active]!);\n'],
    ]),
    changed("agy-ui", "src/i18n/en.ts", [['  "swarm.newMessages": "{count} new messages",\n', ""]]),
    { path: "src/components/drawer/swarm/Board.tsx", status: "untracked", before: null },
  ],
  "atlas-api": [
    changed("atlas-api", "src/search.ts", [
      ["interface Cursor {\n  createdAt: string;\n  id: string;\n}\n\n", ""],
      [/export const encode[^]*?\n\n/, ""],
      [/after\?: string\)[^]*$/, "page = 0) {\n  const rows = await db.places.search(query, { offset: page * PAGE, limit: PAGE });\n  return { places: rows, page: page + 1 };\n}\n"],
    ]),
    { path: "test/search.test.ts", status: "untracked", before: null },
  ],
  "field-notes": [],
};
