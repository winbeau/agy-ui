import type { SwarmActivity, SwarmArtifact, SwarmArtifactResult, SwarmMember, SwarmMessage, SwarmSnapshot, SwarmSummary } from "~/api/types";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

interface ArtifactBody {
  mime: string;
  text: string | null;
  base64: string | null;
}

export interface MockSwarm {
  /** The whole board; `readBoard` answers a request with the part it asks for. */
  board: SwarmSnapshot;
  bodies: Record<string, ArtifactBody>;
  /** What the members go on to post while somebody watches. */
  upcoming: [agent: string, text: string][];
  posted: number;
}

function localStamp(ts: number) {
  const date = new Date(ts);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

function mentionsOf(text: string) {
  return [...new Set([...text.matchAll(/(?<![A-Za-z0-9_])@([A-Za-z0-9_-]+)/g)].map((match) => match[1]!))];
}

function message(seq: number, agent: string, ts: number, text: string, kind: string | null = null): SwarmMessage {
  return { seq, agent, text, time: localStamp(ts), kind, requestId: `req-${seq}`, mentions: mentionsOf(text) };
}

function member(name: string, conversationId: string, model: string, patch: Partial<SwarmMember> = {}): SwarmMember {
  const killed = patch.killed ?? false;
  const phase = killed ? "KILLED" : "RUNNING";
  return {
    name,
    conversationId,
    role: "worker",
    phase,
    desiredState: phase,
    model,
    desiredModel: model,
    appliedModel: model,
    workspaceMode: "inherit",
    wakeMode: "working",
    waitSince: null,
    lastReadSeq: null,
    killed,
    activity: null,
    brief: null,
    lastPost: null,
    ...patch,
  };
}

function activity(now: number, patch: Partial<SwarmActivity>): SwarmActivity {
  return { running: false, text: null, issue: null, issueText: null, compacting: false, steps: 24, updatedAt: now - MIN, ...patch };
}

/** What the core reads off the board for each member: its brief and its newest post. */
function withPosts(members: SwarmMember[], messages: SwarmMessage[]) {
  for (const entry of members) {
    const last = messages.findLast((post) => post.agent === entry.name);
    entry.lastPost = last ? { ...last, text: last.text.slice(0, 400) } : null;
    entry.brief = messages.find((post) => post.kind === "brief" && post.mentions.includes(entry.name))?.text.split("\n", 1)[0] ?? null;
  }
  return members;
}

function artifact(relPath: string, body: ArtifactBody, updatedAt: number): SwarmArtifact {
  const name = relPath.split("/").at(-1)!;
  const kind = /\.md$/.test(name) ? "markdown" : /\.json$/.test(name) ? "json" : "image";
  return { name, relPath, path: `/Users/alex/.gemini/antigravity-cli/brain/${relPath}`, kind, sizeBytes: sizeOf(body), updatedAt };
}

function sizeOf({ text, base64 }: ArtifactBody) {
  return text === null ? Math.floor(((base64?.length ?? 0) * 3) / 4) : new TextEncoder().encode(text).length;
}

const LIVE = "7c1f0a52-4be8-4d0e-9a63-2f5d18c7b9e4";
const FINISHED = "31d9e6b0-85aa-4c27-b7f4-90ce4a1d6f38";

const LIVE_GOAL = {
  title: "A side panel that follows the swarm",
  line: "Open in under 100 ms, never move the conversation, and show who needs help at a glance.",
};

const LIVE_THREADS = [
  { id: "frame", title: "Panel frame (tabs, resize, maximize)", goal: "One strip of tabs for each conversation, usable with the keyboard alone.", tasks: ["panel-shell", "proto-graph"] },
  { id: "board", title: "Swarm board", goal: "Hundreds of messages without a dropped frame.", tasks: ["board-view", "core-reader"] },
  { id: "words", title: "Words in eight languages", goal: "Every new line of copy, reviewed by somebody who speaks the language.", tasks: ["copy-i18n"] },
  { id: "handbook", title: "Handbook", goal: "A page that explains the panel to new contributors.", tasks: ["docs-writer"] },
  { id: "groundwork", title: "Groundwork", goal: "Colours for both themes, and a decision on where the tabs go.", tasks: ["theme-pass", "sketch-tabs"] },
];

const LIVE_TASKS: Record<string, string> = {
  "panel-shell": "Tab strip and panel frame (RightDrawer, PanelTabs) with resize and maximize",
  "board-view": "Overview, Board, Members and Graph over one snapshot",
  "core-reader": "Incremental reader for swarm boards",
  "copy-i18n": "Translate the new keys into eight languages",
  "sketch-tabs": "Try vertical tabs and compare them with the strip",
  "theme-pass": "Colours of the panel in both themes",
  "docs-writer": "Handbook page about the panel",
  "proto-graph": "Prototype of the graph with a canvas",
};

const LIVE_POSTS: [agent: string, minutesAgo: number, text: string, kind?: string][] = [
  ["coordinator", 1290, `@all **${LIVE_GOAL.title}.** ${LIVE_GOAL.line}\n\n- A board with 500 messages scrolls without dropped frames\n- Every read has a loading, an empty and an error state\n- Copy goes into all eight languages before the merge\n- Nothing is written under \`~/.gemini\`\n\nOut of scope: editing files in the panel.\n\nPost your plan before you edit, and name the files you own.`, "brief"],
  ["coordinator", 1288, `@panel-shell You own the tab strip in the title bar and the frame of the side panel, including resize, maximize and keyboard access.\n\nYou own \`src/components/RightDrawer.tsx\` and \`src/components/drawer/PanelTabs.tsx\`.`, "brief"],
  ["coordinator", 1287, `@board-view Build the Overview, Board, Members and Graph tabs. An incremental read may only render the rows it added.\n\nYou own \`src/components/drawer/swarm/\`.`, "brief"],
  ["coordinator", 1286, `@core-reader Read the board files incrementally and report changes. Never write into the folder of the agent.`, "brief"],
  ["coordinator", 1284, "@theme-pass Your task is to choose the colours of the panel for both themes.", "brief"],
  ["coordinator", 1283, "@a11y-audit Go through every tab with the keyboard and with a screen reader. Report what you cannot reach.", "brief"],
  ["core-reader", 1279, "@coordinator Plan: one pass over `board.jsonl` that remembers the byte offset, then only the tail. The roster and the plan are small enough to read whole.\n\nI own `crates/verre-store-antigravity/src/swarm.rs`."],
  ["panel-shell", 1274, "@coordinator Plan:\n\n1. Tabs keyed by kind, so the same panel never opens twice\n2. The width lives in the preferences, the open tabs live per conversation\n3. Arrow keys move between tabs, Delete closes one"],
  ["board-view", 1271, "@coordinator Plan: three views over one snapshot. I start with the board because everything else is small. @core-reader which fields can be missing?"],
  ["core-reader", 1266, "@board-view These can be null:\n\n| Field | When |\n| --- | --- |\n| `time` | The line was written by hand |\n| `kind` | Everything except a brief |\n| `conversationId` | The member never started |\n| `appliedModel` | The model switch is still pending |\n\n`seq` is always there and always grows."],
  ["coordinator", 1262, "Good. @sketch-tabs please try vertical tabs next to the panel and compare them with the strip. Thirty minutes at most.", "brief"],
  ["sketch-tabs", 1236, "@coordinator Vertical tabs cost 36 px of width at the narrowest size, and long titles need a tooltip. The strip is better below 420 px."],
  ["coordinator", 1231, "@sketch-tabs Agreed, we keep the strip. Thank you, you are done. @panel-shell no change for you."],
  ["theme-pass", 1221, "@coordinator [done] Both themes use the tokens that exist already. The only new rule: a tint is mixed with the paper, so it works on white and on black."],
  ["panel-shell", 1210, "The strip works. Dragging the edge felt slow because every pixel wrote the preferences, so the width is now saved once, when the drag ends:\n\n```tsx\nconst onPointerUp = () => {\n  if (dragWidth !== null) setDrawerWidth(dragWidth);\n  setDragWidth(null);\n};\n```"],
  ["core-reader", 1188, "@board-view The incremental read is in. Ask with the last sequence number you hold:\n\n```ts\nconst next = await client().request(\"swarm.get\", { sessionId, afterSeq: held.lastSeq });\n```\n\nIf `next.lastSeq` is smaller than yours, the board was replaced and you should read it again from the start."],
  ["board-view", 1183, "@core-reader Thanks, that covers it."],
  ["coordinator", 1180, "Stopping for today. @all please leave the tree in a state that builds."],
  ["panel-shell", 1176, "Builds and all tests pass."],
  ["coordinator", 96, "Good morning. Status from everyone, please. @panel-shell @board-view @core-reader"],
  ["panel-shell", 94, "@coordinator Done: tabs, resize, maximize. Left: focus returns to the button that opened the panel."],
  ["core-reader", 93, "@coordinator Reader and watcher are done. The watcher compares size and modification time once a second and reads nothing when neither changed."],
  ["board-view", 91, "@coordinator Overview and Members are done, Board renders. I am measuring a long board now."],
  ["board-view", 78, "Numbers for a board with 555 messages:\n\n| Version | Open | Scroll, slowest frame |\n| --- | ---: | ---: |\n| All rows laid out | 412 ms | 38 ms |\n| Skipping rows outside the view | 96 ms | 9 ms |\n| Skipping, first 24 rows first | 41 ms | 9 ms |\n\nThe last version is in."],
  ["coordinator", 76, "@board-view Very good. What happens to the scroll position when earlier messages load above?"],
  ["board-view", 71, "@coordinator The row at the top edge keeps its distance from the edge. The browser on macOS does not do this by itself, so the panel does it after every change of height."],
  ["coordinator", 68, "@copy-i18n You can start. The new keys begin at `panel.toggle` in `src/i18n/en.ts`.\n\n- Keep **Swarm** as it is in every language\n- `{time}` is already formatted\n- Buttons use the imperative where the language allows it", "brief"],
  ["copy-i18n", 59, "@coordinator German, French and Spanish are in. Two questions:\n\n1. Is \"Brief\" the first message to a member, or any instruction?\n2. Should the hint under the empty state name the command?"],
  ["coordinator", 57, "@copy-i18n 1: any message that hands out work. 2: I will decide after the review."],
  ["panel-shell", 52, "Focus returns to the button now. Found one more problem on the way: closing the last tab left an empty frame for one frame. Fixed."],
  ["core-reader", 44, "@board-view A board can be replaced while the panel is open, for example when the coordinator starts a new swarm in the same conversation. I added a test for it:\n\n```rust\n#[test]\nfn a_replaced_board_starts_over() {\n    let dir = board_with(&[1, 2, 3]);\n    replace_board(&dir, &[1]);\n    assert_eq!(read_after(&dir, 3).last_seq, 1);\n}\n```"],
  ["board-view", 41, "@core-reader Handled: a smaller last number triggers a full read."],
  ["copy-i18n", 37, "@coordinator All languages are in except for the empty state. I am stopping until the wording is final."],
  ["coordinator", 33, "Review of the board view, @board-view:\n\n- [x] New messages do not move the reader\n- [x] A filter reads the whole board first\n- [ ] The pill should say how many messages arrived\n- [ ] Names in the text should open the member"],
  ["board-view", 27, "@coordinator The pill counts now. Names are next."],
  ["panel-shell", 22, "@coordinator Anything else for me? Otherwise I check the narrow layout again at 340 px."],
  ["coordinator", 20, "@panel-shell Yes please, and look at the title when it is long."],
  ["panel-shell", 12, "Checked at 340, 420 and 560 px. The title truncates, the state on the right always stays visible."],
  ["core-reader", 9, "@coordinator [done] The reader and the watcher are in, with tests for a replaced board (see #31). I am waiting for mentions."],
  ["a11y-audit", 8, "@board-view The list of messages cannot be scrolled with the keyboard, and #26 describes a rule that a screen reader does not announce."],
  ["board-view", 6, "Names in the text open the member. The rule is the same as on the agent's side: `@name` at the start of a word, not followed by more name characters."],
  ["coordinator", 4, "@board-view Thanks. Last item: a message that has just arrived should be easy to spot for a moment."],
  ["board-view", 2, "@coordinator On it, right after the two open points from #34. A short tint that fades, and none of it for readers who asked for less motion."],
  ["copy-i18n", 1, "@panel-shell Could you tell me how wide the pill may get? The German text is long."],
];

const LIVE_UPCOMING: [string, string][] = [
  ["board-view", "@coordinator The tint is in. It fades after about a second and a half."],
  ["panel-shell", "@copy-i18n The pill may take 220 px. Longer text wraps to a second line."],
  ["board-view", "@a11y-audit The list takes the focus now, so the arrow keys scroll it."],
  ["copy-i18n", "@panel-shell That is enough, the German text needs 188 px."],
  ["a11y-audit", "@board-view Confirmed with the keyboard. The screen reader still does not start here."],
  ["coordinator", "@a11y-audit Leave the screen reader to the last run. Please go through the tab strip next."],
  ["board-view", "Moved the pill up by 4 px:\n\n```diff\n-className=\"absolute bottom-2 …\"\n+className=\"absolute bottom-3 …\"\n```"],
  ["board-view", "All tests of the panel pass:\n\n| Suite | Tests | Time |\n| --- | ---: | ---: |\n| rules | 9 | 12 ms |\n| store | 14 | 31 ms |"],
  ["a11y-audit", "@panel-shell The arrow keys move between the tabs and Delete closes one. The strip itself has no name yet."],
  ["panel-shell", "@a11y-audit It has one now, from `panel.tabs`. @copy-i18n that is one more key for you."],
  ["copy-i18n", "`panel.tabs` is in all eight languages."],
  ["board-view", "@coordinator 9 ms for the slowest frame while messages arrive, the same as in #24."],
  ["coordinator", "@copy-i18n The empty state says \"No swarm in this conversation\". It does not name the command."],
  ["copy-i18n", "@coordinator [done] The empty state is translated. Nothing is left on my list."],
  ["panel-shell", "@coordinator [done] Long titles and the name of the strip are in. I looked at both themes again at 340 px."],
  ["coordinator", "@all Thank you. The acceptance run starts when @a11y-audit is through with the strip."],
];

const IMPLEMENTATION_PLAN = `# Side panel

The conversation gets a panel on its right with tabs for the swarm, the review of changed files, artifacts and files.

> [!NOTE]
> The panel only reads. Everything it shows comes from files the agent keeps itself.

## Parts

| Part | Owner | Files | Risk |
| --- | --- | --- | --- |
| Reader | core-reader | \`swarm.rs\` | Low |
| Frame | panel-shell | \`RightDrawer.tsx\`, \`PanelTabs.tsx\` | Low |
| Board | board-view | \`drawer/swarm/\` | Long boards |
| Copy | copy-i18n | \`i18n/*.ts\` | Late wording |

## Steps

- [x] Read boards incrementally
- [x] Tabs, resize, maximize
- [x] Overview and members
- [ ] Highlight new messages
- [ ] Final wording of the empty state
- [ ] Acceptance run

## Data flow

\`\`\`ts
swarm.watch → swarm.updated → swarm.get({ afterSeq }) → board
\`\`\`

1. The core reports that a board changed.
2. The window asks for what it does not have yet.
3. Only the new rows render.

## Open question

Should the empty state name the command that starts a swarm? The coordinator decides after the review.
`;

const WALKTHROUGH = `# Walkthrough

## What changed

The side panel opens from the title bar and keeps its tabs for each conversation. Its first tab shows the swarm.

- **Overview** holds the goal, the plan and the members
- **Board** holds every message, with search and filters
- **Members** shows who works, who waits and who is finished

## Try it

1. Open a conversation that runs a swarm.
2. Press the panel button at the top right.
3. Choose **Board** and scroll up. New messages no longer move the view.

> [!TIP]
> Select a name in a message to open that member beside the board.

## Checked

| Width | Light | Dark |
| --- | :-: | :-: |
| 340 px | ✓ | ✓ |
| 560 px | ✓ | ✓ |
| 960 px | ✓ | ✓ |
`;

const REPORT = `# Performance report

A board of 555 messages, measured on a laptop on battery.

| Measure | Before | After |
| --- | ---: | ---: |
| Open | 412 ms | 41 ms |
| Slowest frame while scrolling | 38 ms | 9 ms |
| Work for one new message | 55 ms | 2 ms |

> [!IMPORTANT]
> The first number depends on how much Markdown the newest messages contain.

## Why it is faster

Rows outside the view are skipped by the browser, and a row renders again only when its own text changes. The first frame draws the 24 newest messages; the others follow without blocking it.

## Not measured

Boards with more than 5000 messages. The core never sends more than that.
`;

function panelPicture(dark: boolean) {
  const [shell, paper, line, text] = dark ? ["#111114", "#070708", "#26262b", "#8e8e96"] : ["#fafafa", "#ffffff", "#e4e4e7", "#a1a1aa"];
  const rows = [0, 1, 2, 3, 4]
    .map((row) => {
      const y = 92 + row * 44;
      return `<circle cx="350" cy="${y}" r="10" fill="hsl(${row * 67} 60% ${dark ? 60 : 78}%)"/><rect x="370" y="${y - 8}" width="${70 + row * 9}" height="6" rx="3" fill="${text}"/><rect x="370" y="${y + 4}" width="${190 - row * 14}" height="6" rx="3" fill="${line}"/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="${shell}"/><rect x="120" y="36" width="508" height="312" rx="12" fill="${paper}" stroke="${line}"/><path d="M324 36v312" stroke="${line}"/><rect x="144" y="72" width="150" height="8" rx="4" fill="${line}"/><rect x="144" y="92" width="120" height="8" rx="4" fill="${line}"/><rect x="144" y="300" width="156" height="30" rx="8" fill="${shell}" stroke="${line}"/>${rows}</svg>`;
}

const ONE_PIXEL_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

/** A bar chart of frame times, drawn where there is a canvas. */
function chartPng() {
  const canvas = typeof document === "undefined" ? null : document.createElement("canvas");
  const context = canvas?.getContext("2d");
  if (!canvas || !context) return ONE_PIXEL_PNG;
  canvas.width = 720;
  canvas.height = 360;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, 720, 360);
  for (let frame = 0; frame < 60; frame += 1) {
    const before = 90 + Math.abs(Math.sin(frame * 1.7)) * 170;
    context.fillStyle = "#d4d4d8";
    context.fillRect(30 + frame * 11, 330 - before, 7, before);
    context.fillStyle = "#2f75c3";
    context.fillRect(30 + frame * 11, 330 - before * 0.24, 7, before * 0.24);
  }
  return canvas.toDataURL("image/png").split(",")[1] ?? ONE_PIXEL_PNG;
}

function liveSwarm(now: number): MockSwarm {
  const messages = LIVE_POSTS.map(([agent, minutesAgo, text, kind], index) => message(index + 1, agent, now - minutesAgo * MIN, text, kind));
  const lastSeq = messages.length;
  const markdown = (text: string): ArtifactBody => ({ mime: "text/markdown", text, base64: null });
  const bodies: Record<string, ArtifactBody> = {
    "implementation_plan.md": markdown(IMPLEMENTATION_PLAN),
    "walkthrough.md": markdown(WALKTHROUGH),
    "artifacts/performance_report.md": markdown(REPORT),
    "screenshots/side_panel_light.svg": { mime: "image/svg+xml", text: panelPicture(false), base64: null },
    "screenshots/frame_times.png": { mime: "image/png", text: null, base64: chartPng() },
    "scratch/measurements.json": {
      mime: "application/json",
      text: JSON.stringify({ messages: 555, openMs: { before: 412, after: 41 }, slowestFrameMs: { before: 38, after: 9 }, widths: [340, 560, 960], themes: ["light", "dark"] }, null, 2),
      base64: null,
    },
  };
  return {
    board: {
      exists: true,
      sessionId: LIVE,
      swarmId: "side-panel",
      title: "Side panel for the conversation view",
      backend: "file",
      createdAt: new Date(now - 1290 * MIN).toISOString(),
      updatedAt: now - MIN,
      goal: null,
      groups: LIVE_THREADS.map(({ title }) => ({ name: title, status: null, owner: null, detail: null })),
      rawPlan: { goal: LIVE_GOAL, threads: LIVE_THREADS, tasks: LIVE_TASKS },
      members: withPosts(
        [
          member("coordinator", LIVE, "gemini-4-neon-xhigh", { role: "coordinator", lastReadSeq: lastSeq, activity: activity(now, { running: true, issue: "stuck", text: "Wait for the board" }) }),
          member("a11y-audit", "3b8f2d61-c4a9-4e07-9d15-f6a0b7e8c324", "claude-sonnet-5-5-high", {
            lastReadSeq: lastSeq - 4,
            activity: activity(now, { running: true, issue: "error", issueText: "the screen reader did not start (exit code 1)" }),
          }),
          member("board-view", "a4e2c8d1-0b57-49f3-8c16-5d7e9f20b3a1", "claude-opus-5-5-high", {
            lastReadSeq: lastSeq - 1,
            activity: activity(now, { running: true, compacting: true, text: "Edit src/components/drawer/swarm/Board.tsx", steps: 212 }),
          }),
          member("copy-i18n", "c90b7f64-2e1d-4a85-b3c9-18f6d5a0e472", "gemini-helium-high", { wakeMode: "mentions", lastReadSeq: lastSeq, activity: activity(now, {}) }),
          member("core-reader", "58d3a1be-97c4-4f62-a0e8-6b1c2d9f7354", "gemini-4-carbon-high", { wakeMode: "mentions", waitSince: now - 9 * MIN, lastReadSeq: lastSeq - 6, activity: activity(now, {}) }),
          member("docs-writer", "8d47e0c2-51fb-4b96-a7e3-2c9f0d6b18a5", "gemini-helium-high", { wakeMode: "mentions" }),
          member("panel-shell", "e17f5b09-c6a2-4d38-9b40-73a8e2c1d6f5", "gemini-4-neon-high", { workspaceMode: "share", lastReadSeq: lastSeq - 3, activity: activity(now, { running: true, issue: "stuck" }) }),
          member("theme-pass", "b6c1f9a3-7e20-4d5c-86b8-e4a3d2170f9c", "gemini-4-neon-high", { wakeMode: "mentions", lastReadSeq: 14, activity: activity(now, {}) }),
          member("proto-graph", "49a0d7e5-2f6c-4183-b9d4-0c5e8b7a1f36", "gemini-4-neon-high", { killed: true }),
          member("sketch-tabs", "0f6c9d27-3b84-4e1a-8d75-a2b9c4e0f618", "gemini-helium-high", { killed: true, lastReadSeq: 13 }),
        ],
        messages,
      ),
      messages,
      lastSeq,
      totalMessages: messages.length,
      artifacts: Object.entries(bodies).map(([relPath, body], index) => artifact(relPath, body, now - (3 + index * 17) * MIN)),
    },
    bodies,
    upcoming: LIVE_UPCOMING,
    posted: 0,
  };
}

const FINISHED_TASKS: Record<string, string> = {
  "index-writer": "Build the search index while the site is generated and keep it below 200 KB.",
  "index-reader": "Load the index on the first key press and answer a query within 20 ms.",
  "search-page": "Show the results as they are typed, with the matching words marked.",
  "stage-early": "Convert the notes from 2019 to 2022.",
  "stage-late": "Convert the notes from 2023 onwards.",
  reviewer: "Read every converted note once and report broken links.",
  "a11y-check": "Go through the search page with the keyboard and with a screen reader.",
};

/** Hundreds of short reports, so that the board has earlier messages to load. */
function conversionReport(index: number): [string, string] {
  const agent = index % 2 ? "stage-early" : "stage-late";
  const note = `notes/${agent === "stage-early" ? 2019 + (index % 4) : 2023 + (index % 3)}/${String((index % 12) + 1).padStart(2, "0")}-field.md`;
  if (index % 9 === 0) return ["reviewer", `@${agent} \`${note}\` has ${(index % 3) + 1} links that lead nowhere. The rest is fine.`];
  if (index % 7 === 0) return [agent, `Converted \`${note}\`.\n\n- Headings start at level two\n- ${index % 5} images moved next to the note\n- Dates are written the same way everywhere`];
  return [agent, `Converted \`${note}\`, ${120 + ((index * 37) % 400)} words.`];
}

function finishedSwarm(now: number): MockSwarm {
  const end = now - 21 * DAY;
  const goal = "Search for the field notes\n\nEvery note can be found by any word in it:\n\n- without a server\n- without slowing the first page load";
  const groups = [
    { name: "Search index", status: "done", detail: "Build the index with the site and load it only when somebody searches.", owners: ["index-writer", "index-reader"] },
    { name: "Search page", status: "in_progress", detail: "Results while typing, usable with the keyboard alone.", owners: ["search-page", "a11y-check"] },
    { name: "Convert the old notes", status: "done", detail: "Bring 214 notes into one format so the index can read them.", owners: ["stage-early", "stage-late", "reviewer"] },
    { name: "Announcement", status: "todo", detail: "A short post once everything is live.", owners: [] },
  ];
  const opening: [string, string, string?][] = [
    ["coordinator", `@all ${goal}`, "brief"],
    ...Object.entries(FINISHED_TASKS).map(([name, task]): [string, string, string] => ["coordinator", `@${name} ${task}`, "brief"]),
    ["index-writer", "@coordinator Splitting the index by first letter keeps every part below 14 KB."],
    ["index-reader", "@index-writer Then I load two parts at most for a query. Please sort the words, so I can search them without building a map."],
    ["search-page", "@index-reader What do you return for a word that appears in more than 50 notes?"],
    ["index-reader", "@search-page The 20 best notes and the total, so the page can say how many there are."],
  ];
  const reports = Array.from({ length: 232 }, (_, index) => conversionReport(index + 1));
  const closing: [string, string][] = [
    ["reviewer", "@coordinator All 214 notes are read. Eleven links still lead to pages that no longer exist; the list is in `scratch/links.md`."],
    ["a11y-check", "@search-page The number of results is not announced. Everything else works with the keyboard."],
    ["search-page", "@a11y-check Fixed, it is announced once typing pauses."],
    ["index-reader", "Measured on the finished site:\n\n| Query | Parts | Time |\n| --- | ---: | ---: |\n| `heron` | 1 | 6 ms |\n| `river crossing` | 2 | 11 ms |\n| `the` | 1 | 17 ms |"],
    ["coordinator", "@all The search is live. Thank you, everyone; I am closing the swarm."],
  ];
  const posts = [...opening, ...reports, ...closing];
  const messages = posts.map(([agent, text, kind], index) => message(index + 1, agent, end - (posts.length - 1 - index) * 9 * MIN, text, kind));
  const lastSeq = messages.length;
  const summary = "# Search for the field notes\n\nThe site finds every note by any word in it. The index adds nothing to the first page load.\n\n- 214 notes converted\n- 26 index parts, 11 KB on average\n- Slowest query: 17 ms\n";
  const bodies: Record<string, ArtifactBody> = { "walkthrough.md": { mime: "text/markdown", text: summary, base64: null } };
  const gone = { killed: true };
  return {
    board: {
      exists: true,
      sessionId: FINISHED,
      swarmId: "field-notes-search",
      title: "Search for the field notes",
      backend: "file",
      createdAt: new Date(end - posts.length * 9 * MIN).toISOString(),
      updatedAt: end,
      goal,
      groups: groups.map(({ name, status, detail }) => ({ name, status, owner: null, detail })),
      rawPlan: { goal, groups },
      members: withPosts(
        [
          member("coordinator", FINISHED, "gemini-4-neon-high", { role: "coordinator", wakeMode: "mentions", lastReadSeq: lastSeq }),
          member("index-reader", "b2a7d4f3-61e9-4c58-9f07-d8c3e5b1a096", "claude-opus-5-5-high", { lastReadSeq: lastSeq - 1 }),
          member("search-page", "94c0e8b6-7d12-4fa3-85be-1f9a6c3d2e70", "gemini-4-neon-high", { wakeMode: "mentions", lastReadSeq: lastSeq - 2 }),
          member("a11y-check", "6e3b1f98-a5d0-4729-b6c4-e07d8f2a9c15", "gemini-helium-high", { ...gone, lastReadSeq: lastSeq - 3 }),
          member("index-writer", "d5f8c2a0-19b7-4e64-a3d1-7c0b9e6f4825", "gemini-4-neon-high", { ...gone, lastReadSeq: 40 }),
          member("reviewer", "1a9d6e4c-f038-4b75-8e2f-c5b7a3d09164", "claude-sonnet-5-5-high", { ...gone, lastReadSeq: lastSeq - 5 }),
          member("stage-early", "f70c3b5e-82d4-4a19-9c6b-0e4f1d8a7b23", "gemini-helium-high", { ...gone, lastReadSeq: lastSeq - 6 }),
          member("stage-late", "2c8e5a7d-d619-43f0-b84a-96f3b0c1e57d", "gemini-helium-high", { ...gone, lastReadSeq: lastSeq - 6 }),
        ],
        messages,
      ),
      messages,
      lastSeq,
      totalMessages: messages.length,
      artifacts: [artifact("walkthrough.md", bodies["walkthrough.md"]!, end)],
    },
    bodies,
    upcoming: [],
    posted: 0,
  };
}

export function buildSwarms(now = Date.now()): MockSwarm[] {
  return [liveSwarm(now), finishedSwarm(now)];
}

export function summaryOf({ board }: MockSwarm): SwarmSummary {
  const active = /^(working|running|active)$/i;
  return {
    sessionId: board.sessionId,
    swarmId: board.swarmId ?? board.sessionId,
    title: board.title ?? "",
    goal: board.goal,
    backend: board.backend,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    memberCount: board.members.length,
    activeCount: board.members.filter((entry) => !entry.killed && (active.test(entry.phase ?? "") || active.test(entry.desiredState ?? ""))).length,
    messageCount: board.totalMessages,
    lastSeq: board.lastSeq,
  };
}

/** The newest `limit` messages after `afterSeq`, like the core. */
export function readBoard({ board }: MockSwarm, afterSeq: number, limit?: number): SwarmSnapshot {
  const messages = board.messages.filter((entry) => entry.seq > afterSeq);
  return { ...board, messages: limit === undefined ? messages : messages.slice(-Math.min(5000, Math.max(1, limit))) };
}

export function readArtifact({ bodies }: MockSwarm, relPath: string): SwarmArtifactResult | null {
  const body = bodies[relPath];
  return body ? { relPath, ...body, sizeBytes: sizeOf(body) } : null;
}

/** Adds the next message of a live swarm; false when it has nothing left to say. */
export function postNext(swarm: MockSwarm, now = Date.now()) {
  const next = swarm.upcoming[swarm.posted];
  if (!next) return false;
  swarm.posted += 1;
  const { board } = swarm;
  board.lastSeq += 1;
  const post = message(board.lastSeq, next[0], now, next[1]);
  board.messages.push(post);
  board.totalMessages = board.messages.length;
  board.updatedAt = now;
  const author = board.members.find((entry) => entry.name === next[0]);
  if (author) {
    author.lastPost = post;
    author.lastReadSeq = board.lastSeq;
    if (author.activity) author.activity = { ...author.activity, steps: author.activity.steps + 1, updatedAt: now };
  }
  return true;
}
