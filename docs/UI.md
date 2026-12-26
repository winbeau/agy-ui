# AgyUI interface architecture

AgyUI is a dedicated window over the Antigravity CLI (`agy`) and no other agent. Its interface reproduces the Antigravity desktop app (2.43): same layout, same information architecture, same interaction details. This file is the contract between the parts of the UI. `DESIGN.md` still governs scope; where it points at T3 Code for looks, this file wins.

We write our own code. The app's bundle may be read to learn a size, a colour or a behaviour. Its source, icons, images and fonts are never copied into this repository.

## Layout

```
┌ shell: bg-sidebar (#FAFAFA / #111114), full window ─────────────────────────────┐
│ Sidebar strip 40px   │ TitleBar 40px (project / title)   │ PanelTabStrip 40px   │
│ AgyUI [toggle ← →]   │            [⋮] [overview] [panel] │ (Swarm)(Review)… [+] │
│ ──────────────────── │ ╭─ .sheet data-dock="start" ──────┬─ data-dock="end" ──╮ │
│ + New conversation ⌕ │ │ Timeline                        │ PanelToolbar 40px  │ │
│ Swarms               │ │                                 │ panel body         │ │
│ Projects …           │ │ Composer                        │                    │ │
│ Settings  ☾  quota ◔ │ ╰─────────────────────────────────┴────────────────────╯ │
└──────────────────────┴──────────────── 8px gap right and bottom ────────────────┘
```

- `Shell` owns the window: sidebar width and collapse, global shortcuts, toasts, dialogs.
- Every page is `<TitleBar>` followed by one `.sheet`. The sheet is white paper with a 12px radius and a 0.5px edge; nothing outside it has a border. `data-dock` joins the conversation and side panel halves.
- `OverviewCard` sits at the top right of the conversation's half while no side panel is open: the panels, side chats, subagents, background tasks and artifacts of the thread. Running entries come first, the others behind `Show more`. The card lies over the timeline's scroller, whose text and composer give way to it (`--overview-room`); in a narrow window it floats and starts closed.
- `SettingsDialog` lies over the page it was opened from. `state.route` stays that page and `state.settingsSection` is the dialog; a visit is one history entry. `settings/catalog.ts` lists every setting once, for the rows and for the search.
- Below 48rem the sheet loses its margins, the sidebar is a drawer and the side panel an overlay.

## Tokens (`index.css`, mirrored in `styles/themes.ts`)

Use the semantic classes, never raw colours.

| Use | Class |
|---|---|
| Paper, shell | `bg-background`, `bg-sidebar` |
| Primary text, secondary text, quiet text | `text-foreground`, `text-secondary-foreground`, `text-muted-foreground` |
| Row hover, row selected (sidebar) | `bg-sidebar-row-hover`, `bg-sidebar-row-active` |
| Hover fill, stronger fill | `bg-muted`, `bg-secondary` |
| Raised card | `bg-card border border-card-border`, `shadow-raised` |
| Hairlines | `border-border` |
| Links, file references | `text-link` |
| States | `success`, `warning`, `error`, `info` and their `-foreground` |

Text is 14px/20px (`text-sm`); captions 12px (`text-xs`) and 11px (`text-2xs`). Weights: 400, 450 (`font-medium`), 550 (`font-semibold`). Controls are 28px (`h-7`), sidebar rows 32px, both with `rounded-lg`; pills are `rounded-full`. Icons are lucide at 16px (14px inside pills). Motion: 120–200ms, `ease-(--ease-expo)` for panels, none under `prefers-reduced-motion`.

## State

| Owner | Holds |
|---|---|
| `state/store.ts` | Threads, projects, agents, drafts, routes, git status, the side panel's tabs |
| `state/swarm.ts` | Swarm list, boards, which swarm a member belongs to, watching and incremental reads |
| `state/prefs.ts` | Preferences, such as `overviewOpen` and the panel's width |
| `lib/primaryAgent.ts` | The only place that names `antigravity`; threads of any other agent are not shown |
| `lib/swarm.ts` | Pure rules: plan shapes, member state, liveness, board filters |

**Side panel.** `rightDrawer` is the tab on screen or null. `panels[threadId]` keeps each thread's tabs. Components never write either; they call `actions.openPanel(tab)`, `closePanelTab(key)`, `togglePanel()`, `closeDrawer()`. `RightDrawer` (the type) lists the kinds; `PANEL_KINDS` in `drawer/PanelTabs.tsx` names them. A panel renders a `DrawerHeader` toolbar only when it has something to put there, then its scrolling body. The tab strip already closes tabs. Every document, terminal and side chat is a tab of its own, named by its content. A side chat outlives its tab: `sideChatList(answers, pending)` in `lib/sideChats.ts` lists those of a thread, `actions.openSideChat(threadId, chatId)` shows one again and `actions.deleteSideChat(threadId, chatId)` deletes it.

**Swarm.** `useSwarmList` runs once in `Shell`. A panel calls `useSwarmBoard(sessionId, connection)`, which loads, watches and unwatches. `swarmOfThread(threadId, parentLookup(threads))` resolves the board of a coordinator, a worker or a worker's child.

## Panel interfaces

```ts
PanelHome({ threadId })                   // new tab page: search, panels, artifacts, subagents, background tasks
SwarmPanel({ threadId })                  // Overview / Board / Members / Graph
SidePanel({ threadId, chat })             // one side chat (/btw); `chat` is the tab's id
ChangesPanel({ threadId })                // review: one continuous list of diffs, unified or split
ArtifactsPanel({ threadId })              // gallery of what the conversation saved
ArtifactPanel({ threadId, path })         // one artifact
FilesPanel({ threadId, drawer })          // viewer with the folder beside it, or the raw log
PreviewPanel({ cwd, path, line? })        // one file: Markdown, code, PDF, Word, Excel, slides, media
TerminalPanel({ id, cwd })                // a shell on this computer; local clients only
```

## Behaviour to match

- **Sidebar.** This part is our own design, not the app's. Title row: name, toggle, back, forward; `New conversation` and search follow as two raised controls. Every row takes the same width, so all highlights share those controls' edges, and only the text is indented (`INDENTS`): at the heading, under a folder, under another conversation. Projects are quiet folder headings with six conversations at first and five more per click. A row shows its title and age; a running conversation shows a breathing grey dot instead of the age, one that waits for the user an amber one, an unread one a glowing blue one. The list has no scrollbar. Hovering a row swaps the age for its actions.
- **Conversation.** Finished work is one quiet text line, `Worked for 38s ›`, without an icon; it expands into its steps. A step is named and opens the way agy itself shows it: `Posted #9 to board` opens on the post. Raw data waits behind `Raw`. The answer follows as plain prose. User messages are bordered cards on the right. The footer shows copy, fork and how long ago.
- **Composer.** A card inside a 5px ring. On the new conversation page the ring also holds the project and checkout pickers. One menu picks the model and, in its submenu, the effort; the mode, context ring, microphone and send button sit on the right.
- **Quotes.** Selected text in an answer, a document or a terminal offers `Quote` (⌘L) and `Side question` (⌘E). A quote stands in the draft as a pill (`lib/quote.ts`: a token in the text and the whole text in `draft.quotes`) and goes out as a Markdown quote. In a sent message it is a pill again; clicking it finds the source, loading history if needed, and lights it up (`chat/quoteJump.ts`). Quotable text carries `data-quote-source`, its scroller `data-quote-root`.
- **Swarm.** Member state comes from `memberState`, never from `phase` alone, and a board that stopped changing is not live (`isSwarmLive`).
- **Quota.** The ring in the sidebar's footer shows what is left for the open conversation's model and opens every limit. `rateLimitSource` is the one source of these numbers.
- **Updates.** `UpdateButton` stands at the right end of the title bar while there is a newer version: in the page's part, or in the side panel's while one is open. `state/updates.ts` is the one place that knows how far an update is.
- **Scrollbars** show only to a pointer over what they scroll.
- **Nothing fails silently.** Every read shows loading, empty and error states, and an error offers a retry.

## Performance

- Long lists render only what is near the viewport (`VirtualRows`, the timeline's window, `content-visibility: auto` for board messages).
- Rows are `memo` components with primitive or stable props. Store selectors return primitives or stored references, never new objects.
- Highlighting, KaTeX, Mermaid and other heavy code load on demand.
- Animate `transform` and `opacity` only.

## Checks

`pnpm typecheck`, `pnpm test`, `pnpm check:i18n`, `pnpm e2e`. The last one (`scripts/ui.mjs`) opens the demo in a headless browser and checks what unit tests cannot see: edges that line up, names that overlap, colours, focus and history. Add a check there for every visual bug that is fixed. `scripts/smoke.mjs` does the same against the real server. Pure logic has a `*.test.ts` beside it. New copy goes into all eight locales.
