const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type Step =
  | { read: string }
  | { search: string; output: string }
  | { run: string; output: string }
  | { edit: string; diff: string };

export interface Conversation {
  id: string;
  title: string;
  /** The project's folder; null is a quick chat. */
  project: string | null;
  ago: number;
  model: string;
  turns: { ask: string; think?: string; steps?: Step[]; answer: string; seconds: number }[];
  /** A last message that waits for the user's permission to run a command. */
  pending?: { ask: string; think: string; command: string; approved: string; rejected: string };
}

/** Ordinary conversations, so that the sidebar looks used and each project has something to open. */
export const conversations: Conversation[] = [
  {
    id: "5e0c91b7-reading-position",
    title: "Keep the reading position when earlier messages load",
    project: "agy-ui",
    ago: 50 * MIN,
    model: "gemini-neon",
    turns: [
      {
        ask: "When I scroll up and earlier messages load, the text I am reading jumps down. Find out why and fix it.",
        think: "The list grows above the reader. Chrome anchors the scroll position by itself, WebKit does not, so the difference must come from the web view.",
        steps: [
          { search: "scrollTop", output: "src/components/chat/Timeline.tsx:212:    scroller.scrollTop = scroller.scrollHeight;\nsrc/components/chat/Timeline.tsx:240:    if (nearTop) loadEarlier();" },
          { read: "src/components/chat/Timeline.tsx" },
          {
            edit: "src/components/chat/Timeline.tsx",
            diff: "@@ -238,5 +238,9 @@\n   const onScroll = () => {\n-    if (nearTop) loadEarlier();\n+    if (!nearTop) return;\n+    const row = topRow(scroller);\n+    const gap = row.getBoundingClientRect().top;\n+    void loadEarlier().then(() => {\n+      scroller.scrollTop += row.getBoundingClientRect().top - gap;\n+    });\n   };",
          },
          { run: "pnpm test timeline", output: " ✓ src/components/chat/timelineScroll.test.ts (7 tests) 18ms\n\n Test Files  1 passed (1)\n      Tests  7 passed (7)" },
        ],
        answer:
          "The list grew above you, and the web view on macOS does not correct the scroll position for that. Chrome does, which is why it only happened in the app.\n\nThe row at the top edge now keeps its distance from the edge:\n\n1. Before loading, remember that row and where it is.\n2. After the new rows are in, scroll by the difference.\n\nThe change is in `src/components/chat/Timeline.tsx`. The seven scroll tests pass.",
        seconds: 74,
      },
      {
        ask: "Does it also hold when an image in the earlier messages finishes loading later?",
        answer:
          "No, not yet. An image without a known height still pushes the text down when it arrives.\n\nTwo ways to close the gap:\n\n| Way | Cost |\n| --- | --- |\n| Store width and height with each image | Old messages have no size |\n| Watch the height of the rows above the reader | One observer for each visible row |\n\nI would take the second one, because it also covers diagrams and formulas.",
        seconds: 12,
      },
    ],
  },
  {
    id: "c2d7f380-quota-bar",
    title: "Quota bar shows an old number after sleep",
    project: "agy-ui",
    ago: 4 * HOUR,
    model: "gemini-carbon",
    turns: [
      {
        ask: "After my Mac wakes up, the quota in the sidebar still shows the numbers from before. Why?",
        steps: [{ read: "src/components/sidebar/SidebarFooter.tsx" }, { search: "rateLimitsUpdatedAt", output: "src/components/sidebar/SidebarFooter.tsx:41:  const age = now - agent.rateLimitsUpdatedAt;" }],
        answer:
          "The refresh runs on a five-minute timer, and timers stand still while the Mac sleeps. After waking up, the bar can be wrong for up to five minutes.\n\nThe page gets a `visibilitychange` event when the window is shown again. Refreshing there, if the last reading is older than a minute, would be enough. Shall I add it?",
        seconds: 21,
      },
    ],
  },
  {
    id: "91ab4e6d-tab-strip-keys",
    title: "Keyboard access for the tab strip",
    project: "agy-ui",
    ago: 1 * DAY + 3 * HOUR,
    model: "gemini-neon",
    turns: [
      {
        ask: "Make the tabs of the side panel usable with the keyboard alone.",
        steps: [
          { read: "src/components/drawer/PanelTabs.tsx" },
          { edit: "src/components/drawer/PanelTabs.tsx", diff: '@@ -8,2 +8,4 @@\n+    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];\n+    if (step) select(tabs[(active + step + tabs.length) % tabs.length]!);\n     if (event.key === "Delete") close(tabs[active]!);' },
          { run: "pnpm typecheck", output: "> tsc --noEmit" },
        ],
        answer:
          "The strip is one stop for Tab now:\n\n- **←** and **→** move between the tabs and wrap around\n- **Delete** closes the selected tab\n- Focus goes back to the button that opened the panel when the last tab closes\n\nOnly the selected tab can be reached with Tab, as readers expect from a tab list.",
        seconds: 58,
      },
    ],
  },
  {
    id: "0f3b62ca-quiet-text",
    title: "Contrast of quiet text in the dark theme",
    project: "agy-ui",
    ago: 3 * DAY,
    model: "claude-opus-5-5",
    turns: [
      {
        ask: "Is the grey we use for captions readable enough on the dark background?",
        answer:
          "Yes, with some room to spare. Contrast against the two dark surfaces:\n\n| Text | On paper `#070708` | On the shell `#111114` |\n| --- | ---: | ---: |\n| `#92939b` | 6.6 : 1 | 6.2 : 1 |\n| `#bcbdc6` | 10.8 : 1 | 10.1 : 1 |\n\nSmall text needs 4.5 : 1. I would not go darker than the present grey, since the same colour also appears on tinted cards.",
        seconds: 16,
      },
    ],
  },
  {
    id: "a86d15f2-staging-migration",
    title: "Run the search migration on staging",
    project: "atlas-api",
    ago: 9 * MIN,
    model: "gemini-neon",
    turns: [
      {
        ask: "Is migration 0042 safe to run while the API is serving traffic?",
        steps: [{ read: "migrations/0042_search_cursor.sql" }],
        answer:
          "Yes. It only adds an index, and `concurrently` builds it without blocking writes to `places`.\n\nTwo things to know:\n\n- It cannot run inside a transaction, so the runner has to skip the usual `begin`.\n- If it is interrupted, it leaves an invalid index behind that must be dropped first.",
        seconds: 14,
      },
    ],
    pending: {
      ask: "Good. Run it on staging.",
      think: "This changes a shared database, so ask before running it.",
      command: "pnpm migrate --env staging --only 0042",
      approved: "Migration 0042 is in. The index `places_created_id` was built in 1.8 s and is valid. Production is unchanged.",
      rejected: "Understood, staging stays as it is. The migration is ready in `migrations/0042_search_cursor.sql`.",
    },
  },
  {
    id: "4b9e07c1-search-cursor",
    title: "Cursor pagination for /search",
    project: "atlas-api",
    ago: 3 * HOUR,
    model: "gemini-neon",
    turns: [
      {
        ask: "Replace the offset pagination of /search with a cursor. Old links with ?page= should fail with a clear message.",
        think: "Offset pagination skips rows when new places are added. A cursor on (created_at, id) is stable and can use one index.",
        steps: [
          { read: "src/search.ts" },
          { edit: "src/search.ts", diff: "@@ -14,4 +14,5 @@\n-  const rows = await db.places.search(query, { offset: page * PAGE, limit: PAGE });\n-  return { places: rows, page: page + 1 };\n+  const rows = await db.places.search(query, { before: cursor, limit: PAGE + 1 });\n+  const last = rows[PAGE - 1];\n+  return { places: rows.slice(0, PAGE), next: rows.length > PAGE && last ? encode(last) : null };" },
          { run: "pnpm test search", output: " ✓ test/search.test.ts (6 tests) 41ms\n\n Test Files  1 passed (1)\n      Tests  6 passed (6)" },
        ],
        answer:
          "`/search` now pages with a cursor on `(created_at, id)`:\n\n```json\n{ \"places\": [ … ], \"next\": \"eyJjcmVhdGVkQXQiOi…\" }\n```\n\n- `next` is `null` on the last page, also when that page is exactly full\n- `?page=` answers `400` and names the new parameter\n- Migration `0042_search_cursor.sql` adds the index it needs\n\nThe migration has not run anywhere yet.",
        seconds: 96,
      },
    ],
  },
  {
    id: "e71f3a08-flaky-upload",
    title: "Upload queue test fails one time in ten",
    project: "atlas-api",
    ago: 1 * DAY + 5 * HOUR,
    model: "claude-opus-5-5",
    turns: [
      {
        ask: "The upload queue test fails about one time in ten on CI. Is it the test or the queue?",
        steps: [
          { read: "src/upload/queue.ts" },
          { run: "pnpm test queue --repeat 200", output: " ✗ starts the next job when one finishes (19 of 200 failed)\n   expected 4 jobs running, found 3" },
        ],
        answer:
          "It is the test. The queue starts the next job in `finally`, one step after the job's own promise settles. The test looks before that step has run.\n\nWaiting for the queue to report four running jobs, instead of for the finished job, makes it stable: 200 runs without a failure. The queue itself needs no change.",
        seconds: 112,
      },
    ],
  },
  {
    id: "7ac2d94e-squash-migrations",
    title: "Squash the migrations older than 2.0",
    project: "atlas-api",
    ago: 6 * DAY,
    model: "gemini-carbon",
    turns: [
      {
        ask: "Squash the migrations older than v2.0 into one baseline.",
        steps: [{ run: "pnpm migrate:diff baseline chain", output: "0 differences in 38 tables" }],
        answer: "41 migrations are now one file, `0001_baseline.sql`. A fresh database built from it matches the old chain table by table. Databases that already ran the old ones skip the baseline.",
        seconds: 143,
      },
    ],
  },
  {
    id: "conv-3f9e-landing",
    title: "Landing page hero copy",
    project: "field-notes",
    ago: 2 * HOUR,
    model: "gemini-neon",
    turns: [
      {
        ask: "Write three options for the headline of the field notes site.",
        answer: "Here are three options:\n\n1. **Notes from the field, kept simple.**\n2. **Everything you saw, in one place.**\n3. **Write it down before you forget it.**",
        seconds: 6,
      },
      { ask: "The first one. Put it on the page.", steps: [{ edit: "site/index.html", diff: "@@ -12,1 +12,1 @@\n-  <h1>Field notes</h1>\n+  <h1>Notes from the field, kept simple.</h1>" }], answer: "Done, it is the headline of `site/index.html` now.", seconds: 9 },
    ],
  },
  {
    id: "d45b80e9-tide-table",
    title: "When can the river be crossed this week?",
    project: "field-notes",
    ago: 7 * HOUR,
    model: "gemini-helium",
    turns: [
      {
        ask: "Use the tide data to list when the stones are dry, ninety minutes either side of low tide.",
        steps: [{ read: "data/tides.csv" }],
        answer:
          "Low tide moves about 45 minutes later each day:\n\n| Day | Dry from | Dry until |\n| --- | --- | --- |\n| Monday | 03:42 | 06:42 |\n| Wednesday | 05:11 | 08:11 |\n| Friday | 06:33 | 09:33 |\n| Sunday | 08:00 | 11:00 |\n\nThe weekend is best. The numbers come from `data/tides.csv`; wind from the west can shorten the time by a quarter of an hour.",
        seconds: 11,
      },
    ],
  },
  {
    id: "sess-a17c",
    title: "Explain the markdown pipeline",
    project: "field-notes",
    ago: 1 * DAY + 2 * HOUR,
    model: "gemini-helium",
    turns: [
      {
        ask: "How does the markdown pipeline work in this repo?",
        answer: "The site renders markdown in two passes: `remark` parses and transforms the tree, then `rehype` turns it into HTML and colours the code.",
        seconds: 8,
      },
    ],
  },
  {
    id: "b30c6f17-print-style",
    title: "Print style for long notes",
    project: "field-notes",
    ago: 5 * DAY,
    model: "gemini-carbon",
    turns: [
      {
        ask: "The notes print badly: the menu takes half a page and links are useless on paper.",
        steps: [{ read: "site/print.css" }],
        answer: "`site/print.css` hides the menu and the search, starts each note on a new page and writes the address after every external link. I checked it with the longest note: nine pages became five.",
        seconds: 27,
      },
    ],
  },
  {
    id: "2f8e5d40-ffmpeg-cut",
    title: "Cut a clip without encoding it again",
    project: null,
    ago: 95 * MIN,
    model: "gemini-helium",
    turns: [
      {
        ask: "How do I cut 00:01:10 to 00:02:05 out of a video with ffmpeg without encoding it again?",
        answer:
          "```bash\nffmpeg -ss 00:01:10 -to 00:02:05 -i in.mp4 -c copy out.mp4\n```\n\n`-c copy` keeps the original quality and takes a second or two. The cut can only start at a key frame, so the clip may begin slightly early. If that matters, encode the video track again with `-c:v libx264 -c:a copy`.",
        seconds: 5,
      },
    ],
  },
  {
    id: "68d1b9a3-rebase-onto",
    title: "rebase --onto or cherry-pick?",
    project: null,
    ago: 2 * DAY,
    model: "gemini-carbon",
    turns: [
      {
        ask: "I branched off the wrong branch and have five commits to move. rebase --onto or cherry-pick?",
        answer:
          "`rebase --onto`, because it moves the branch along with the commits:\n\n```bash\ngit rebase --onto main wrong-branch my-branch\n```\n\nRead it as: take what is on `my-branch` but not on `wrong-branch`, and put it on `main`. `cherry-pick` fits when you want copies of a few commits and the old branch should stay.",
        seconds: 7,
      },
    ],
  },
];
