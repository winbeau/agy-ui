# AgyUI interface architecture

AgyUI is a dedicated window over the Antigravity CLI (`agy`) and no other agent. Its interface reproduces the Antigravity desktop app (2.43): same layout, same information architecture, same interaction details. This file is the contract between the parts of the UI. `DESIGN.md` still governs scope; where it points at T3 Code for looks, this file wins.

We write our own code. The app's bundle may be read to learn a size, a colour or a behaviour. Its source, icons, images and fonts are never copied into this repository.

## Layout

```
┌ shell: bg-sidebar (#FAFAFA / #111114), full window ─────────────────────────────┐
│ Sidebar strip 40px   │ TitleBar 40px (project / title)   │ PanelTabStrip 40px   │
│ [toggle ← → search]  │            [⋮] [overview] [panel] │ (Swarm)(Review)… [+] │
│ ──────────────────── │ ╭─ .sheet data-dock="start" ──────┬─ data-dock="end" ──╮ │
│ + New conversation   │ │ Timeline                        │ PanelToolbar 40px  │ │
│ Swarms               │ │                                 │ panel body         │ │
│ Projects …           │ │ Composer                        │                    │ │
│ Model quota/Settings │ ╰─────────────────────────────────┴────────────────────╯ │
└──────────────────────┴──────────────── 8px gap right and bottom ────────────────┘
```

- `Shell` owns the window: sidebar width and collapse, global shortcuts, toasts, dialogs.
- Every page is `<TitleBar>` followed by one `.sheet`. The sheet is white paper with a 12px radius and a 0.5px edge; nothing outside it has a border. `data-dock` joins the conversation and side panel halves.
- `OverviewCard` sits at the top right of the conversation's half while no side panel is open: the panels, subagents, background tasks and artifacts of the thread. The conversation gives way to it; in a narrow window it floats and starts closed.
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

**Side panel.** `rightDrawer` is the tab on screen or null. `panels[threadId]` keeps each thread's tabs. Components never write either; they call `actions.openPanel(tab)`, `closePanelTab(key)`, `togglePanel()`, `closeDrawer()`. `RightDrawer` (the type) lists the kinds; `PANEL_KINDS` in `drawer/PanelTabs.tsx` names them. A panel renders a `DrawerHeader` toolbar only when it has something to put there, then its scrolling body. The tab strip already closes tabs. Every document, terminal and side question is a tab of its own, named by its content.

**Swarm.** `useSwarmList` runs once in `Shell`. A panel calls `useSwarmBoard(sessionId, connection)`, which loads, watches and unwatches. `swarmOfThread(threadId, parentLookup(threads))` resolves the board of a coordinator, a worker or a worker's child.

## Panel interfaces

```ts
PanelHome({ threadId })                   // new tab page: search, panels, artifacts, subagents, background tasks
SwarmPanel({ threadId })                  // Overview / Board / Members / Graph
SidePanel({ threadId, chat })             // one side question (/btw); `chat` is the tab's id
ChangesPanel({ threadId })                // review: one continuous list of diffs, unified or split
ArtifactsPanel({ threadId })              // gallery of what the conversation saved
ArtifactPanel({ threadId, path })         // one artifact
FilesPanel({ threadId, drawer })          // viewer with the folder beside it, or the raw log
PreviewPanel({ cwd, path, line? })        // one file: Markdown, code, PDF, Word, Excel, slides, media
TerminalPanel({ id, cwd })                // a shell on this computer; local clients only
```

## Behaviour to match

- **Sidebar.** Title row: toggle, back, forward, search. `New conversation` is a raised card. Projects are quiet folder headings with their conversations indented under them, six at first and five more per click. A row shows its title and age; a running conversation shows a breathing blue dot instead of the age, one that waits for the user an amber mark, an unread one a blue dot. Hovering a row swaps the age for its actions.
- **Conversation.** Finished work is one quiet text line, `Worked for 38s ›`, without an icon; it expands into its steps. The answer follows as plain prose. User messages are bordered cards on the right. The footer shows copy, fork and how long ago.
- **Composer.** A card inside a 5px ring. On the new conversation page the ring also holds the project and checkout pickers. One menu picks the model and, in its submenu, the effort; the mode, context ring, microphone and send button sit on the right.
- **Quotes.** Selected text in an answer, a document or a terminal offers `Quote` (⌘L) and `Side question` (⌘E). A quote stands in the draft as a pill (`lib/quote.ts`: a token in the text and the whole text in `draft.quotes`) and goes out as a Markdown quote. In a sent message it is a pill again; clicking it finds the source, loading history if needed, and lights it up (`chat/quoteJump.ts`). Quotable text carries `data-quote-source`, its scroller `data-quote-root`.
- **Swarm.** Member state comes from `memberState`, never from `phase` alone, and a board that stopped changing is not live (`isSwarmLive`).
- **Nothing fails silently.** Every read shows loading, empty and error states, and an error offers a retry.

## Performance

- Long lists render only what is near the viewport (`VirtualRows`, the timeline's window, `content-visibility: auto` for board messages).
- Rows are `memo` components with primitive or stable props. Store selectors return primitives or stored references, never new objects.
- Highlighting, KaTeX, Mermaid and other heavy code load on demand.
- Animate `transform` and `opacity` only.

## Checks

`pnpm typecheck`, `pnpm test`, `pnpm check:i18n`. Pure logic has a `*.test.ts` beside it. New copy goes into all eight locales.
