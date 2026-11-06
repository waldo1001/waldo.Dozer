---
slice: 17
title: Right panel (environment, files, context, connectors, tasks)
parts: 17a, 17b, 17c
depends: 14c
owns.17a: scripts/probe-panel-*.ts
edits.17a: docs/SDK-FACTS.md
owns.17b: src/main/files/**, src/main/ipc/files.ts, src/shared/chatPaths.ts, src/renderer/src/panel/**, src/renderer/src/chat/openPath.tsx, tests/files*.test.ts, tests/chatPaths*.test.ts, tests/panel*.test.ts
edits.17b: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/renderer/src/overview/SessionView.tsx, src/renderer/src/chat/ChatPane.tsx, src/renderer/src/chat/ToolCard.tsx, src/renderer/src/chat/Markdown.tsx, src/renderer/src/chat/chat.css, src/renderer/index.html
owns.17c: src/main/sessions/panelInfo.ts, src/main/sessions/tasks.ts, src/main/ipc/panel.ts, src/renderer/src/panel/overview/Context*, src/renderer/src/panel/overview/Connectors*, src/renderer/src/panel/overview/Tasks*, src/renderer/src/panel/overview/contextColors.ts, src/renderer/src/chat/toolJump.ts, tests/panelInfo*.test.ts, tests/tasks*.test.ts
edits.17c: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/main/sessions/sdkClient.ts, src/main/sessions/manager.ts, src/main/sessions/translate.ts, tests/fakes/fakeSdk.ts, src/main/sessions/devFakeSdk.ts, src/main/sessions/fakeMessages.ts, src/renderer/src/chat/model.ts, src/renderer/src/chat/ChatPane.tsx, src/renderer/src/chat/MessageList.tsx, src/renderer/src/chat/ToolCard.tsx, src/renderer/src/chat/chat.css, src/renderer/src/overview/SessionView.tsx, src/renderer/src/panel/overview/OverviewTab.tsx
---
# Slice 17: Right panel (environment, files, context, connectors, tasks)

**Released by waldo 2026-11-06, every P as recommended (decisions 133-155).** Numbering: P1-P5 are 133-137, P6 is decision 100 (P2), P7-P24 are 138-155. Before each part starts, re-run the "Verified against the code" list if the code moved (it was checked at commit
`6d7c4cc`, 2026-11-06; other sessions keep changing the code).

**Landed already, not part of this slice:** the panel frame from slice 24b under decision 100 (P1, P2): the Panel button, Cmd+\, `claunes.panel`, the widths, the narrow rule, the resizer and the Terminal tab. Slice 21b made `SessionView` mountable twice: the narrow rule measures the pane, `shortcutsActive` gates Cmd+\, and open and width are one state shared by both panes. 17b adds its tabs to that frame.

Later wave. Three slices, in order: **17a** probes, **17b** panel, environment and files, **17c** context, connectors and tasks.
Depends on 14c, Spaces (77, 78), attachments (79). Decisions: 5, 6, 26, 43, 44, 45, 62, 63, 65, 79, 100, 101, 109, 113, 133-155.

## Goal

A panel on the right of a live session, modelled on Claude Desktop's: folder, branch, profile and account; a file tree of the
project with a read-only preview (also opened from a path in the chat) and "Open" in the file's own app; what fills the context;
the state of the MCP connectors; the tasks a turn runs, subagents nested as a tree, each row a way to its tool card in the chat.

**Out of scope:** editing files, a Compact button, Remote Control, the environment gear, the diff and browser tabs, changes to the Terminal tab's own view (`src/renderer/src/terminal/**`), an open state per pane (21b keeps it global), and any panel on a Done session (P19).
Also out, by name: the options `forwardSubagentText` and `agentProgressSummaries` (this slice sets neither, its probes included) and
loading subagent turns after a restart. Slice 34 does the first and the last (decisions 171-182); `agentProgressSummaries` stays off (decision 176). Also out: listing other
running Claunes sessions in the panel (waldo has not decided that).
The panel exists only on the `session` route (`SessionRoute` → `SessionView`), never on history or archive replays.

## Verified against the code (re-run at release)

| Claim | Where | Consequence |
|---|---|---|
| Cmd+\ is taken by the panel frame, in the panel host and gated by `shortcutsActive` | `panel/RightPanel.tsx:68-78`, `panel/panelState.ts:54-61`; `overview/shortcuts.ts` has no panel case | Decision 100 (P2). 17 touches neither `shortcuts.ts` nor its test |
| The frame has one tab: `PanelTab = 'terminal'`, and `parsePanelState` always answers `tab: 'terminal'` | `panel/panelState.ts:11,18,37`; `panel/RightPanel.tsx:114-118` | 17b widens the type and renders three tabs (P17) |
| `tests/panelState.test.ts` pins `tab: 'terminal'` as the default and maps `"tab":"files"` to `terminal` | `tests/panelState.test.ts:4,14-15` | 17b changes these lines; they do not stay as they are |
| `usePanel` broadcasts the whole state to the other pane, tab included | `panel/RightPanel.tsx:44-61` | 17b merges only `open` and `width` from a broadcast (P18) |
| Parents key `SessionView` by session, so its `usePanel` starts again on a session switch | `workspace/Pane.tsx:23`, `workspace/WorkspaceRoute.tsx:32` | A switched pane starts from the stored tab (P18) |
| The panel and its button exist only with `hasTerminal`: `origin === 'claunes'` and not `done`; a Done session opens in the same view | `overview/SessionView.tsx:43,158,199`; `workspace/WorkspaceRoute.tsx:14` | P19 keeps this gate |
| A Run that the narrow rule hides reports in `.sv-error` through `visibleIfOpened()` | `overview/SessionView.tsx:77-92`; `terminal/notice.ts` | A path click follows the same pattern (P20) |
| The shell lives in main and keeps running when `TerminalView` unmounts; a remount attaches again | `terminal/TerminalView.tsx:30-33,136,148-155` | The Terminal tab can unmount on a tab switch (P22) |
| `translate()` drops every `system` subtype except `init` | `src/main/sessions/translate.ts:31` | Task events need their own handler, called from `SessionManager.handleMessage` (`manager.ts:747`) before `translate` |
| `compact_boundary` appears nowhere in `src`; the frame is `compact_metadata.pre_tokens` and `post_tokens?` | `grep -rn compact_boundary src`: no hits; `sdk.d.ts:3885` | 17c adds the mapping |
| The reducer ignores unknown event types and renders by `item.kind` | `chat/model.ts:3-8,183`; `chat/MessageList.tsx:22` | The `compacted` divider needs a new `ChatItem` kind and a `case` in `ItemView` |
| History and replay keep only `user` and `assistant` lines | `archive/replay.ts:27,68` | The divider is live only; a restored session shows none |
| The `needs-auth` text for an account's server exists, and its comment says 17c reuses it | `accounts/extensions.ts:150-163` (`needsAuthHint(configDir, name)`) | Reuse it, do not copy the text. `Account.configDir` is in `contracts.ts:39` |
| A server added to an account is read with `listAccountServers(file)`, at `accountMcpFile(id)` | `mcp/accountServers.ts:161`; `platform/paths.ts:21`; decision 113 | Tells a row's source; 19b is landed |
| `McpServerStatus.source` is an optional free string | `sdk.d.ts:1294`, field at line 1330 | It cannot tell an account's server; use the account's file |
| Chat paths today: `toolSummary()` already returns `file_path` for Read/Edit/Write/MultiEdit and `notebook_path` for NotebookEdit; `ToolCard` shows it in `.tool-summary`; `Markdown.tsx` overrides `pre`, `a` and `img`, inline code is react-markdown's default | `src/shared/toolSummary.ts:28,30`, `chat/ToolCard.tsx:51`, `chat/Markdown.tsx:51-72` | Hook points are the summary span, the `a` override and a new `code` override |
| `AssistantMessage` is memoized with a custom comparator (`live`, `itemsEqual`) | `src/renderer/src/chat/AssistantMessage.tsx:46` | A new prop would be ignored by the comparator: pass the open-path callback and the tool jump through a React context, not props. Precedent for a context reaching through that memo: `RunScriptContext` provided at `ChatPane.tsx:51`, read at `Markdown.tsx:23` |
| File kind helpers exist: `looksLikeText`, `imageMediaType`, `isPdfBytes`, `detectKind`, `LIMITS` | `src/shared/attachmentKinds.ts:11,65,87,95,103` (decision 79) | Reuse for the preview; do not write a second sniffer |
| A grant-list pattern exists: `isGrantedPath` | `src/main/sessions/pickFiles.ts:14` (decision 79) | Same idea for P2 (chat-mentioned paths), separate list |
| IPC: `API_GROUPS` is a const list; `registerGroup(group, handlers)`; `emitEvent(windows, event, payload)` sends to all windows; `ipc/index.ts` has one `register*` call per group | `src/shared/ipc.ts:4`; `src/main/ipc/registry.ts:12,19`; `src/main/ipc/index.ts:15-24` | Add `'files'` and `'panel'` to `API_GROUPS`, two files under `ipc/`, two lines in `index.ts` |
| `events(id)` answers the log as it is now; `loadEvents(id)` first waits for slice 29's history; `list()` is public; `LiveSession.run` is `null` for empty and rehydrated sessions | `src/main/sessions/manager.ts:195,199,205,120,252` | The grant list uses `loadEvents` (P23); "no process" is `run === null` |
| `.sv-body` already holds `.sv-chat` and the panel side by side | `overview/SessionView.tsx:184-211`; `overview/overview.css:208,213` | No wrapper and no `overview.css` edit |
| `electron.shell` is imported only in `src/main/index.ts` (for `openExternal`); `terminal/instance.ts` imports only `BrowserWindow` | `src/main/index.ts:2`; `src/main/terminal/instance.ts:2` | `files.open`/`reveal` get `shell` injected so tests launch nothing |
| CSP is `default-src 'self'; style-src 'self' 'unsafe-inline'` | `src/renderer/index.html:5` | Image previews need `img-src 'self' data:` |
| Two panes never show the same session | `docs/slices/21-session-tabs.md` B6 (`reconcileLayout` R3) | One watcher per session is at most two and never clashes (P21) |

Tasks tree and jump, checked at commit `a6d5a63`, 2026-11-06, SDK 0.3.318 (`package.json` of the SDK):

| Claim | Where | Consequence |
|---|---|---|
| `task_started` has `tool_use_id?`, `subagent_type?`, `is_backgrounded?`, `spawn_depth?`, `parent_task_id?`, `task_type?`, `prompt?`, `ambient?` | `sdk.d.ts:6466` | Tree and join read from here. `prompt` is never kept or sent |
| `parent_task_id` covers "subagent, shell, monitor or workflow"; "treat an unknown id as no parent"; `spawn_depth` is "Not set on other tasks" | `sdk.d.ts:6484-6492` | Rule T1. `spawn_depth` cannot place a shell row, so the tree ignores it (P9) |
| `task_progress` always has `description` and `usage`; `tool_use_id?`, `subagent_type?`, `last_tool_name?`, `summary?` are optional; "Render it when present regardless of task type" | `sdk.d.ts:6437` | The old row "update `description` when given" was too narrow; see the merge table |
| `task_updated` has no `tool_use_id` and no `usage`; `patch.is_backgrounded` exists | `sdk.d.ts:6511` | Fills neither field |
| `task_notification` status is `completed`, `failed` or `stopped`; `usage?` and `tool_use_id?` optional; `summary` required | `sdk.d.ts:6401` | Merge table; P11 |
| `background_tasks_changed` lists only **background** tasks, its order against the bookends is unspecified, "a task that starts in the background joins the level before its task_started", entries have `subagent_type?`, `parent_task_id?`, `ambient?`, no `tool_use_id` | `sdk.d.ts:3838-3840`, entries from 3846 | **The old rule was wrong:** "any running task not in `tasks[]` becomes `completed`" would end every running foreground subagent at the first level message. Fixed by `inLevel` (P10). `task_started` must merge into a row the level created |
| `BackgroundTaskSummary` is a hook input field (`id`, `agent_type`; no `task_id`, no `tool_use_id`) | `sdk.d.ts:142`, `10117`, `10158` | Not a task message; not used |
| By default "only tool_use/tool_result blocks from subagents are emitted", with `parent_tool_use_id` set | `sdk.d.ts:1941-1946`; `translate.ts:27,73,88` | Nested Agent cards exist live without `forwardSubagentText`. `summary` of a `local_agent` task needs `agentProgressSummaries` (`sdk.d.ts:6458`), so in this slice only `mcp_task` rows show one |
| The reducer nests by `parentToolUseId`, at any depth, and falls back to the top level when the parent is unknown | `chat/model.ts:58-61`, registered at `131-133` | Depth-2 cards work if P-5(a) holds; `findToolPath` walks `tool.children` |
| `ToolCard` keeps `open` in local state and renders `children` only while open; a nested card is not in the DOM until its parent is open | `chat/ToolCard.tsx:41,55-73`; `AssistantMessage.tsx:25-34` | The jump opens every ancestor; a `querySelector` alone cannot find a nested card |
| `MessageList` scrolls to the bottom in a layout effect with no deps while `stuck.current`; `stuck` changes only in `onScroll` | `chat/MessageList.tsx:79-82,88-91` | A render during a jump would throw the view back to the bottom: the jump must clear `stuck` first |
| `SessionView` holds `events`, is keyed by session in its parents (`Pane.tsx:23`, `WorkspaceRoute.tsx:32`; it also does `setEvents([])` on id change), and mounts `ChatPane` (`key={id}`) and `RightPanel` as siblings in `.sv-body`; a Done session has no panel (`hasTerminal`) | `overview/SessionView.tsx:36,55,184-210,43` | The join is computed here and the jump is per `SessionView`; clear it on id change |
| Two panes are two `SessionView`s; the same session is never in both; a click in a pane focuses it | `docs/slices/21-session-tabs.md` B6 (`reconcileLayout` R3, `focusPane`); `workspace/layout.ts:72` | Per-pane state, no DOM ids |
| A rehydrated log holds the main transcript only, the latest 2,000 lines; nothing nests under an Agent card | Decision 101 (P4, P6); `docs/slices/29-session-history.md:122` | A row's card can be missing: T9 |
| Component tests render with `renderToStaticMarkup` under `environment: 'node'`, no jsdom in `package.json`; effects do not run | `vitest.config.mts:12`, `tests/chatRunButton.test.ts:2` | Jump logic stays in pure functions; effects are checked in the smoke |
| Neither option is set in the code | `grep -rn 'forwardSubagentText\|agentProgressSummaries' src scripts`: no hits at the time | This slice sets neither. Slice 34b sets `forwardSubagentText`, so the grep may hit once it lands; the tree and the jump read the same frames either way |

## Behaviour

### Panel (17b)

The frame is landed (button, Cmd+\, widths, resizer, narrow rule); 17b does not rebuild it. It changes these, and only on a session with `hasTerminal` (P19):

1. **Tabs (P17), `panelState.ts`.** `PanelTab = 'overview' | 'files' | 'terminal'`, tab row in that order with the labels `Overview`, `Files`, `Terminal`. `DEFAULT_PANEL_STATE.tab` is `'overview'`. `parsePanelState` keeps a valid stored tab, so a stored `terminal` stays; a missing or unknown one is `'overview'`.
2. **Tab per pane (P18).** Open and width stay global; `state.tab` belongs to the pane. New pure function in `panelState.ts`: `mergeBroadcast(own: PanelState, other: PanelState): PanelState` returns `{ ...own, open: other.open, width: other.width }`, and `usePanel`'s broadcast listener (`RightPanel.tsx:53-58`) uses it. Every tab change is saved to `claunes.panel`, so the last one chosen in any pane is what a newly mounted `SessionView` starts on. `PanelController` gains `setTab(tab: PanelTab): void` and `openFiles(): void` (open and tab `files`); `openTerminal` stays. In the other pane, a broadcast of `open: true` opens its panel on its own tab.
3. **Frame props, `RightPanel.tsx`.** `children` is replaced by `overview`, `files` and `terminal`, all `React.ReactNode`. Tab buttons call `setTab`, the active one has class `active` and `aria-selected`. `overview` and `terminal` render only while active. `files` always renders, in `<div className="panel-pane" hidden={tab !== 'files'}>` (P22). `panel.css`: `.panel-pane { height: 100%; } .panel-pane[hidden] { display: none; }`, and the other two get the same wrapper without `hidden`.
4. **`SessionView.tsx`.** Passes `overview={<OverviewTab .../>}`, `files={<FilesTab .../>}` and the `TerminalView` as today, as `terminal`.

- **Overview** = sections Environment, Context, Connectors, Tasks (each a `<details open>`; collapsed state not remembered). **Files** = tree or preview. 17b creates `src/renderer/src/panel/overview/OverviewTab.tsx`
  with the props `sessionId`, `projectPath`, `profileName`, `accountLabel` and the Environment section; 17c adds the other three sections and the prop `onJumpToTool` there. 17b creates `src/renderer/src/panel/files/FilesTab.tsx` with the props `sessionId`, `projectPath`, `active: boolean`, `target: { ref: PathRef; seq: number } | null`.
- **Files while hidden (P22).** Expanded folders and the open preview survive a tab switch. While `active` is false, `FilesTab` does no `files.list` or `files.read`, on `turn_result`, Refresh or `files:changed`; its watcher stays. When `active` becomes true it re-lists the expanded folders and re-reads the preview once. Closing the panel, the narrow rule hiding it or a session switch unmounts it: that state is gone, and the unmount calls `files.watch(sessionId, null)`.
- The Terminal tab unmounts on a tab switch and attaches again on return, as it does today when the panel closes (`TerminalView.tsx:30-33`); the shell keeps running.
- Nothing is fetched while the panel is not rendered. At most two panels exist, one per pane (slice 21b); each asks for its own session only and
  ignores `session:tasks` of any other `sessionId`.

### Environment (17b)

Rows: folder (basename, full path as `title`, button "Reveal" → `files.reveal(sessionId, projectPath)`), branch (hidden when `null`),
profile name and account label (`SessionView` has both as props, `profile?.name ?? 'Unknown profile'` and `account?.label ?? 'Unknown account'` as in its header; no IPC). Branch via `panel.environment(id)`:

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
- Live reload (P21): `files.watch(sessionId, path)` starts that session's one watcher (`fs.watch` on the file, debounced 300 ms); a new `watch` for the same session closes its previous one and leaves other sessions' watchers alone. Main emits
  `files:changed { sessionId, path, deleted }`; a `FilesTab` ignores another `sessionId`, and re-calls `files.read` on `deleted: false` (keeping `scrollTop`), shows "File no longer
  exists" on `deleted: true`. Leaving the preview or the session calls `files.watch(sessionId, null)`.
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
- `SessionView` passes `onOpenPath={hasTerminal ? openPath : undefined}` (P19: nothing is clickable on a Done session). `openPath(ref)`: `panel.openFiles()`; `setFilesTarget({ ref, seq: next })`; when `panel.visibleIfOpened()` is false, `setError('Widen the window to see the panel.')` (P20). `FilesTab` opens the preview when `target.seq` changes, also on mount, so the path opens once the window is wide enough. The renderer sends the **unresolved**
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
  (add to `contracts.ts`; `translate.ts` maps `system/compact_boundary` to it, `preTokens` from `compact_metadata.pre_tokens`, `postTokens` from `post_tokens ?? null`; `chat/model.ts` adds the item `{ kind: 'compacted'; at: string }` and a `case`; `ItemView` in `chat/MessageList.tsx` renders `<div className="compacted-divider">Context compacted</div>`, styled in `chat.css`). It is live only: history and replay keep only `user` and `assistant` lines (`archive/replay.ts:27`). While a turn runs
  the last numbers stay on screen, marked "as of <time>".
- Main: per session keep `lastContext: ContextUsageView | null`. `panel.context(id)`: if `run` is null → `lastContext` (with `live: false`) or
  `null`; else call the SDK with a 10 s timeout; success → store and return with `live: true`; failure → `lastContext` with `live: false`, logged
  at debug. The renderer shows `null` as "Starts with the first message" and `live: false` as "as of <time>".

### Connectors (17c)

- Source: `run.mcpServerStatus()`. Mapping in `panelInfo.ts`: `toConnectorView(status, accountServerNames: ReadonlySet<string>)` copies `name`, `status → state`, `source` = `'this account'` when the name is in `accountServerNames` (from `listAccountServers(accountMcpFile(accountId))`; an account's server wins a name clash, decision 113), else `status.source ?? null`,
  `tools?.map(t => t.name) ?? []`, `error ?? null`. **`config` is dropped** (it can hold env values and headers); a test serializes the result of
  a fixture with a secret in `config.env` and `config.headers` and asserts the string does not contain it.
- Rows sorted: `needs-auth`, `failed`, `pending`, `connected`, `disabled`, then by name; after 5 rows a "Show more" link. A row expands to its
  tools and error text.
- Actions: **Reconnect** on `failed` and `needs-auth` → `panel.reconnect(id, name)` → `run.reconnectMcpServer(name)`; errors go to the row.
  A `needs-auth` row also shows a hint, unless P-4 finds a route. Slice 19a P-3 found that `claude mcp login <name>` needs a pty and knows only
  servers registered in that account's `.claude.json` (see `docs/SDK-FACTS.md`, "Account extensions (slice 19a)"), so there is no Authenticate button (decisions 113, 114).
  A row with `source === 'this account'` shows `needsAuthHint(account.configDir, name)` (`accounts/extensions.ts:155`), all its fields, the text not copied. The choice is the pure `connectorHint(row: ConnectorView, configDir: string): NeedsAuthHint | string | null` in `panel/overview/ConnectorsModel.ts`, `null` for anything but `needs-auth`.
  Any other row shows the literal text (P24): `This server asks for a login. Claunes cannot log in to it yet. A server from ~/.claude or a profile has no working login command.` Reconnect stays on both. No enable/disable switch unless P-3 says it is session-only (then `panel.setConnectorEnabled`).
- Refresh: with Context, plus after every action; while any row is `pending` and the section is visible, poll every 5 s, at most 12 times.
- `run === null`: rows from the session's profile `mcpServerNames` and the servers added to the session's account
  (`listAccountServers(accountMcpFile(accountId))`, source `'this account'`), with `state: 'not_started'` (profile gone → the account's servers only).

### Tasks (17c)

- Source: `system` messages `task_started`, `task_progress`, `task_updated`, `task_notification`, `background_tasks_changed`. Handled by
  `src/main/sessions/tasks.ts`: `class TaskTracker { apply(message): boolean /* changed */; list(): TaskView[]; endAll(): void }`, one per
  `LiveSession`, called from `handleMessage` before `translate` (translate keeps ignoring them).
  The constructor takes `now: () => Date` (the manager passes its own `this.now`).
- Merge rules (`task_id` is the key; `run_id` when present: a frame whose `run_id` sorts before the stored one, by plain string comparison, is dropped). A frame
  with a later `run_id` is a new run: state `running`, `endedAt: null`, `usage`, `lastToolName` and `summary` cleared, `startedAt: now`, `parentTaskId` and `toolUseId`
  kept (a resumed subagent keeps its parent, `sdk.d.ts:6490`), then the row below applies. A frame without `run_id` counts as the current run.

| Message | Effect |
|---|---|
| `task_started` | Unknown id: upsert `{ id, description, state: 'running', startedAt: now, endedAt: null, ambient: !!ambient, inLevel: false, parentTaskId: parent_task_id ?? null, toolUseId: tool_use_id ?? null, subagentType: subagent_type ?? null, lastToolName: null, summary: null, usage: null }`. Known id, same run (the level may have created it first): overwrite `description` and `ambient`, set each of `parentTaskId`, `toolUseId`, `subagentType` when the frame has it; keep `state`, `startedAt`, `endedAt`, `inLevel`. `prompt` and `spawn_depth` are not stored |
| `task_progress` | `description` → description; `usage` → usage (replace); `tool_use_id`, `subagent_type`, `last_tool_name`, `summary` each set when present, an absent one keeps the stored value; keep state. Unknown id: upsert first as `task_started` would, `state: 'running'` (P16) |
| `task_updated` | `patch.description` → description; `patch.status` `completed`/`failed`/`killed` → `completed`/`failed`/`stopped` with `endedAt: now`; `running`/`pending`/`paused` → `running` with `endedAt: null`. Carries no `tool_use_id` and no `usage`, so neither changes. Unknown id: ignored, returns `false` (P16) |
| `task_notification` | `status` → same mapping, `endedAt: now`, also over a row the level already set to `completed`; `usage` → usage when present; `tool_use_id` set when present. Its `summary` is not used (P11). Unknown id: upsert first with `description: ''`, then this row (P16) |
| `background_tasks_changed` | Listed: unknown id → upsert as `task_started` would, `toolUseId: null`; known → `description`, `ambient` overwritten, `subagent_type` and `parent_task_id` set when present (an absent one keeps the stored value). Every listed task gets `inLevel: true`. Not listed: a **running** task with `inLevel: true` becomes `completed` with `endedAt: now` and `inLevel: false`. A task that never was in a level message is not touched: foreground subagents are not in this list (P10) |
| run ends (`pump` exit, `closeRun`) | `endAll()`: running → `ended_with_session`; `inLevel: false` on all (the level is per process, `sdk.d.ts:3838`) |

- `ambient: true` tasks are kept but not sent, so a child of an ambient task is a root (T1). At most 100 finished tasks kept, oldest `endedAt` dropped, so a child of a dropped task is a root too. Not persisted; a rehydrated session starts empty.
- `TaskTracker.list()` returns `TaskView[]` in insertion order; `inLevel` and `ambient` are internal and not in `TaskView`. `usage` is mapped to `{ totalTokens, toolUses, durationMs }`.
- Emission: `session:tasks { sessionId, tasks }` at most every 500 ms per session (trailing: a change during the wait sends once after it).
  `panel.tasks(id)` returns the current list for a renderer that opens the panel late.

**Tree (T1-T5).** `panel/overview/TasksModel.ts`, pure: `buildTaskTree(tasks: TaskView[]): TaskTree`. Main sends a flat list; only the renderer knows which rows are visible.

- **T1 Roots.** A task is a root when `parentTaskId` is `null`, is not the `id` of a task in `tasks`, equals its own `id`, or walking up from it revisits a task (a cycle; each task on the cycle is a root). Nothing else makes a root, and no task is ever dropped.
- **T2 `spawn_depth`:** not used (P9). Depth is the number of parent links from the root. Indent `min(depth, 6) * 14` px.
- **T3 Groups.** A root tree with at least one `running` task goes in `running`, sorted by root `startedAt` ascending, then `id`. All others go in `finished`, sorted by root `endedAt` descending (`null` last), then `id`. A finished child of a running tree stays in place under its parent; a running child keeps its finished parent's tree in `running`.
- **T4 Children** are sorted by `startedAt` ascending, then `id`, whatever their state. There is no per-row collapse (P12).
- **T5 Section.** Title **Tasks** (not "Background tasks": foreground subagents show too, if P-5 confirms). No tasks: the text `No tasks yet.` `running` rows first, then `<details>` (closed by default, not remembered) with summary `<finishedCount> finished`; `finishedCount` counts tasks, not trees.

**Row (T6, `TaskRow` in `panel/overview/TasksRow.tsx`, styles in `panel/overview/Tasks.css`).** `<div class="task-row" data-task-id={id}>` with:

- Main part: `<button class="task-row-main" data-tool-use-id={toolUseId}>` when `toolUseId !== null`; a plain `<div class="task-row-main">` when it is `null`. Inside, line 1 `.task-desc`: `description` (one line, ellipsis, full text as `title`; `(no description)` when empty) and, on the right, the time: running = elapsed since `startedAt`, re-rendered every 1,000 ms while any running row is shown; finished = `usage.durationMs`, else `endedAt - startedAt`. Both through `formatDuration` (`chat/format.ts:2`). Line 2 `.task-meta`, the present parts joined with ` · `: state text (`Failed`, `Stopped`, `Ended with session`; nothing for `running` and `completed`), `subagentType`, `last: <tool>` (`toolLabel(name)` in `TasksModel.ts`: `mcp__…` → `MCP`, as `ToolCard.tsx:50`), `<formatTokens(totalTokens)> tokens`, `1 tool` or `<n> tools`. No parts: no line. Line 3 `.task-summary`: `summary` when not null, one line, ellipsis, full text as `title`.
- **Stop** (running rows only), a sibling of the main part, never inside it: `panel.stopTask(id, taskId)` → `run.stopTask`. Stops that task only; Claunes does not cascade to its children, which show what the SDK reports (P12).
- `formatTokens` moves to `panel/overview/ContextFormat.ts` so `Tasks` and `Context` share it (rule under Context unchanged).

**Jump to the tool card (T7-T13).** A click on a row's main part goes to the row's card in the chat of the same pane.

- **T7 Join.** `TaskView.toolUseId` against `ToolBlock.id` (`chat/model.ts`), which is the `tool_use` block's `id`; P-5(c) must confirm they match.
- **T8 Path.** `findToolPath(items, toolUseId)` in `chat/toolJump.ts` returns the tool ids from the outermost ancestor down to the target, or `null`. Depth-first over `kind === 'assistant'` items, their `tool` blocks and those blocks' `children`. `SessionView.jumpToTool(toolUseId): boolean` calls it with `reduceEvents(events).items` at click time only, so no work happens per delta.
- **T9 No way there.**
  - `toolUseId === null` (`background_tasks_changed` has none, a `task_started` may lack it): the row is not a button, no hover, no tooltip. It becomes one if a later frame fills the id.
  - `findToolPath` is `null` (older than the 2,000 history lines of decision 101; a nested card from before a restart when slice 34a has not landed, or the history came from the archive copy, decision 180; a card not arrived yet): `jumpToTool` returns `false`, nothing in the chat moves, and the row shows `.task-note` with the text `Not in this chat.` for 4,000 ms. A later click tries again.
- **T10 Reaching a collapsed or nested card.** The request goes down by context, since the memoized `AssistantMessage` must not get a new prop, and so needs no edit. `SessionView` holds `toolJump: ToolJump | null` and passes it to `ChatPane` as a prop; `ChatPane` provides `ToolJumpContext`; replay and fixtures pass nothing, so the value is `null` and nothing changes. In `ToolCard`, with `role = jumpRole(jump, block.id)`:
  - `useState(role !== 'none')` for `open`, so a nested card mounted by its parent's opening is already open.
  - An effect on `[jump?.seq, role]`: `role !== 'none'` → `setOpen(true)`. An ancestor opens, its child mounts, and so on down. The target opens as well (P13).
  - An effect on `[jump?.seq, role]`: `role === 'target'` → `cardRef.current?.scrollIntoView({ block: 'start', inline: 'nearest' })`, `setFlash(true)`, `jump.onArrived()`. The target scrolls itself once it is mounted, so the order of the ancestors' commits does not matter, and `block: 'start'` holds while its body grows.
  - An effect on `[flash]`: when true, a 1,500 ms timer clears it (a separate effect: `onArrived` changes `jump`, which would cancel a timer in the effect above).
  - The root `div` gets `ref={cardRef}`, `data-tool-id={block.id}` and class `tool-jump` while `flash`. `chat.css`: `.chat .tool-card.tool-jump { outline: 2px solid var(--c-accent); outline-offset: 2px; }`.
  - Opening only sets the ordinary `open`, so the user can collapse the card again. A jump is cleared at arrival, so re-opening later does not re-trigger it.
  - `AssistantMessage`'s comparator stays as it is: context reaches `ToolCard` through the memo, like `RunScriptContext` reaches `Markdown`. `toolJump` changes only on a click, on arrival and at the timeout, never per delta, so all cards re-render at most then.
- **T11 `MessageList`.** `const jump = useContext(ToolJumpContext)` and, **before** the existing layout effect, `useLayoutEffect(() => { if (jump) stuck.current = false }, [jump])`. Without it the next render scrolls back to the bottom. `onScroll` restores `stuck` as today, so scrolling back down follows new output again.
- **T12 `SessionView`.** On click: `jumpSeq.current += 1`; `path = findToolPath(...)`; `null` → return `false`; else `setToolJump({ path, seq, onArrived: clear })`, and a 2,000 ms timer calls the same `clear` in case the target never mounts. `clear` is `setToolJump((cur) => (cur?.seq === seq ? null : cur))`. `useEffect(() => setToolJump(null), [id])`. `onJumpToTool={jumpToTool}` goes to `OverviewTab`, which passes it to `Tasks`.
- **T13 Two panes.** Everything is per `SessionView`: the state, the context and the card's own ref. There are no DOM ids and no `document.querySelector`, so a jump in one pane cannot touch the other (`data-tool-id` is for the smoke only; even the same id in both panes would be harmless). The click focuses its pane through 21b's `onPointerDownCapture`. The panel's open state and tab do not change. The panel exists only when the narrow rule shows it, so there is no jump without a visible panel.

## Decisions (numbers in the header above)

| Id | Decision | Why |
|---|---|---|
| P1 | The viewer is read-only: preview, Open in the default app, Reveal in Finder. No editing; Claunes writes nothing into project folders. | waldo, 2026-11-05. |
| P2 | Reach: the tree shows the project only. `files.read`, `open`, `reveal` and `watch` accept a path when its **real path** (after `fs.realpath`) is inside the project's real path, or is in the session's grant list = `mentionedPaths()` over `await manager.loadEvents(id)` resolved with `resolvePathRef`. Anything else is refused with "not part of this session". | waldo chose "project + chat paths". Main validates; the renderer can never read an arbitrary file. A restored session's grants follow P23. |
| P3 | Open refuses what runs when opened: a file with any execute bit, or one of `.app .command .tool .terminal .sh .zsh .bash .pkg .mpkg .dmg .scpt .workflow .webloc .inetloc .fileloc .jar .url .py .rb .pl .php`; those keep Reveal only (`FilePreview.openable: false`, with `openRefusedReason`). | Chat text is model output and may repeat a web page; a click on a path must never launch a program. waldo, 2026-11-06, as recommended: blocklist over an allowlist or no Open at all, knowing a type not on the list (`.html`, for example) still opens. Review round 2 (waldo, 2026-11-06, decision 238): `.py .rb .pl .php` joined the list; `.html` still opens; Finder aliases are not on the blocklist and were not tested. |
| P4 | Always refused, also inside a project and in the tree (`locked: true`): every account `configDir`, `~/.claunes/accounts`, `<CLAUNES_HOME>/accounts`, `<CLAUNES_HOME>/run` (decision 80's run files, with secrets), `~/.clauth`, `~/.claude/.credentials.json`, any file named `.credentials.json`, `~/.ssh`, `~/Library/Keychains`. A project `.env` stays viewable. | The non-negotiable token rule outranks P2. `.env` is the user's own project and never leaves the window. waldo, 2026-11-06, as recommended: `.env` stays viewable. Review round 2 (waldo, 2026-11-06, decision 238): `<CLAUNES_HOME>/run` added. A refusal compares by identity (device and inode of the path and each ancestor), with case- and Unicode-folded names; `/.vol` and `/System/Volumes/Data` are refused outright; when identity cannot be told, the path is refused. Residuals: identity sees a hard link only to a root that is itself a file (each account's `.credentials.json` is one); and Node has no `openat`, so a swap of a folder on the way is caught by a recheck after the open and after the read, not excluded. |
| P5 | Files are read with Node `fs` in main, never `Query.readFile`. | `readFile` needs a live process and returns `null` on denial; the panel must work on empty and rehydrated sessions. waldo, 2026-11-06, as recommended. |
| P6 | Cmd+\ toggles the panel. Already decided: decision 100 (P2), handled in the panel host, not in `shortcuts.ts`; landed in slice 24b. Nothing to build here. | Decided by waldo with decision 100. |
| P7 | Panel data stays in memory (per app run); nothing about it goes into SQLite or a config dir. | Cheap to ask again. waldo, 2026-11-06, as recommended. |
| P8 | `compact_boundary` becomes a chat event `compacted` and a thin divider in the chat. | The panel needs the trigger anyway; the chat should say why history looks shorter. waldo, 2026-11-06, as recommended. |
| P9 | **waldo, 2026-11-06, as recommended:** the tree comes from `parent_task_id` only, built in the renderer; `spawn_depth` is neither stored nor sent. Alternative: indent by `spawn_depth`. | `spawn_depth` is set only on `local_agent` tasks, while a shell or monitor can have a parent too (`sdk.d.ts:6484-6492`); an orphan with depth 2 would be indented under nothing. P-5 still logs it as a cross-check. |
| P10 | **waldo, 2026-11-06, as recommended:** a task ends through the level only when it was listed in an earlier `background_tasks_changed` and is gone now (`inLevel`); a later `task_notification` still overrides that `completed`. Alternative: only tasks with `is_backgrounded`. | The old rule ended every running foreground subagent. The SDK leaves the order of level and bookends unspecified, so `is_backgrounded` from a `task_started` could still end a task that has not joined the level yet; `inLevel` cannot. |
| P11 | **waldo, 2026-11-06, as recommended:** the `summary` of `task_notification` is not shown in this slice; only `task_progress`'s is. Alternative: show it on finished rows. | waldo asked for the progress one. The notification's field is required and its content is not recorded; P-5 logs its length and waldo can add it with one table row. |
| P12 | **waldo, 2026-11-06, as recommended:** the tree is always expanded (no per-row collapse), and grouped per root: a tree with anything running stays up, with its finished rows in place. Stop stops that task only. Alternative: per-row carets, remembered in component state. | The fewest states to code and test. Moving a finished child into "n finished" would break the tree it belongs to. A cascade would be Claunes inventing SDK behaviour. |
| P13 | **waldo, 2026-11-06, as recommended:** a jump also opens the target card, scrolls it to the top of the chat (`block: 'start'`) and outlines it for 1,500 ms. Alternative: leave the target collapsed. | The row already says what the task is; the click is for the input, the result and the nested steps. Cost: a long result pushes later messages down, until the user collapses it. |
| P14 | **waldo, 2026-11-06, as recommended:** a row without `toolUseId` is not a button; one whose card is not in the log says `Not in this chat.` for 4,000 ms, checked at click time. Alternative: grey out such rows up front. | Up front means walking the tree on every delta, for a rare case. A card can also arrive after its row, and a later click then just works. |
| P15 | **waldo, 2026-11-06, as recommended:** 17a and 17b can land without P-5's answers; **17c does not start its Red tests until `docs/SDK-FACTS.md` holds them**, and otherwise stops as `blocked (P-5 manual)` (decision 109). Alternative: 17a stays open until waldo has run P-5, which holds 17b back too. | P-5 needs waldo's login. 17b does not depend on any of it; the tree and the join in 17c do. |
| P16 | **waldo, 2026-11-06, as recommended:** `task_progress` or `task_notification` for an unknown id creates the row (a lost `task_started` must not lose the task); `task_updated` for an unknown id is ignored (it may carry no description). Alternative: ignore all three. | Unknown-id handling was unspecified. An ambient task whose start was lost would then show as not ambient; rare, and it ends. |
| P17 | **waldo, 2026-11-06, as recommended:** tab order Overview, Files, Terminal; a fresh state opens on Overview; a stored `terminal` stays, and a Run still switches to Terminal. Alternative: Terminal first. | What a session is doing comes first; nothing changes for a stored choice. |
| P18 | **waldo, 2026-11-06, as recommended:** the tab is per pane in memory, and open and width stay global (21b). The stored tab only sets where a newly mounted `SessionView` starts, so a session switch in a pane can land on the tab last chosen elsewhere. Alternative: one shared tab. | A Run or path click in one pane must not take the other pane away from what it shows. |
| P19 | **waldo, 2026-11-06, as recommended:** panel, tabs and clickable chat paths only with `hasTerminal`; none on a Done session. Alternative: Overview and Files on Done sessions. | Matches the Goal and today's gate; no process-less variant of every section. |
| P20 | **waldo, 2026-11-06, as recommended:** a path click in a pane too narrow for the panel still sets it open on Files, and `.sv-error` says `Widen the window to see the panel.` Alternative: no message. | Same pattern as Run (`SessionView.tsx:82-86`); otherwise the click looks broken. |
| P21 | **waldo, 2026-11-06, as recommended:** one watcher per session, so at most two run and both previews reload. Alternative: one app-wide, where the other pane's preview goes stale without saying so. | `files.watch` already takes a `sessionId`; two panes never show the same session. |
| P22 | **waldo, 2026-11-06, as recommended:** Files stays mounted but hidden while another tab shows, so folders and preview survive; it fetches nothing while hidden and refreshes once on return. Overview and Terminal unmount. Closing the panel resets Files. Alternative: reset on every tab switch. | Looking at the terminal must not cost the open file. |
| P23 | **waldo, 2026-11-06, as recommended:** a restored session's grants come from its loaded log, so what the chat shows can be opened; P4's refused locations stay refused. Alternative: grants from this app run only. | Supersedes P2's old "a rehydrated session has no events", untrue since slice 29 (decision 101). The accepted cost: outside paths from up to 2,000 restored lines become readable in the panel. |
| P24 | **waldo, 2026-11-06, as recommended:** a `needs-auth` server from `~/.claude` or a profile shows the literal text under Connectors, with Reconnect. Alternative: point to adding it to the account, a route not verified for every such server. | Decision 113: no working command exists. Honest, and it offers no way forward. |

## Slice 17a: probes

Scripts under `scripts/probe-panel-*.ts`, run like `scripts/probe-setup-options.ts` (fixture config dir, scratch HOME, `pathToClaudeCodeExecutable`
= the bundled binary). "manual" = waldo runs it with a logged-in `Test-*` account. Results go to `docs/SDK-FACTS.md` under "Observed in slice 17a".
Stop and report to waldo when P-1, P-3 or P-4 changes the behaviour above, or on a stop condition of P-5 (below).

| Id | Question | How | Consequence |
|---|---|---|---|
| P-1 | What does `getContextUsage({ detail: 'summary' })` hold **before any turn** (fixture, no login), **after a turn** and **during a turn** (manual)? Are `categories[].id` and tokens filled in `summary`, and does the call reject mid-turn? | `probe-panel-context.ts` | Empty categories in `summary` → ask waldo before using `full`. Rejects mid-turn → the "failure returns last snapshot" rule covers it; record the error text. |
| P-2 | Do `mcpServerStatus()`, `reconnectMcpServer()` and `stopTask()` answer while a turn runs? (manual) | same script, flag `--during-turn` | If they block until the turn ends: queue the action and show "after this turn". |
| P-3 | Is `toggleMcpServer(name, false)` session-only, or written to the account's `.claude.json`/settings? Does it survive a resume? | fixture dir, hash `.claude.json` and `settings.json` before/after | Session-only → add the switch. Written → no switch; report. |
| P-4 | Is there a supported way to log in to a `needs-auth` server from the SDK? Read `SDKAuthStatusMessage`, `SDKElicitationCompleteMessage`, `Options.onElicitation` and the `url` elicitation mode in `sdk.d.ts`, and `claude mcp --help`. `Query`'s public methods (sdk.d.ts 2974-3367) have no auth call. Manual: one real login by waldo if a route exists. | reading + `probe-panel-mcp.ts` with a fixture `http` server that answers 401 | Route exists → an "Authenticate" follow-up spec. None → keep the hint. 19a P-3 (CLI side, answered): `claude mcp login <name> [--no-browser]` is the route; it needs a pty, and the server must be in the account's `.claude.json`; read the SDK side here. |
| P-5 | Exact order and fields of task events for a background Bash, a subagent and a subagent inside a subagent; the map from a task to its transcript; the join to the tool card. All manual, see below. | `probe-panel-tasks.ts` | See "P-5 in detail". |

### P-5 in detail

**Script.** `scripts/probe-panel-tasks.ts`, built and run like `scripts/probe-usage.ts`: `node out/probe/panel-tasks.mjs <configDir> <work> [model]`, model `haiku` by default. Needs one logged-in `Test-*` account in a **scratch** `CLAUNES_HOME` (`<scratch>/accounts/<id>/claude`); run by waldo, never by a session. It refuses to start, before any SDK call, when `<configDir>` or `<work>` is, is inside or contains `~/.claude`, `~/.claunes` or `~/.clauth`, using the overlap test of `probe-usage.ts:35-38`. Env from `buildSessionEnv({ base: process.env, configDir })`; `process.env.CLAUDE_CONFIG_DIR = configDir` is set before `listSubagents` (the SDK reads that variable, `sdk.mjs`; whether `listSubagents` honours it is checked in step (b)). `settingSources: []`. Neither `forwardSubagentText` nor `agentProgressSummaries`. `canUseTool` allows only `Agent` and a `Bash` command starting with `sleep `, denies everything else, and prints the denied names. `options.agents` defines `outer` (`tools: ['Agent', 'Bash']`) and `inner` (`tools: ['Bash']`), both `model: 'haiku'`.

**Turns, one session:** (1) "Run `sleep 2` with Bash in the background, then reply OK." (2) "Use the Agent tool with subagent `inner` to reply OK." (3) "Use the Agent tool with subagent `outer`. It must use the Agent tool with subagent `inner`, which replies OK." (4) "Use the Agent tool with subagent `outer`. It must run `sleep 2` with Bash in the background, then reply OK."

**Output, stdout only, one line per frame, numbered:** every `system` message with a `task_id` or subtype `background_tasks_changed`: `subtype`, `task_id`, `run_id`, `tool_use_id`, `parent_task_id`, `spawn_depth`, `subagent_type`, `task_type`, `is_backgrounded`, `status`, `patch` keys, usage values, `last_tool_name`, the lengths of `description` and `summary`, `ambient`, `skip_transcript`. Never `prompt`. Every assistant `tool_use` block: `id`, `name`, `parent_tool_use_id`, plus the frame's position, so the order against the task frames shows. After the last result: the file names under `<configDir>/projects/*/<sessionId>/subagents/`, read with `fs`, then `listSubagents(sessionId, { dir: <cwd> })`.

The answers go to `docs/SDK-FACTS.md` under "Observed in slice 17a", with the turn they came from.

| Question | Answer | What it changes in 17c | Stop and report to waldo? |
|---|---|---|---|
| (a) Turn 3: does a nested `Agent` `tool_use` with `parent_tool_use_id !== null` appear at all? | Yes | Depth-2 cards and rows are real; continue | No |
| | No, after 2 runs | The model or the CLI does not nest. Turn 4 then decides whether the tree still has a use | **Yes**, with turn 4's answer |
| (a) Nested: is `parent_task_id` on the inner `task_started` the outer's `task_id`? On the Bash of turn 4? | Yes | T1 as written | No |
| | Empty on both, while the frames prove nesting | The tree has no data. Do not derive it from `parent_tool_use_id` on your own | **Yes** |
| (a) Is `spawn_depth` 1 and 2 here? | Either way | Nothing (P9); recorded as a cross-check | No |
| (a) Event order: tool_use before `task_started`, level before or after it, notification against the level | Any | The merge table handles any order. A row before its card only means `Not in this chat.` until the card arrives | Only if a frame has a field or shape the table has no row for |
| (a) Foreground subagents (turn 2): do they send `task_*` frames? | Yes | Section title Tasks; rows as written | No |
| | No | Only background work shows; the foreground tree is empty | **Yes** |
| (b) Is `task_id` of a subagent the `<agentId>` of `subagents/agent-<agentId>.jsonl`, and one of `listSubagents`' answers? | Yes or no | **Nothing in 17c**: `TaskView` holds no agent id and no transcript is read. Recorded as the open point of slice 29 P6 for the later slice, with any other file found next to it | No. Report a `listSubagents` that answers ids not on disk under `<configDir>` as a probe failure, and do not run it again |
| (c) Is `tool_use_id` on `task_started` of a subagent the `id` of its parent `Agent` `tool_use`, the same id later frames carry as `parent_tool_use_id`? At both depths? On the background Bash its `Bash` `tool_use` id? | Yes | T7 as written | No |
| | Present on some frames or task types only | The tracker already fills it from any frame; other rows use T9. Record which | No |
| | Never matches, or never present | The jump has no join. Do not build another | **Yes** |
| Usage: on `task_progress` always, on `task_notification` for which types? Does `task_progress` come for a foreground subagent and for Bash? | Any | Rows show what arrives; a row without `usage` has no token or tool parts | No |

## Files

**17b owns:** `src/main/files/**` (`boundary.ts`, `preview.ts`, `git.ts`, `open.ts`, `watcher.ts`, `service.ts`), `src/main/ipc/files.ts`,
`src/shared/chatPaths.ts`, `src/renderer/src/panel/**` except `panel/overview/{Context,Connectors,Tasks}*` (so also `panel/files/FilesTab.tsx`), `src/renderer/src/chat/openPath.tsx`,
`tests/files*.test.ts`, `tests/chatPaths*.test.ts`, `tests/panel*.test.ts`.

**17c owns:** `src/main/sessions/panelInfo.ts`, `src/main/sessions/tasks.ts`, `src/main/ipc/panel.ts`, `src/renderer/src/panel/overview/{Context,Connectors,Tasks}*`
(so also `ContextFormat.ts`, `TasksModel.ts`, `TasksRow.tsx`, `Tasks.css`), `panel/overview/contextColors.ts`, `src/renderer/src/chat/toolJump.ts`, `tests/panelInfo*.test.ts`, `tests/tasks*.test.ts`.

**Allowed edits elsewhere (one concern each):**

- `src/shared/contracts.ts` add only; `src/shared/ipc.ts`: `'files'`, `'panel'` in `API_GROUPS`; `src/main/ipc/index.ts`: one import and one call each.
- `src/renderer/src/overview/SessionView.tsx`: the `RightPanel` props, `openPath`, `filesTarget`, `onOpenPath`.
- `src/renderer/src/panel/**` is 17b's, so `RightPanel.tsx`, `panelState.ts`, `panel.css` and `tests/panelState.test.ts`, landed by 24b, change there without an edit entry.
- `src/renderer/src/chat/`: `ChatPane` (prop + provider), `ToolCard` (summary button), `Markdown` (`code` and `a`), `chat.css` (`.tool-path`, `.md-path`).
- `src/renderer/index.html`: `img-src 'self' data:` only.
- 17c: `src/main/sessions/sdkClient.ts` (+ `realSdkClient`), `manager.ts` (task tracker call, `panel*` delegates, `lastContext`, `compact_boundary`),
  `translate.ts` (`compacted`), `chat/model.ts` and `chat/MessageList.tsx` (the `compacted` item), `chat/chat.css` (`.compacted-divider`), `tests/fakes/fakeSdk.ts`, `src/main/sessions/devFakeSdk.ts` (a scripted usage, two connectors, the `subagent tree` script of the smoke), `src/main/sessions/fakeMessages.ts` (task frame helpers; `assistantToolUse`, `fakeMessages.ts:40`, hard-codes `parent_tool_use_id: null`, so it gets a last parameter `parent: string | null = null`).
- 17c, the jump: `chat/ChatPane.tsx` (prop `toolJump`, provider), `chat/MessageList.tsx` (T11), `chat/ToolCard.tsx` (T10), `chat/chat.css` (`.tool-jump`), `overview/SessionView.tsx` (T12), `panel/overview/OverviewTab.tsx` (the three sections, `onJumpToTool`). `chat/AssistantMessage.tsx` is **not** edited, and the jump adds nothing to `chat/model.ts`.

**17c registers its `panel` methods** one `ipcMain.handle(channelFor('panel', name), …)` each, like 17b does for `environment`, with its handlers typed `Omit<ClaunesApi['panel'], 'environment'>`: `registerGroup('panel', …)` is typed to the whole group, so it demands `environment` too and registers it a second time, and `ipcMain.handle` throws on a duplicate at startup.

Ownership checked against 17b: `ChatPane`, `ToolCard`, `chat.css` and `SessionView` are edited by both, in order (17c runs after 17b, one concern each: 17b the path button and `onOpenPath`, 17c the jump). `OverviewTab.tsx` is created by 17b, inside its `panel/**`. Against what is landed: `panel/RightPanel.tsx` (24b) is changed by 17b and untouched by 17c, and `chat/runScript.tsx` (24b) by neither; queued slice 32 also edits `ChatPane.tsx` and `SessionView.tsx`, so `slice-queue next` keeps 17b and 17c from running beside it.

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
  /** `parent_task_id` as sent; may name a task that is not in the list (rule T1). */
  parentTaskId: string | null
  /** `tool_use_id`; the join to the tool card (T7). */
  toolUseId: string | null
  subagentType: string | null
  lastToolName: string | null
  summary: string | null
  usage: { totalTokens: number; toolUses: number; durationMs: number } | null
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
'files:changed': { sessionId: SessionId; path: string; deleted: boolean }
'session:tasks': { sessionId: SessionId; tasks: TaskView[] }
```

Renderer only, 17b:

```ts
// src/renderer/src/panel/panelState.ts
export type PanelTab = 'overview' | 'files' | 'terminal'
export function mergeBroadcast(own: PanelState, other: PanelState): PanelState
// src/renderer/src/panel/RightPanel.tsx
export interface PanelController { /* as landed, plus */ setTab(tab: PanelTab): void; openFiles(): void }
export function RightPanel(props: { controller: PanelController; overview: React.ReactNode; files: React.ReactNode; terminal: React.ReactNode }): React.JSX.Element
// src/renderer/src/panel/overview/OverviewTab.tsx
export function OverviewTab(props: { sessionId: SessionId; projectPath: string; profileName: string; accountLabel: string }): React.JSX.Element
// src/renderer/src/panel/files/FilesTab.tsx
export function FilesTab(props: { sessionId: SessionId; projectPath: string; active: boolean; target: { ref: PathRef; seq: number } | null }): React.JSX.Element
// src/renderer/src/chat/ChatPane.tsx, ChatPaneProps, add
onOpenPath?: (ref: PathRef) => void
```

Main structure for 17b: `createFilesService({ manager, accounts, home, shell, fs, watch })` in `src/main/files/service.ts`, everything injected so
tests pass temp dirs and a recording `shell`; `ipc/files.ts` wires the real ones. `boundary.ts` exports the pure core:
`classifyPath(realPath, { projectReal, grants, refusedRoots }): 'project' | 'granted' | 'refused' | 'outside'` plus `isOpenable(stat, name)` (P3).

Renderer only, 17c:

```ts
// src/renderer/src/panel/overview/TasksModel.ts (pure)
export interface TaskNode { task: TaskView; depth: number; children: TaskNode[] }
export interface TaskTree { running: TaskNode[]; finished: TaskNode[]; finishedCount: number }
export function buildTaskTree(tasks: TaskView[]): TaskTree
export function toolLabel(name: string): string
export function taskMetaParts(task: TaskView): string[]   // line 2 of the row, unjoined

// src/renderer/src/chat/toolJump.ts (no JSX)
export interface ToolJump { path: readonly string[]; seq: number; onArrived: () => void }
export const ToolJumpContext = createContext<ToolJump | null>(null)
export function findToolPath(items: ChatItem[], toolUseId: string): string[] | null
/** `target` = last of `path`, `ancestor` = any other in `path`, else `none`; `none` for a null jump. */
export function jumpRole(jump: ToolJump | null, blockId: string): 'none' | 'ancestor' | 'target'

// src/renderer/src/chat/ChatPane.tsx, ChatPaneProps, add
toolJump?: ToolJump | null
// src/renderer/src/panel/overview/Tasks.tsx
export function Tasks(props: { sessionId: SessionId; onJumpToTool: (toolUseId: string) => boolean }): React.JSX.Element
// src/renderer/src/panel/overview/TasksRow.tsx (no `api` import, so a test can render it)
export function TaskRow(props: { task: TaskView; depth: number; note: string | null; onJump: () => void; onStop: () => void }): React.JSX.Element
```

`SdkQueryHandle` (17c) gains, with the same names as the SDK: `getContextUsage(opts)`, `mcpServerStatus()`, `reconnectMcpServer(name)`,
`stopTask(taskId)`; `toggleMcpServer` only after P-3. `FakeRun` gets fields `contextUsage` (what `getContextUsage` answers, `null` → reject),
`mcpStatuses`, and pushes `reconnectMcpServer:<name>` / `stopTask:<id>` into `calls`.

## SDK facts this builds on (SDK 0.3.318; re-verify line numbers when it changes)

`sdk.d.ts`: `getContextUsage` 3150, `SDKControlGetContextUsageResponse` 4099 (`categories[].id/kind`, `totalTokens`, `rawMaxTokens`, `mcpTools`,
`memoryFiles`, `autoCompactThreshold?`, `isAutoCompactEnabled`); `mcpServerStatus` 3139, `McpServerStatus` 1294 (`config?` holds secrets);
`reconnectMcpServer` 3278; `toggleMcpServer` 3286; `stopTask` 3344; `readFile` 3192 (not used, P5); `SDKBackgroundTasksChangedMessage` 3840
(replace semantics, background tasks only); `SDKCompactBoundaryMessage` 3885; `SDKTaskNotificationMessage` 6401 (`status`, `usage?`, `tool_use_id?`); `SDKTaskProgressMessage` 6437 (`usage`, `last_tool_name?`, `summary?`, `subagent_type?`, `tool_use_id?`); `SDKTaskStartedMessage`
6466 (`ambient`, `skip_transcript`, `is_backgrounded`, `parent_task_id?`, `spawn_depth?`, `subagent_type?`, `tool_use_id?`); `SDKTaskUpdatedMessage` 6511 (`patch.status`, no `tool_use_id`, no `usage`); `forwardSubagentText` 1946 and `agentProgressSummaries` 2165 (not set); `listSubagents` 1206 (probe only).

## Tests (Red first; README rule 1)

**17b (temp dirs, injected fs/shell, no Electron):**

- `tests/chatPaths.test.ts`, each on literal input:
  - "tool paths": `pathFromToolInput` for Read, Edit, Write, MultiEdit → `input.file_path`; NotebookEdit → `input.notebook_path`; Bash → `null`.
  - "path refs": `parsePathRef` accepts `/a/b`, `~/x`, `./x`, and `src/a.ts:12` → `{ path: 'src/a.ts', line: 12 }`.
  - "not paths": `parsePathRef` → `null` for `https://x/y`, `a b`, `foo`, and a 513-character string.
  - "resolve": `resolvePathRef` with project `/p` and home `/h`: `~/x` → `/h/x`, `a/b` → `/p/a/b`, `../q` → `/q`.
  - "mentioned": `mentionedPaths` of an assistant event with a `code` span, a `](./l.md)` link and a Read tool_use → all three; a plain word → none.
- `tests/filesBoundary.test.ts`, on a temp dir with real symlinks, calling `classifyPath` on the real path:
  - "inside" → `project`; "outside, no grant" → `outside`; "outside, granted" → `granted`.
  - "dot-dot escape": `<project>/../secret` → `outside`.
  - "link out": a symlink inside the project pointing outside → `outside`.
  - "link to refused": a symlink pointing into a refused root → `refused`.
  - "refused root inside project" (P4): a refused root under the project → `refused`, `service.list` marks it `locked: true`, and `service.read` throws.
- `tests/filesGrants.test.ts`, with a fake `manager` whose `loadEvents` resolves a log holding `/outside/a.txt` (P23): `service.read` on that path returns a preview, and on `/outside/b.txt` throws `not part of this session`.
- `tests/filesGit.test.ts`, `readBranch` over a fake `readFile`: `ref: refs/heads/x` → `x`; a 40-hex HEAD → first 7 chars + ` (detached)`; a `gitdir: ../w` file → read `<project>/../w/HEAD`; no `.git` → `null`; unreadable HEAD → `null`.
- `tests/filesPreview.test.ts`, on temp files, calling `files.read`'s core:
  - "text" → `kind: 'text'`; "1 MB cut": a 2 MB file → text ends at a line end, `truncated: true`.
  - "NUL" and "PDF" → `none`, `reason: 'binary'`; "png" → `kind: 'image'`, `dataUrl` starts `data:image/png`; "11 MB png" → `reason: 'too_large'`; "missing" → `reason: 'missing'`; "markdown" → `language: 'markdown'`.
- `tests/filesOpen.test.ts`, with a recording `shell` on temp files (P3): `.command` and a file with an execute bit → `openable: false`, `open` throws, nothing recorded; `.txt` → one `openPath` recorded; `reveal` on a refused path throws, nothing recorded.
- `tests/filesWatcher.test.ts`, fake timers and a temp file (P21):
  - "debounce": two writes in 100 ms → one `files:changed` with this `sessionId`.
  - "deleted": unlink → `deleted: true`.
  - "same session": a second `watch` for session A closes A's first.
  - "two sessions": `watch` for B leaves A's alive; a write to A's file emits with `sessionId: A`.
- `tests/panelState.test.ts`, changing lines 4 and 13-15 to the new default (P17):
  - "defaults": `parsePanelState(null).tab` is `overview`; `{"tab":"nope"}` → `overview`; `{"open":true,"width":10}` → width 260, tab `overview`.
  - "keeps tabs": `files` and `terminal` each stay as stored.
  - "merge" (P18): `mergeBroadcast({ open: false, width: 300, tab: 'files' }, { open: true, width: 400, tab: 'terminal' })` → `{ open: true, width: 400, tab: 'files' }`.
- `tests/panelFrame.test.ts`, `renderToStaticMarkup` of `RightPanel` with literal nodes and a stub controller:
  - "tab order": the buttons read `Overview`, `Files`, `Terminal`.
  - "only active mounts": on `files`, the overview and terminal nodes are absent and the files node is present.
  - "files stays mounted" (P22): on `terminal`, the files node is present inside a `hidden` wrapper, and the terminal node is present.
- Effects (`FilesTab`'s refresh on return, `openPath`'s error line) are not unit-tested: no DOM in the test env. The 17b smoke checks them.
- **Named mutation for 17b:** in `classifyPath`, remove the refused-root check: "refused root inside project" must fail.

**17c (fake SDK):**

- `tests/panelInfo.test.ts`, on literal SDK responses:
  - "context rows": `toContextUsageView` keeps a `deferred` row with its kind, drops a zero-token row, keeps an unknown `id`.
  - "until compact": no `autoCompactThreshold` → `untilAutoCompact: null`; threshold 100, total 40 → 60; total 150 → 0.
  - "over the limit": `totalTokens > rawMaxTokens` → both values passed through unchanged.
  - "config dropped": `toConnectorView` of a status with `SECRET` in `config.env` and `config.headers` → `JSON.stringify` of the result lacks `SECRET`.
  - "account source": a name in `accountServerNames` → `source: 'this account'`, also when the status has its own `source`; otherwise `status.source ?? null`.
  - "connector order": rows of each state → `needs-auth`, `failed`, `pending`, `connected`, `disabled`, then by name.
- `tests/panelInfoHint.test.ts` (P24): `connectorHint` for a `needs-auth` row with `source: 'this account'` → the fields of `needsAuthHint(configDir, name)`; another source → the literal text under Connectors; a `failed` row → `null`.
- `tests/panelInfoCompacted.test.ts`:
  - "translate": a `system/compact_boundary` with `pre_tokens: 9`, `post_tokens: 3` → one `compacted` event with those numbers; no `post_tokens` → `postTokens: null`.
  - "reduce": `reduceEvents` of that event → one item `kind: 'compacted'`.
  - "divider": `renderToStaticMarkup` of `MessageList` with it → contains `Context compacted`.
- `tests/panelInfoManager.test.ts`, on `SessionManager` with the fake SDK:
  - "no process": `panel.context` with `run === null` → no SDK call in `calls`, answers the last snapshot with `live: false`.
  - "rejecting": `FakeRun.contextUsage = null` → `live: false`.
  - "emission": ten task frames in 100 ms, fake timers → one `session:tasks` at once and one trailing at 500 ms.
- `TaskTracker`: every row of the merge table, late `run_id` dropped, ambient hidden, cap 100, `endAll`. By name, in `tests/tasksTracker.test.ts`:
  - "started fields": `task_started` with `parent_task_id`, `tool_use_id`, `subagent_type`, `spawn_depth`, `prompt: 'SECRET'`; `list()` → the three fields set, and `JSON.stringify` of the list contains neither `SECRET` nor `spawn`.
  - "progress merges": `task_progress` with `usage`, `last_tool_name`, `summary`; `list()` → all three, state still `running`; a second frame without `summary` keeps the stored one.
  - "usage from notification": `task_notification` with `status: 'failed'` and `usage`; → `failed`, `endedAt` set, usage replaced; one without `usage` keeps the last usage.
  - "tool_use_id filled late": a level upsert (null), then `task_progress` with `tool_use_id` → filled.
  - "foreground survives the level": foreground `task_started`, then `background_tasks_changed` with `tasks: []` → still `running`.
  - "level ends a listed task": listed, then `tasks: []` → `completed`; a later `task_notification` with `failed` → `failed`.
  - "level before started": listed first, then `task_started` with `tool_use_id` → one row, `startedAt` unchanged, id filled.
  - "level parent": listed with `parent_task_id: 'p'`, then listed without it → `parentTaskId` stays `'p'`.
  - "new run": a frame with a later `run_id` → `running`, usage, tool and summary cleared, `parentTaskId` kept.
  - "unknown ids": `task_progress` and `task_notification` for an unknown id create a row; `task_updated` returns `false` and creates none.
- `buildTaskTree`, in `tests/tasksModel.test.ts`, each from a literal `TaskView[]`:
  - "nests by parent": A, B(parent A), C(parent B) → one root, depths 0, 1, 2.
  - "unknown parent is a root": B(parent `gone`) → root; no task lost, total node count equals `tasks.length`.
  - "self and cycle are roots": A(parent A); B(parent C), C(parent B) → all roots, no hang.
  - "running parent groups": finished root with a running child → in `running`; finished child stays under its running parent.
  - "orders": two running roots oldest first; two finished roots newest `endedAt` first; `finishedCount` counts tasks.
  - "meta": `taskMetaParts` → `['Failed', 'inner', 'last: MCP', '12.6k tokens', '1 tool']` for `failed`, `subagentType: 'inner'`, `lastToolName: 'mcp__x__y'`, 12,600 tokens, 1 tool use; `[]` for a bare running task.
- The jump, in `tests/tasksJump.test.ts`:
  - "path top level": `reduceEvents` of one assistant with tool `t1` → `findToolPath(items, 't1')` is `['t1']`.
  - "path nested": `t1`, then an assistant with `parentToolUseId: 't1'` holding `t2`, then one with `parentToolUseId: 't2'` holding `t3` → `['t1', 't2', 't3']`.
  - "path missing": unknown id → `null`.
  - "roles": `jumpRole` with `path: ['t1', 't2']` → `ancestor`, `target`, `none` for `t9`, `none` for a null jump.
  - "closed without a jump": `renderToStaticMarkup` of a `ToolCard` without provider → no `tool-body`; contains `data-tool-id`.
  - "ancestor opens through the memo": `renderToStaticMarkup` of `AssistantMessage` for the nested fixture under `ToolJumpContext.Provider` with `path: ['t1', 't2']` → holds a `tool-body` and the `data-tool-id="t2"` card; with `path: ['t9']` → no `t2`.
  - "row button": `renderToStaticMarkup` of `TaskRow` with a `toolUseId` → `<button class="task-row-main"`; with `null` → no `<button class="task-row-main"`.
- Effects (`scrollIntoView`, `stuck`, the timers, T12) are not unit-tested: no DOM in the test env. The smoke checks them.
- **Named mutations for 17c:** (1) in `buildTaskTree`, drop a task whose parent is unknown instead of making it a root: "unknown parent is a root" must fail. (2) in `background_tasks_changed`, remove the `inLevel` check: "foreground survives the level" must fail. (3) in `findToolPath`, return only the target: "path nested" must fail.
- Each slice names its deliberate mutations in the commit body. 17a has none: it only adds probes.

## Smoke

Scratch `CLAUNES_HOME`, `--user-data-dir` in scratch (decision 67), a `Test-*` profile, `CLAUNES_FAKE_SDK=1`.

- **17b:** a fixture project in a scratch dir with a `.git` dir, a folder of more than 5,000 entries, a `.command` file, and a symlink to the `Test-*` account's `configDir` under the scratch `CLAUNES_HOME`, which is a refused root (P4). Never link to a real `~/.ssh` or `~/.claude`.

  ```bash
  CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333
  ```

  Start a session in the fixture, open the panel, and check with `node scripts/eval-window.mjs 9333 '<expr>'`:

  1. `.panel-tab` buttons read `Overview`, `Files`, `Terminal`; a fresh scratch opens on Overview, with the folder and account rows.
  2. On Files: the big folder shows 5,000 rows plus `n more not shown`; preview a `.ts`, a `.md` (toggle Source) and a `.png`; the `.command` has no Open; the symlink is locked.
  3. Edit the `.ts` with a shell command in the test script: the preview reloads. Delete it: `File no longer exists`.
  4. Expand a folder, preview a file, switch to Terminal and back: both are still there (P22).
  5. Click the path on a fake Read card and an inline-code path in a fake assistant message: Files opens on that file.
  6. Two panes, two fake sessions: switching the tab in the left leaves the right's alone (P18); a preview in each reloads when its own file changes (P21).
  7. Narrow the window until the panel is hidden, then click a path: `.sv-error` reads `Widen the window to see the panel.`; widen it: Files shows that file (P20).
  8. Mark the session Done: no Panel button and no clickable path (P19).
- **17c:** the dev fake emits a usage, two connectors (one `failed`) and two tasks; Reconnect and Stop reach the fake (`calls`); the "Context compacted"
  divider shows after a scripted `compact_boundary`. Real numbers and a real `needs-auth` row need a logged-in account: manual, listed in the final report.
- **17c, tree and jump.** `devFakeSdk.ts` gets a script for a prompt containing `subagent tree`, before the `script` branch: assistant `Agent` `t-outer`, `task_started` A (`tool_use_id: 't-outer'`, `subagent_type: 'outer'`); assistant `Agent` `t-inner` with `parent_tool_use_id: 't-outer'`, `task_started` B (`parent_task_id: A`, `tool_use_id: 't-inner'`), `task_progress` B (`usage`, `last_tool_name: 'Bash'`, `summary: 'halfway'`); `task_started` C (`parent_task_id: 'gone'`, no `tool_use_id`); `task_started` D (`tool_use_id: 't-missing'`, no such card); an assistant text of 200 numbered lines, so the chat scrolls. Then it waits 20,000 ms or for the abort, sends `task_notification` for each, and ends the turn.

  ```bash
  CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333
  ```

  Create a `Test-*` profile, start a session, send `subagent tree`, open the panel on Overview. Then with `node scripts/eval-window.mjs 9333 '<expr>'`:

  1. `[...document.querySelectorAll('.task-row')].length` is 4; the row with `data-task-id` B is indented more than A, C is not indented; B shows `halfway` and `last: Bash`.
  2. Before the click, `document.querySelector('[data-tool-id="t-inner"]')` is `null`. Click `.task-row-main[data-tool-use-id="t-inner"]`; after 300 ms `document.querySelector('[data-tool-id="t-outer"] [data-tool-id="t-inner"].tool-jump')` is not `null`, and after 2,000 ms it has lost `tool-jump` but is still open.
  3. With the chat at the bottom, click `t-outer`'s row: `.chat-scroll`'s `scrollTop` drops to show that card, and 500 ms later it has not gone back to the bottom (the jump's own re-render would do that without T11).
  4. Row C has no `button.task-row-main`. Click D's: the row shows `Not in this chat.`; the chat's `scrollTop` does not change.
  5. Two panes: split with a second fake session in the right pane, jump in the left; the right pane's `.chat-scroll` `scrollTop` does not change.

  Stop the app by its own pid (`CLAUDE.md`). A rehydrate cannot be driven with the fake SDK's writes alone; rule T9's missing card is covered by step 4.

## Manual steps for waldo

- P-5 with a logged-in `Test-*` account in a scratch `CLAUNES_HOME`. Costs four small turns. Needed before 17c starts (P15).
- P-1 (after and during a turn) and P-2 as listed in the 17a table. P-4 needs no manual run (decision 196).
- 17b: Open on a `.txt` launches its default app; the smoke does not launch anything.
- 17c: real context numbers and a real `needs-auth` row, with a logged-in `Test-*` account.

## Done when

README rules per slice, `STATUS.md` rows 17a/17b/17c, the review by `claunes-reviewer`, then land. 17a's report lists each probe's answer and the spec lines it changes, and stops for waldo when
P-1, P-3 or P-4 changes behaviour or on a stop condition of P-5. 17c stops as `blocked (P-5 manual)` while `docs/SDK-FACTS.md` lacks P-5's answers (P15). 17c's final report lists the manual checks and, if P-4 found a route, the Authenticate follow-up.

## Sonnet-codeable checklist

Ticked on 2026-11-06, code checked at `6d7c4cc`.

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (P-5 for task frames).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
