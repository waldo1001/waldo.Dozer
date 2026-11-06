---
slice: 17
title: Right panel (environment, files, context, connectors, tasks)
parts: 17a, 17b, 17c
depends: 14c
notWith: 24b
owns.17a: scripts/probe-panel-*.ts
edits.17a: docs/SDK-FACTS.md
owns.17b: src/main/files/**, src/main/ipc/files.ts, src/shared/chatPaths.ts, src/renderer/src/panel/**, src/renderer/src/chat/openPath.tsx, tests/files*.test.ts, tests/chatPaths*.test.ts, tests/panel*.test.ts
edits.17b: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/renderer/src/overview/SessionView.tsx, src/renderer/src/overview/overview.css, src/renderer/src/overview/shortcuts.ts, src/renderer/src/overview/OverviewProvider.tsx, tests/overviewShortcuts.test.ts, src/renderer/src/chat/ChatPane.tsx, src/renderer/src/chat/ToolCard.tsx, src/renderer/src/chat/Markdown.tsx, src/renderer/src/chat/chat.css, src/renderer/index.html
owns.17c: src/main/sessions/panelInfo.ts, src/main/sessions/tasks.ts, src/main/ipc/panel.ts, src/renderer/src/panel/overview/Context*, src/renderer/src/panel/overview/Connectors*, src/renderer/src/panel/overview/Tasks*, src/renderer/src/panel/overview/contextColors.ts, tests/panelInfo*.test.ts, tests/tasks*.test.ts
edits.17c: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/main/sessions/sdkClient.ts, src/main/sessions/manager.ts, src/main/sessions/translate.ts, tests/fakes/fakeSdk.ts, src/main/sessions/devFakeSdk.ts
---
# Slice 17: Right panel (environment, files, context, connectors, tasks)

**Queued, not approved.** `STATUS.md` says `blocked (not approved yet)`; do not start until waldo releases it. At release: give the
proposed decisions below their numbers in `DECISIONS.md`, and re-run the "Verified against the code" list (it was checked at commit
`1a76c40`, 2026-11-05; other sessions keep changing the code).

**Decision 100 (P1):** slice 24b builds the panel frame (button, Cmd+\, `claunes.panel`, widths, narrow rule) with only a Terminal tab. At release, this spec drops its frame work and adds its tabs to `src/renderer/src/panel/RightPanel.tsx` and the `tab` field of `claunes.panel`.

**Slice 21b landed (tabs and two panes):** see "Coordination with slices 17, 24, 25 and 29" in `21-session-tabs.md`. `SessionView` can now be mounted twice, so the narrow rule measures the pane, `shortcutsActive` gates Cmd+\ (done in `usePanel`), and `claunes.panel` is one state shared by both panes.

Later wave. Three slices, in order: **17a** probes, **17b** panel, environment and files, **17c** context, connectors and tasks.
Depends on 14c, Spaces (77, 78), attachments (79). Decisions: 5, 6, 26, 43, 44, 45, 62, 63, 65, 79, and the proposed ones below.

## Goal

A panel on the right of a live session, modelled on Claude Desktop's: folder, branch, profile and account; a file tree of the
project with a read-only preview (also opened from a path in the chat) and "Open" in the file's own app; what fills the context;
the state of the MCP connectors; the tasks a turn runs.

**Out of scope:** editing files, a Compact button, Remote Control, the environment gear, and the terminal, diff and browser tabs.
The panel exists only on the `session` route (`SessionRoute` → `SessionView`), never on history or archive replays.

## Verified against the code (re-run at release)

| Claim | Where | Consequence |
|---|---|---|
| Cmd+\ is free | `src/renderer/src/overview/shortcuts.ts` knows only Cmd+1..9, K, ., N | P6 holds. Add `{ type: 'panel' }` to `ShortcutAction` and `case '\\'` |
| `translate()` drops every `system` subtype except `init` (line 31) | `src/main/sessions/translate.ts` | Task events need their own handler, called from `SessionManager.handleMessage` before `translate` |
| Chat paths today: `toolSummary()` already returns `file_path` for Read/Edit/Write/MultiEdit and `notebook_path` for NotebookEdit; `ToolCard` shows it in `.tool-summary`; `Markdown.tsx` overrides `a` and `img` only, inline code is react-markdown's default | `src/shared/toolSummary.ts`, `src/renderer/src/chat/ToolCard.tsx`, `Markdown.tsx` | Hook points are the summary span, the `a` override and a new `code` override |
| `AssistantMessage` is memoized with a custom comparator (`live`, `itemsEqual`) | `src/renderer/src/chat/AssistantMessage.tsx:43` | A new prop would be ignored by the comparator: pass the open-path callback through a React context, not props |
| File kind helpers exist: `looksLikeText`, `imageMediaType`, `isPdfBytes`, `detectKind`, `LIMITS` | `src/shared/attachmentKinds.ts` (decision 79) | Reuse for the preview; do not write a second sniffer |
| A grant-list pattern exists: `isGrantedPath` in `src/main/sessions/pickFiles.ts` | decision 79 | Same idea for P2 (chat-mentioned paths), separate list |
| IPC: `API_GROUPS` in `src/shared/ipc.ts` is a const list; `registerGroup(group, handlers)` in `src/main/ipc/registry.ts`; `emitEvent(windows, event, payload)` sends to all windows; `ipc/index.ts` has one `register*` call per group | | Add `'files'` and `'panel'` to `API_GROUPS`, two files under `ipc/`, two lines in `index.ts` |
| `SessionManager.events(id)` and `list()` are public; `LiveSession.run` is `null` for empty and rehydrated sessions | `src/main/sessions/manager.ts` | Grant list and project path come from the manager; "no process" is `run === null` |
| `SessionView` renders header, `.sv-error`, `.sv-chat`; `.session-view` is a column flex, `.sv-chat` is `flex: 1` | `src/renderer/src/overview/SessionView.tsx`, `overview.css:171-210` | The panel is a sibling of `.sv-chat` inside a new row flex wrapper |
| `electron.shell` is imported only in `src/main/index.ts` (for `openExternal`) | | `files.open`/`reveal` get `shell` injected so tests launch nothing |
| CSP is `default-src 'self'; style-src 'self' 'unsafe-inline'` | `src/renderer/index.html` | Image previews need `img-src 'self' data:` |

## Behaviour

### Panel (17b)

- Opens with a header button ("Panel", right of Done) and Cmd+\; closes the same way. Open state and width are app-wide, remembered in
  `localStorage` under `claunes.panel` as `{ open: boolean; width: number }` through a pure module `src/renderer/src/panel/panelState.ts`
  (`parsePanelState(raw: string | null)`, `clampPanelWidth(n)`: default closed, 340 px, min 260, max 640), mirroring `shell/sidebarWidth.ts`.
- Draggable left edge: copy the pointer code of `shell/Layout.tsx` (`startResize`, `document.body.classList.add('resizing')`).
- Two tabs, remembered in the same state object as `tab: 'overview' | 'files'`: **Overview** = sections Environment, Context, Connectors,
  Tasks (each a `<details open>`; collapsed state not remembered), **Files** = tree or preview.
- Narrow rule: a `ResizeObserver` on `.session-view` measures its width `W`. The panel is rendered only when `open && W >= 420 + width + 6`.
  The remembered `open` is not changed by this rule.
- Nothing is fetched while the panel is not rendered. Only the viewed session's panel exists (one `SessionView` at a time), so there is
  nothing to throttle across sessions.

### Environment (17b)

Rows: folder (basename, full path as `title`, button "Reveal" → `files.reveal(sessionId, projectPath)`), branch (hidden when `null`),
profile name and account label (both already props of `SessionView`; no IPC). Branch via `panel.environment(id)`:

- `src/main/files/git.ts`: `readBranch(projectPath, fs): string | null`, pure over an injected `{ readFile(path): string | undefined }`.
  Read `<project>/.git`. If it is a directory, read `<project>/.git/HEAD`; if it is a file starting with `gitdir: `, read `<that path>/HEAD`
  (relative to the project when relative). `ref: refs/heads/<name>` → `<name>`; a 40- or 64-hex line → first 7 chars + ` (detached)`;
  anything else or missing → `null`. **No `git` process**: a repo's own config can make git run programs.
- Re-read when the Overview tab is shown and after every `turn_result` event.

### Files tab (17b)

**Tree:** `files.list(sessionId, dir)` returns the direct children of `dir`, folders first then by name (`localeCompare`, case-insensitive).
Root = the session's `projectPath`. `.git` is omitted; dotfiles and ignored files are shown. More than 5,000 entries → the first 5,000 and
a trailing row "n more not shown" (the renderer shows it when `entries.length === 5000`; main returns at most 5,000 plus `truncated: true`).
`kind: 'link'` rows: a symlink; its target decides what expanding or previewing does (the boundary check runs on the real path).
`locked: true` rows (P4) render greyed with a lock and do nothing on click. Expanding a folder calls `list` for it; Refresh (button in
the tab header) and every `turn_result` event re-list the expanded folders. Expansion state lives in component state only.

**Preview:** clicking a file replaces the tree with: a Back button, the path (relative to the project when inside it, otherwise the
absolute path and a label "outside project"), buttons **Open** and **Reveal**, then the content. `files.read(sessionId, path)` returns:

| `FilePreview.kind` | When (decided in main with `attachmentKinds.ts`) | Renderer |
|---|---|---|
| `text` | `detectKind` says text/code, or the first 8 KB pass `looksLikeText` | `<pre>` with one `<span class="ln" id="L<n>">` per line, highlight.js by extension (`highlight.js` is a dependency; use `hljs.highlight(text, { language })` when `hljs.getLanguage(ext)` exists, else plain). Markdown (`.md`, `.markdown`) renders with `chat/Markdown.tsx` and a "Source" toggle. Over 1 MB: the first 1 MB cut at a line end and `truncated: true` → banner "Truncated; open externally to see it all" |
| `image` | `imageMediaType(head)` matches (png, jpeg, gif, webp) or `.svg` whose head is text; ≤ 10 MB | `<img src={dataUrl}>` (needs the CSP change) |
| `none` | `reason: 'binary'` (not text, not image; includes PDF via `isPdfBytes`), `'too_large'` (image > 10 MB), `'missing'` (ENOENT or not a regular file) | name, size, reason text, Open and Reveal still shown (not for `missing`) |

- `:line` from a chat path: after render, `document.getElementById('L<n>')?.scrollIntoView({ block: 'center' })` and class `hl` on it.
- Live reload: `files.watch(sessionId, path)` starts the single app-wide watcher (`fs.watch` on the file, debounced 300 ms); main emits
  `files:changed { path, deleted }`; the renderer re-calls `files.read` on `deleted: false` (keeping `scrollTop`), shows "File no longer
  exists" on `deleted: true`. Leaving the preview or the session calls `files.watch(sessionId, null)`. A new `watch` closes the previous one.
- A preview adds nothing to Claude's context; its content is never logged (`log()` never gets file text).

### Paths in the chat (17b)

All path logic is one pure module **`src/shared/chatPaths.ts`**, used by the renderer (clicks) and by main (the P2 grant), tested once:

```ts
export interface PathRef { path: string; line: number | null }
/** Read/Edit/Write/MultiEdit → input.file_path; NotebookEdit → input.notebook_path; else null. */
export function pathFromToolInput(name: string, input: Record<string, unknown>): string | null
/**
 * A path-like string: starts with `/`, `~/`, `./` or `../`, or is relative with at least one `/`; no whitespace or backtick;
 * ≤ 512 chars; optional `:<digits>` suffix. `http(s)://`, `mailto:` etc. are never paths (test `isExternalHref` first).
 */
export function parsePathRef(text: string): PathRef | null
/** `~/` → home, relative → projectPath; returns an absolute, normalized path. */
export function resolvePathRef(ref: PathRef, projectPath: string, home: string): string
/** Candidates from one event: tool_use inputs via pathFromToolInput, plus `code` spans and `](...)` link targets of assistant text blocks. */
export function mentionedPaths(event: ChatEvent): string[]
```

Renderer hook points (allowed edits):

- `src/renderer/src/chat/openPath.tsx`: `OpenPathContext = createContext<((ref: PathRef) => void) | null>(null)`. `ChatPane` gets an optional
  prop `onOpenPath` and provides it; fixtures and archive replay pass nothing, so nothing is clickable there.
- `ToolCard.tsx`: when the context is set and `pathFromToolInput(block.name, block.input)` is not null, the `.tool-summary` span becomes a
  `<button class="tool-path">` that calls it (`stopPropagation`, so the card does not toggle).
- `Markdown.tsx`: add a `code` component: inline (`!className` and no newline in the text) and `parsePathRef(text)` not null and context set →
  `<code class="md-path" role="button">`; otherwise the default. In the `a` override: a non-external `href` with `parsePathRef(href)` → clickable
  path instead of inert.
- `SessionView` passes `onOpenPath={(ref) => { set panel open; set tab 'files'; set preview ref }}`. The renderer sends the **unresolved**
  `ref.path` (`~/x`, `./x`, `src/a.ts`, `/abs`) to `files.read`/`open`/`reveal`/`watch`; main resolves it with
  `resolvePathRef(ref, summary.projectPath, os.homedir())` before the boundary check. The renderer never needs the home dir. `FilePreview.path`
  is the resolved absolute path, and the preview header shows it relative to the project when inside.

### Context (17c)

- Source: `run.getContextUsage({ detail: 'summary' })` (SDK-FACTS: answers locally; P-1 verifies what `summary` fills). Never `'full'`.
- Mapping (`src/main/sessions/panelInfo.ts`, pure `toContextUsageView(response, at)`): `percentage`, `totalTokens`, `maxTokens: rawMaxTokens`,
  `untilAutoCompact = isAutoCompactEnabled && autoCompactThreshold !== undefined ? max(0, autoCompactThreshold - totalTokens) : null`,
  `categories` with `id ?? null`, `name`, `tokens`, `kind` (zero-token rows dropped), `mcpTools` grouped by `serverName` (count, summed tokens),
  `memoryFiles` as-is. Classify on `kind`, match on `id`, never on `name`. The response's `color` and `gridRows` are ignored.
- Renderer (`panel/overview/Context.tsx`): header `"<percentage>% used"` and `formatTokens(total) / formatTokens(max)`; a stacked bar of the
  `used` and `buffer` rows in order, `free` as the remainder, `deferred` rows excluded from the bar and listed below a divider with "—" as share.
  Colors from a table by `id` in `panel/overview/contextColors.ts` (unknown id → neutral grey). Over the limit (`totalTokens > maxTokens`): bar
  full, warning color, text "over the window by n". Footer "n until auto-compact" when `untilAutoCompact !== null`. Two expanders: MCP tools
  per server, Memory files. `formatTokens(n)`: `< 1000` → `n`; `< 1e6` → one decimal + `k` (`12.6k`); else one decimal + `M` (`1M` when integer).
- Refresh triggers (renderer calls `panel.context(id)`): the panel becomes rendered with the Overview tab, the Overview tab is selected, a
  `turn_result` event arrives, a `compacted` event arrives. `compacted` is a new `ChatEvent` `{ type: 'compacted'; preTokens; postTokens | null; at }`
  (add to `contracts.ts`; `translate.ts` maps `system/compact_boundary` to it; the chat shows a thin divider "Context compacted"). While a turn runs
  the last numbers stay on screen, marked "as of <time>".
- Main: per session keep `lastContext: ContextUsageView | null`. `panel.context(id)`: if `run` is null → `lastContext` (with `live: false`) or
  `null`; else call the SDK with a 10 s timeout; success → store and return with `live: true`; failure → `lastContext` with `live: false`, logged
  at debug. The renderer shows `null` as "Starts with the first message" and `live: false` as "as of <time>".

### Connectors (17c)

- Source: `run.mcpServerStatus()`. Mapping in `panelInfo.ts`: `toConnectorView(status)` copies `name`, `status → state`, `source ?? null`,
  `tools?.map(t => t.name) ?? []`, `error ?? null`. **`config` is dropped** (it can hold env values and headers); a test serializes the result of
  a fixture with a secret in `config.env` and `config.headers` and asserts the string does not contain it.
- Rows sorted: `needs-auth`, `failed`, `pending`, `connected`, `disabled`, then by name; after 5 rows a "Show more" link. A row expands to its
  tools and error text.
- Actions: **Reconnect** on `failed` and `needs-auth` → `panel.reconnect(id, name)` → `run.reconnectMcpServer(name)`; errors go to the row.
  A `needs-auth` row also shows the hint P-4 decides. Slice 19a P-3 found that the old default ("Authenticate this server in a terminal with `claude mcp` for this
  account, then Reconnect") **does not work** for a server that only arrives through `--mcp-config` (every server of `~/.claude` and of a profile): `claude mcp login <name>` needs a pty and knows only
  servers registered in that account's `.claude.json` (see `docs/SDK-FACTS.md`, "Account extensions (slice 19a)"). Decided on waldo's delegation (session of 2026-11-05/06): slice 19b ships
  **without** an Authenticate button for OAuth-only servers; Authenticate is a follow-up after waldo's manual check M1 of 19a. So the row says: "This server asks for a login. Claunes cannot log in to it yet.", plus,
  for a server added to an account (19b), the terminal hint with the exact commands (`claude mcp add-json <name> '<json>' --scope user`, then `claude mcp login <name>`, both with `CLAUDE_CONFIG_DIR=<account dir>`).
  For a server of `~/.claude` or of a profile there is no working command, and the hint says so (Reconnect stays). No enable/disable switch unless P-3 says it is session-only (then `panel.setConnectorEnabled`).
- Refresh: with Context, plus after every action; while any row is `pending` and the section is visible, poll every 5 s, at most 12 times.
- `run === null`: rows from the session's profile `mcpServerNames` and, once slice 19b has landed, the servers added to the session's account
  (`<CLAUNES_HOME>/accounts/<id>/mcp-servers.json`, source `'this account'`), with `state: 'not_started'` (profile gone → the account's servers only).

### Tasks (17c)

- Source: `system` messages `task_started`, `task_progress`, `task_updated`, `task_notification`, `background_tasks_changed`. Handled by
  `src/main/sessions/tasks.ts`: `class TaskTracker { apply(message): boolean /* changed */; list(): TaskView[]; endAll(): void }`, one per
  `LiveSession`, called from `handleMessage` before `translate` (translate keeps ignoring them).
- Merge rules (`task_id` is the key; `run_id` when present: a frame whose `run_id` sorts before the stored one is dropped; a later one replaces):

| Message | Effect |
|---|---|
| `task_started` | upsert `{ id, description, state: 'running', startedAt: now, endedAt: null, ambient: !!ambient }` |
| `task_progress` | update `description` when given; keep state |
| `task_updated` | `patch.description` → description; `patch.status` `completed`/`failed`/`killed` → `completed`/`failed`/`stopped` with `endedAt`; `running`/`pending`/`paused` → `running` |
| `task_notification` | `status` → same mapping, `endedAt: now` |
| `background_tasks_changed` | replace semantics for **running** tasks: any running task not in `tasks[]` becomes `completed`; listed ones not known yet are upserted as running |
| run ends (`pump` exit, `closeRun`) | `endAll()`: running → `ended_with_session` |

- `ambient: true` tasks are kept but not sent. At most 100 finished tasks kept (oldest dropped). Not persisted; a rehydrated session starts empty.
- Emission: `session:tasks { sessionId, tasks }` at most every 500 ms per session (trailing: a change during the wait sends once after it).
  `panel.tasks(id)` returns the current list for a renderer that opens the panel late.
- Renderer (`panel/overview/Tasks.tsx`): running rows first (description, elapsed from `startedAt`, **Stop** → `panel.stopTask(id, taskId)` →
  `run.stopTask`), then a collapsed "n finished" group, newest first. Section title **Tasks** (not "Background tasks": foreground subagents show too;
  P-5 confirms).

## Proposed decisions (number them at release)

| Id | Decision | Why |
|---|---|---|
| P1 | The viewer is read-only: preview, Open in the default app, Reveal in Finder. No editing; Claunes writes nothing into project folders. | waldo, 2026-11-05. |
| P2 | Reach: the tree shows the project only. `files.read`, `open`, `reveal` and `watch` accept a path when its **real path** (after `fs.realpath`) is inside the project's real path, or is in the session's grant list = `mentionedPaths()` over `manager.events(id)` resolved with `resolvePathRef`. Anything else is refused with "not part of this session". | waldo chose "project + chat paths". Main validates; the renderer can never read an arbitrary file. A rehydrated session has no events, so no outside grants: consistent with the chat showing none. |
| P3 | Open refuses what runs when opened: a file with any execute bit, or one of `.app .command .tool .terminal .sh .zsh .bash .pkg .mpkg .dmg .scpt .workflow .webloc .inetloc .fileloc .jar .url`; those keep Reveal only (`FilePreview.openable: false`, with `openRefusedReason`). | Chat text is model output and may repeat a web page; a click on a path must never launch a program. Decided by Claude, reversible. |
| P4 | Always refused, also inside a project and in the tree (`locked: true`): every account `configDir`, `~/.claunes/accounts`, `~/.clauth`, `~/.claude/.credentials.json`, any file named `.credentials.json`, `~/.ssh`, `~/Library/Keychains`. A project `.env` stays viewable. | The non-negotiable token rule outranks P2. `.env` is the user's own project and never leaves the window; waldo may tighten this. |
| P5 | Files are read with Node `fs` in main, never `Query.readFile`. | `readFile` needs a live process and returns `null` on denial; the panel must work on empty and rehydrated sessions. |
| P6 | Cmd+\ toggles the panel, added to decision 26's set. | Verified free in `shortcuts.ts`. |
| P7 | Panel data stays in memory (per app run); nothing about it goes into SQLite or a config dir. | Cheap to ask again. |
| P8 | `compact_boundary` becomes a chat event `compacted` and a thin divider in the chat. | The panel needs the trigger anyway; the chat should say why history looks shorter. |

## Slice 17a: probes

Scripts under `scripts/probe-panel-*.ts`, run like `scripts/probe-setup-options.ts` (fixture config dir, scratch HOME, `pathToClaudeCodeExecutable`
= the bundled binary). "manual" = waldo runs it with a logged-in `Test-*` account. Results go to `docs/SDK-FACTS.md` under "Observed in slice 17a".
Stop and report to waldo when P-1, P-3 or P-4 changes the behaviour above.

| Id | Question | How | Consequence |
|---|---|---|---|
| P-1 | What does `getContextUsage({ detail: 'summary' })` hold **before any turn** (fixture, no login), **after a turn** and **during a turn** (manual)? Are `categories[].id` and tokens filled in `summary`, and does the call reject mid-turn? | `probe-panel-context.ts` | Empty categories in `summary` → ask waldo before using `full`. Rejects mid-turn → the "failure returns last snapshot" rule covers it; record the error text. |
| P-2 | Do `mcpServerStatus()`, `reconnectMcpServer()` and `stopTask()` answer while a turn runs? (manual) | same script, flag `--during-turn` | If they block until the turn ends: queue the action and show "after this turn". |
| P-3 | Is `toggleMcpServer(name, false)` session-only, or written to the account's `.claude.json`/settings? Does it survive a resume? | fixture dir, hash `.claude.json` and `settings.json` before/after | Session-only → add the switch. Written → no switch; report. |
| P-4 | Is there a supported way to log in to a `needs-auth` server from the SDK? Read `SDKAuthStatusMessage`, `SDKElicitationCompleteMessage`, `Options.onElicitation` and the `url` elicitation mode in `sdk.d.ts`, and `claude mcp --help`. `Query`'s public methods (sdk.d.ts 2974-3367) have no auth call. Manual: one real login by waldo if a route exists. | reading + `probe-panel-mcp.ts` with a fixture `http` server that answers 401 | Route exists → an "Authenticate" follow-up spec. None → keep the hint. 19a P-3 (CLI side, answered): `claude mcp login <name> [--no-browser]` is the route; it needs a pty, and the server must be in the account's `.claude.json`; read the SDK side here. |
| P-5 | Exact order and fields of task events for a background Bash (`sleep 2 &` style) and a subagent (manual) | `probe-panel-tasks.ts` logs every `system` message with a `task_id` | Confirms the merge table; decides whether foreground subagents appear. |

## Files

**17b owns:** `src/main/files/**` (`boundary.ts`, `preview.ts`, `git.ts`, `open.ts`, `watcher.ts`, `service.ts`), `src/main/ipc/files.ts`,
`src/shared/chatPaths.ts`, `src/renderer/src/panel/**` except `panel/overview/{Context,Connectors,Tasks}*`, `src/renderer/src/chat/openPath.tsx`,
`tests/files*.test.ts`, `tests/chatPaths*.test.ts`, `tests/panel*.test.ts`.

**17c owns:** `src/main/sessions/panelInfo.ts`, `src/main/sessions/tasks.ts`, `src/main/ipc/panel.ts`, `src/renderer/src/panel/overview/{Context,Connectors,Tasks}*`,
`panel/overview/contextColors.ts`, `tests/panelInfo*.test.ts`, `tests/tasks*.test.ts`.

**Allowed edits elsewhere (one concern each):**

- `src/shared/contracts.ts` add only; `src/shared/ipc.ts`: `'files'`, `'panel'` in `API_GROUPS`; `src/main/ipc/index.ts`: one import and one call each.
- `src/renderer/src/overview/SessionView.tsx`: the row wrapper, the panel element, the header button, `onOpenPath`. `overview.css`: the row wrapper.
- `src/renderer/src/overview/shortcuts.ts` (+ its test): the `panel` action; the key handler that dispatches `ShortcutAction` (find it with
  `grep -rn matchShortcut src/renderer/src`) gets one case.
- `src/renderer/src/chat/`: `ChatPane` (prop + provider), `ToolCard` (summary button), `Markdown` (`code` and `a`), `chat.css` (`.tool-path`, `.md-path`).
- `src/renderer/index.html`: `img-src 'self' data:` only.
- 17c: `src/main/sessions/sdkClient.ts` (+ `realSdkClient`), `manager.ts` (task tracker call, `panel*` delegates, `lastContext`, `compact_boundary`),
  `translate.ts` (`compacted`), `tests/fakes/fakeSdk.ts`, `src/main/sessions/devFakeSdk.ts` (a scripted usage, two connectors, a task).

## Interfaces (add to `contracts.ts`)

```ts
export interface FileEntry { name: string; path: string; kind: 'file' | 'dir' | 'link'; size: number | null; locked: boolean }
export interface FileListing { entries: FileEntry[]; truncated: boolean }
interface PreviewBase { path: string; size: number | null; outsideProject: boolean; openable: boolean; openRefusedReason: string | null }
export type FilePreview =
  | (PreviewBase & { kind: 'text'; text: string; truncated: boolean; language: string | null })
  | (PreviewBase & { kind: 'image'; dataUrl: string })
  | (PreviewBase & { kind: 'none'; reason: 'binary' | 'too_large' | 'missing' })
export interface SessionEnvironment { projectPath: string; branch: string | null }
export interface ContextUsageView {
  percentage: number; totalTokens: number; maxTokens: number; untilAutoCompact: number | null
  categories: { id: string | null; name: string; tokens: number; kind: 'used' | 'free' | 'buffer' | 'deferred' }[]
  mcpTools: { serverName: string; count: number; tokens: number }[]
  memoryFiles: { path: string; type: string; tokens: number }[]
  at: IsoDate; live: boolean
}
export interface ConnectorView {
  name: string; state: 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled' | 'not_started'
  source: string | null; tools: string[]; error: string | null
}
export interface TaskView {
  id: string; description: string; state: 'running' | 'completed' | 'failed' | 'stopped' | 'ended_with_session'
  startedAt: IsoDate; endedAt: IsoDate | null
}
// ChatEvent, add: | { type: 'compacted'; preTokens: number; postTokens: number | null; at: IsoDate }

// ClaunesApi — main validates every argument (strings, lengths) and resolves the session first; unknown session → throw.
files: {
  list(sessionId: SessionId, dir: string): Promise<FileListing>
  read(sessionId: SessionId, path: string): Promise<FilePreview>
  open(sessionId: SessionId, path: string): Promise<void>      // P2, P3, P4
  reveal(sessionId: SessionId, path: string): Promise<void>    // P2, P4
  watch(sessionId: SessionId, path: string | null): Promise<void>
}
panel: {
  environment(id: SessionId): Promise<SessionEnvironment>
  context(id: SessionId): Promise<ContextUsageView | null>
  connectors(id: SessionId): Promise<ConnectorView[]>
  reconnect(id: SessionId, name: string): Promise<void>
  tasks(id: SessionId): Promise<TaskView[]>
  stopTask(id: SessionId, taskId: string): Promise<void>
}
// ClaunesEvents
'files:changed': { path: string; deleted: boolean }
'session:tasks': { sessionId: SessionId; tasks: TaskView[] }
```

Main structure for 17b: `createFilesService({ manager, accounts, home, shell, fs, watch })` in `src/main/files/service.ts`, everything injected so
tests pass temp dirs and a recording `shell`; `ipc/files.ts` wires the real ones. `boundary.ts` exports the pure core:
`classifyPath(realPath, { projectReal, grants, refusedRoots }): 'project' | 'granted' | 'refused' | 'outside'` plus `isOpenable(stat, name)` (P3).

`SdkQueryHandle` (17c) gains, with the same names as the SDK: `getContextUsage(opts)`, `mcpServerStatus()`, `reconnectMcpServer(name)`,
`stopTask(taskId)`; `toggleMcpServer` only after P-3. `FakeRun` gets fields `contextUsage` (what `getContextUsage` answers, `null` → reject),
`mcpStatuses`, and pushes `reconnectMcpServer:<name>` / `stopTask:<id>` into `calls`.

## SDK facts this builds on (SDK 0.3.318; re-verify line numbers when it changes)

`sdk.d.ts`: `getContextUsage` 3150, `SDKControlGetContextUsageResponse` 4099 (`categories[].id/kind`, `totalTokens`, `rawMaxTokens`, `mcpTools`,
`memoryFiles`, `autoCompactThreshold?`, `isAutoCompactEnabled`); `mcpServerStatus` 3139, `McpServerStatus` 1294 (`config?` holds secrets);
`reconnectMcpServer` 3278; `toggleMcpServer` 3286; `stopTask` 3344; `readFile` 3192 (not used, P5); `SDKBackgroundTasksChangedMessage` 3840
(replace semantics); `SDKCompactBoundaryMessage` 3885; `SDKTaskNotificationMessage` 6401; `SDKTaskProgressMessage` 6437; `SDKTaskStartedMessage`
6466 (`ambient`, `skip_transcript`, `is_backgrounded`); `SDKTaskUpdatedMessage` 6511 (`patch.status`).

## Tests (Red first; README rule 1)

**17b (temp dirs, injected fs/shell, no Electron):**

- `chatPaths`: `pathFromToolInput` for the five tools and a non-path tool; `parsePathRef` accepts `/a/b`, `~/x`, `./x`, `src/a.ts:12`, rejects
  `https://…`, `a b`, `foo`, 513 chars; `resolvePathRef` for `~/`, relative, `..`; `mentionedPaths` on a fixture assistant text with code spans and a link.
- `boundary`: inside; outside and not granted; outside and granted; `..` escape; a symlink inside the project pointing out; a symlink to a refused root;
  a refused root inside the project (P4) ⇒ `locked` in `list` and refused in `read`.
- `git`: branch, detached, worktree `gitdir:` file, no repo, unreadable HEAD.
- `preview`: text, 1 MB cut at a line end, NUL ⇒ binary, PDF ⇒ binary, png ⇒ image, 11 MB png ⇒ `too_large`, missing, markdown gets `language: 'markdown'`.
- `open`: `.command`, exec bit, and a plain `.txt` with a recording `shell` — nothing else is called; `reveal` on a refused path throws.
- `watcher`: a change emits once within the debounce, delete emits `deleted: true`, a second `watch` closes the first.
- `panelState`: parse/clamp defaults; the narrow rule as a pure function `panelVisible(open, width, containerWidth)`.
- `shortcuts`: Cmd+\ → `panel`, Cmd+Shift+\ → null.

**17c (fake SDK):**

- `toContextUsageView`: deferred kept with its kind, zero rows dropped, unknown `id` kept, no threshold ⇒ `null`, over the limit.
- `toConnectorView` drops `config` (secret-string assertion); sort order.
- `TaskTracker`: every row of the merge table, late `run_id` dropped, ambient hidden, cap 100, `endAll`.
- Manager: `panel.context` with `run === null` makes no SDK call and returns the last snapshot; a rejecting `getContextUsage` returns `live: false`;
  `session:tasks` emits at most once per 500 ms (fake timers); `compact_boundary` ⇒ `compacted` event.
- One deliberate mutation per slice, named in the commit body.

## Smoke

Scratch `CLAUNES_HOME`, `--user-data-dir` in scratch (decision 67), a `Test-*` profile, `CLAUNES_FAKE_SDK=1`.

- **17b:** open the panel (button and Cmd+\), browse a fixture project with a `.git` dir, a `node_modules`-sized folder (> 5,000 entries), a `.command`
  file and a symlink to `~/.ssh`; preview `.ts`, `.md` (toggle Source), `.png`; edit the `.ts` from a terminal and see it reload; click the path on a
  fake Read card and an inline-code path in a fake assistant message; confirm Open is refused on `.command` and the `~/.ssh` link is locked. Open itself
  on a `.txt` is a manual check for waldo.
- **17c:** the dev fake emits a usage, two connectors (one `failed`) and two tasks; Reconnect and Stop reach the fake (`calls`); the "Context compacted"
  divider shows after a scripted `compact_boundary`. Real numbers and a real `needs-auth` row need a logged-in account: manual, listed in the final report.

## Done when

README rules per slice, `STATUS.md` rows 17a/17b/17c. 17a's report lists each probe's answer and the spec lines it changes, and stops for waldo when
P-1, P-3 or P-4 changes behaviour. 17c's final report lists the manual checks and, if P-4 found a route, the Authenticate follow-up.
