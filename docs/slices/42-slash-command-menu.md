---
slice: 42
title: Slash command menu
parts: 42a, 42b
depends: 07, 14c, 32
owns.42a: src/shared/slashCommands.ts, src/main/sessions/commandCatalog.ts, src/main/sessions/commandList.ts, scripts/probe-slash-commands.ts, tests/slashCommands.test.ts, tests/sessionsCommandCatalog.test.ts, tests/sessionsCommandList.test.ts, tests/sessionsCommands.test.ts, tests/archiveReplayCommands.test.ts
edits.42a: src/main/sessions/manager.ts, src/main/sessions/sdkClient.ts, src/main/sessions/devFakeSdk.ts, tests/fakes/fakeSdk.ts, src/main/archive/replay.ts, src/main/sessions/history.ts, src/main/ipc/sessions.ts, src/shared/contracts.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md, docs/slices/README.md
owns.42b: src/renderer/src/chat/slashMenuLogic.ts, src/renderer/src/chat/SlashMenu.tsx, src/renderer/src/chat/useCommands.ts, tests/chatSlashMenu.test.ts, tests/chatSlashMenuView.test.ts
edits.42b: src/renderer/src/chat/Composer.tsx, src/renderer/src/chat/chat.css, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 42: Slash command menu

**Released by waldo 2026-11-06 (decisions 268-290, P1-P22 in order, then the details at release; amended after 42a found a gap: 294, P23).** Before starting, re-run the "Verified against the code" list if the code moved.

`now`. Depends on: 07, 14c, 32. Decisions: 62, 63, 64, 76, 80, 99, 100, 124, 138; the P list below. Owns: see the frontmatter.

## Goal

Typing `/` as the first character in a chat's composer opens a menu of what can run there: skills, commands, plugin commands, MCP prompts and Claude Code's built-ins, narrowed as you type. Picking a row inserts `/name ` and you send it yourself. Also fixes two traps the menu would otherwise make common: `/clear` silently breaks resume, and a restored chat shows a command as raw tags with no answer.

Out of scope: subagents in the menu; `@` file mentions; a `/` anywhere but the start of the message; tracking a new session id after `/clear`; the `conversation_reset` that `sdk.d.ts:5424` also lists for `plan_mode_exit`, `fresh_session` and `onboarding` (known, untouched, a later slice); changing `translate.ts`.

## Verified against the code (2026-11-06, origin/main 4d0bbe8, SDK and CLI 0.3.318 / 2.1.318)

Probes marked **fixture** ran in this spec session against a scratch `HOME` and `CLAUDE_CONFIG_DIR`, no login, the bundled `claude`. 42a commits them as `scripts/probe-slash-commands.ts` and records them in `docs/SDK-FACTS.md`.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `SlashCommand` is `{ name, description, argumentHint, aliases?, builtin? }`; rows can share a name, and a `builtin` row wins | `sdk.d.ts:9876-9900` | `toCommandRows` dedupes on that rule (B2) |
| `supportedCommands()` answers on a process whose prompt never yields: 126-565 ms, no login, no model call, no transcript written | fixture, probes A and C | The list-only process works; part of B4 |
| Reading the setup with a never-yielding prompt also works with the real options (`pluginDelivery: 'initialize'`) | `scripts/probe-setup-options.ts:3-4, 106` | Same setup path as a session |
| MCP prompts arrive only after the server connects: a server with a 3 s `initialize` gave 46 rows at once, 47 after it left `pending` | fixture, probes C and E (`mcpServerStatus` `pending` then `connected`) | B4 reads twice |
| A `system/commands_changed` message with `commands` arrives when the list changes; it says to REPLACE the cached list | `sdk.d.ts:3875-3880`; fixture probe E (3,260 ms, `#47`) | B6 |
| An MCP prompt's row name is `fx:hello (MCP)`, with a space. `/fx:hello (MCP) world` and `/mcp__fx__hello world` dispatch to the server; `/fx:hello world` does not (it goes to the model as plain text) | fixture probe F, transcript user lines | The pick inserts the full name; the menu closes at a space but the hint line matches by the full name (B12, B15) |
| Local commands answer with an ordinary `assistant` message, model `<synthetic>`, then `result/success`: `/context /usage /compact /model /rename /color /config /mcp /agents /effort /fast /output-style /autocompact /recap /goal /focus /reload-skills /help` | fixture probes B and D | Already rendered by `translate.ts:66-79`; **no change to `translate.ts`** (P4), one pinning test. Correction of the spec session's first reading of `translate.ts:99-113` |
| `/clear` emits `conversation_reset` then a new `system/init` under a **different** session id, no text | fixture probe B; `sdk.d.ts:5424-5440`; aliases `/reset`, `/new` at `:5432` | B7 |
| Claunes always resumes with its own id | `manager.ts:715` (`resume: summary.id`) | A cleared conversation returns after a restart, so B7 refuses `/clear` |
| The built-in rows of a bare fixture hold internals and commands that do nothing here: `__remote-workflow`, `workflow-launch-exec`; `terminal_slash_commands` = `doctor, color, focus, reload-plugins`; `/fast` "not available in the Agent SDK"; `/agents` "wizard has been removed"; `/model` and `/rename` change only the CLI's state | fixture probes A, D; `sdk.d.ts:6335-6339`; pickers read `summary.model` | The hide list (B2). Terminal names come from `init`, which a list-only process does not emit (probe E: no init without a prompt), so the list is fixed in code |
| A transcript stores a local command as `<command-name>/x</command-name> ... <command-args>y</command-args>` in a `user` line (the caveat line is `isMeta`) and its output as `type: system, subtype: local_command, content: <local-command-stdout>…</local-command-stdout>`, with no `assistant` line | fixture transcripts | B8 |
| `linesToEvents` keeps such a user line as raw text and drops the system line; the pre-filter `CONVERSATION` admits only `user` and `assistant` | `archive/replay.ts:29, 36, 71, 81-85`, `grep -rn command-name src` finds nothing | B8. `CONVERSATION` is shared with `history.ts:54`, `replay.ts:171`, `subagentHistory.ts:182`. Extending it covers the Archive (`replay.ts:171`) but NOT restored sessions: `history.ts:63` and `:65` keep a second filter (`type` must be `user` or `assistant`, and `message` must be an object), which drops `system/local_command` lines (found by 42a, re-checked on c535ff8). waldo decided 294: `history.ts` gets a minimal edit, and `subagentHistory.ts` stays untouched (B8 skips subagents) |
| `messages` need not be consumed for `supportedCommands` and `mcpServerStatus` to answer | fixture probes A, C | `commandList.ts` has no reader |
| An empty or restored session has `live.run === null`; `modelsFor` never starts a process | `manager.ts:439-452`, decision 76 | B3 |
| `setupOptions(sessionId, profile, account, loginShellPath, accountServers)` builds env (via `sessionSetupOptions`/`buildSessionEnv`) and run files per id; `SAFE_ID` allows `A-Za-z0-9_-`, 1-100 | `manager.ts:736`, `setups/runFiles.ts` `SAFE_ID` | B4 uses it with its own id; decision 80 holds |
| The title run is the precedent for a helper process: `persistSession: false`, run files by id | `overview/titles.ts:80-95` | B4 |
| `accountFor` is the last line of defence against `~/.claude` on every start | `manager.ts` `launch`, about line 681 | B4 goes through it |
| A refused send returns as `Not sent: <reason>` with the message restored; the IPC prefix is stripped | `chat/drafts.ts:118, 127-130, 138-143`, decision 124 | B7 only throws |
| `send` is the one path for typed messages, also the first of an empty session | `manager.ts:330, 344`, `ipc/sessions.ts:34` | B7 sits there |
| First message becomes the title | `manager.ts:204, 344` | Unchanged (P16) |
| `Composer` handles Enter in `onKeyDown`; the field is a plain textarea; the draft lives in `draftStore` | `Composer.tsx:111-128` | B11-B14 |
| `ChatPane` is keyed by session in the session view, so Composer state resets per chat | `SessionView.tsx:226-228` | No reset code |
| A chat's `AssistantMessage` shows no model name, so `<synthetic>` is never visible | `grep -n model chat/AssistantMessage.tsx` (imports of `./model` only) | B8 output can carry it |
| Events reach the renderer through `api.on` and `safeEmit`; no event allow-list | `useAccountUsage.ts:16`, `manager.ts:1025`, `Tasks.tsx:29` | One new event |
| `.chat .composer` has no `position`; chat colours are `--c-*` variables | `chat.css:585-594` | B17 |
| ⌘T is "new session in this space" | decision 99, P6 | The refusal text is accurate |

## Behaviour

### 42a: main process and shared logic

**B1 Rows.** `CommandRow` as in Interfaces. `description` is the SDK's text verbatim, including its `(project)` suffix.

**B2 `toCommandRows(list)`** (`src/shared/slashCommands.ts`): (1) drops a row with `builtin === true` whose name is in `HIDDEN_BUILTINS` or starts with `__`; (2) of rows sharing a name keeps the `builtin` one, else the first; (3) `builtin` is `row.builtin === true`, `aliases` is `row.aliases ?? []`, `argumentHint` is `row.argumentHint ?? ''`. Only `builtin` rows are ever hidden: a user's own skill named `model` stays.

```ts
export const HIDDEN_BUILTINS = new Set(['clear', 'reset', 'new', 'workflow-launch-exec', 'doctor', 'color', 'focus', 'reload-plugins', 'fast', 'agents', 'model', 'rename'])
```

The list carries a comment: re-check it when the SDK moves. They still run if typed, except B7.

**B3 `SessionManager.commands(id, opening)`**, one rule per case, in order. `key` = `<profileId>\0<projectPath>`.

1. `live.run` exists: `withTimeout(run.supportedCommands(), PANEL_CALL_TIMEOUT_MS, 'supportedCommands')`; on success `catalog.set(key, rows)` and return `{ state: 'ready', commands: rows }`. A failure is logged at `debug` and falls through.
2. A cached entry exists: when `opening`, the entry is older than `COMMANDS_STALE_MS` (600,000) and no list run is in flight for `key`, start one in the background (B4). Return `{ state: 'ready', commands: entry.rows }` at once.
3. No entry, list run in flight: `{ state: 'loading', commands: [] }`.
4. No entry, `opening`: clear the failed mark, start a list run, `{ state: 'loading', commands: [] }`. If it cannot start (deleted profile, no account): mark failed and return rule 5.
5. No entry, failed mark: `{ state: 'failed', commands: [] }`.
6. Otherwise `{ state: 'loading', commands: [] }`.

`opening: false` never starts a process, so a refetch after a failure cannot loop. The cache is `CommandCatalog`: memory only, per app run, never in SQLite or a config dir (P11).

**B4 The list run** (`src/main/sessions/commandList.ts`, `runCommandList`, started by `SessionManager.startCommandList(live)`). Id `cmdlist-<randomUUID()>`. Profile, account (`accountFor`), `loginShellPath` and account MCP servers as in `launch`; an unreadable account server list only logs. Options, and nothing else:

```ts
{ cwd: summary.projectPath, ...this.setupOptions(id, profile, account, loginShellPath, accountServers),
  pathToClaudeCodeExecutable: this.deps.claudePath, permissionMode: 'default', persistSession: false,
  abortController: abort, stderr: (d) => log('debug', 'sessions', 'claude stderr', { text: d.slice(0, 300) }) }
```

The prompt is a `new PromptQueue()` that is never pushed to, and no `sessionId` or `resume` is passed. Steps: (1) `supportedCommands()` → `onRows`; (2) every 500 ms `mcpServerStatus()` until no server is `pending`; (3) `supportedCommands()` again → `onRows`. The whole run is limited to `COMMAND_LIST_TIMEOUT_MS` (45,000). Failure or timeout before step 1 finished: `onFailed(reason)`; after it: rows stay, logged at `debug`. Always in `finally`: `run.close()` and `runFiles.remove(id)`. The reason goes only to the log. One run per `key`. `quitAll` aborts all of them.

**B5 Event.** After each change of a key's rows or failed mark, `safeEmit('sessions:commands-changed', { profileId, projectPath })`.

**B6 Push.** In `handleMessage`: `type === 'system'`, `subtype === 'commands_changed'`, `Array.isArray(commands)` → `catalog.set(key, toCommandRows(commands))` and B5. Malformed: ignored.

**B7 Refusal.** First thing in `SessionManager.send`, after `require`: `const refused = refusedCommand(text); if (refused) throw new Error(`${refused} does not work here yet. Start a new session with ⌘T.`)`. `refusedCommand(text)` matches `/^\/(clear|reset|new)(?=\s|$)/i` on the text and returns the matched `/name` as typed, else `null`. Slice 32 restores the message and shows `Not sent: /new does not work here yet. Start a new session with ⌘T.` Nothing else in `send` runs, so nothing is appended and no process starts.

**B8 Replay** (`src/main/archive/replay.ts`):

1. `CONVERSATION` becomes `/"type"\s*:\s*"(?:user|assistant)"|"subtype"\s*:\s*"local_command"/`.
2. In `linesToEvents`, after the `isMeta` check and before `message` is read: a line with `type === 'system'` and `subtype === 'local_command'` and a string `content` takes the text between `<local-command-stdout>` and `</local-command-stdout>`, trimmed. Non-empty and `subagentOf === undefined`: `add({ type: 'assistant_message', messageId: str(line.uuid) || `local-${events.length}`, blocks: [{ type: 'text', text }], model: '<synthetic>', at, parentToolUseId: null })`. Then `continue`, in every case. Any other `system` line: `continue`.
3. A user string `content` starting with `<command-name>/`: the text is the name, plus a space and the `<command-args>` content when that is not empty after trimming. A user line without that prefix is unchanged.

Text inside the tags is not unescaped. Old transcripts benefit with no migration.

### 42b: the menu

**B9 Trigger.** `slashQuery(text)` in `src/shared/slashCommands.ts`: `/^\/(\S*)$/`, returns the query or `null`, on the untrimmed text. So only at the start, closed at the first space or newline.

**B10 When it shows.** `menuOpen = armed && !dismissed && !blocked && focused && slashQuery(text) !== null`. `armed` starts `false` and becomes `true` in the textarea's `onChange`, so a restored draft does not open it (P15). `dismissed` is set by Esc and cleared by an edit whose text does not start with `/`. `focused` follows the textarea's focus and blur. Each false→true of `menuOpen` calls `api.sessions.commands(draftKey, true)`.

**B11 Order and matching.** `matchCommands(rows, query)` in `src/shared/slashCommands.ts`, case-insensitive. Empty query: `{ groups: [{ title: 'Skills and commands', rows }, { title: 'Built-in', rows }] }`, non-builtin first, each A-Z, an empty group left out. A non-empty query: one untitled group, rows by rank then A-Z. Rank 0: name, the part of the name after its first `:`, or an alias starts with the query. Rank 1: name or alias contains it. Rank 2: description contains it. No match: left out. A-Z is `localeCompare(b, 'en', { sensitivity: 'base' })`, then plain comparison.

**B12 Keyboard**, in `Composer`'s `onKeyDown`, before the existing Enter rule, only while `menuOpen`. Up and Down move the highlight and wrap (`preventDefault`). With at least one row: Enter without Shift and not composing, or Tab, picks the highlighted row. Esc sets `dismissed` and keeps the text. With zero rows (any state): Enter falls through to the existing send, Tab does its default. The highlight goes to the first row whenever the rows change. Shift+Enter is untouched.

**B13 Pick.** `draftStore.setText(draftKey, `/${row.name} `)`, caret at the end, field focused, via a ref read in the `useLayoutEffect` on `text`. Nothing is sent. Picking also works by click: the row uses `onMouseDown` with `preventDefault`, so the field keeps focus. Moving the mouse over a row moves the highlight.

**B14 Refetch.** `useCommands(draftKey, menuOpen)` keeps the last rows and state. While open it subscribes to `sessions:commands-changed` and calls `commands(draftKey, false)` on each, ignoring an answer older than the newest request. A rejected call reads as `failed`. It keeps the last rows after closing, for B15.

**B15 Hint line.** `argHintLine(text, rows)` in `slashMenuLogic.ts` (renamed from slashMenu.ts: it differs from SlashMenu.tsx only in case, which breaks a case-insensitive disk): the longest row name with `text.startsWith(`/${name} `)` and a non-empty `argumentHint` gives `/${name} ${hint}`; else `null`. Shown as `.composer-arg-hint` right above the textarea, muted. Not shown while the menu is open.

**B16 Literal menu text.**

| State | Shows |
|---|---|
| `loading`, no rows | `Loading commands…` |
| `failed`, no rows | `Commands could not be loaded.` |
| rows, none match | `No matching commands` |
| Group headings | `Skills and commands`, `Built-in` |

**B17 Look.** `SlashMenu.tsx`, `.slash-menu`: `.chat .composer` gets `position: relative`; the menu is `position: absolute; bottom: calc(100% + 6px); left: 0; right: 0; z-index: 20`, `--c-*` colours only, `max-height` of 8 rows at 30 px plus padding (248 px), `overflow-y: auto`. A row is one line: bold `/name`, muted hint, muted description cut with `text-overflow: ellipsis`, the full description as `title`. `role="listbox"`, `aria-label="Commands"`; rows `role="option"`, `aria-selected`. The highlighted row calls `scrollIntoView({ block: 'nearest' })`.

**B18 README.** After the "composer" paragraph at `README.md:109`: `Type / at the start of a message for the commands, skills and MCP prompts of this session; ↑↓ move, Enter or Tab inserts, Esc closes. /clear is not available yet: start a new session with ⌘T.`

## Interfaces

```ts
// src/shared/contracts.ts (add only)
export interface CommandRow { name: string; description: string; argumentHint: string; builtin: boolean; aliases: string[] }
export type CommandListState = 'ready' | 'loading' | 'failed'
export interface CommandList { state: CommandListState; commands: CommandRow[] }
// ClaunesApi.sessions
/** Slice 42: what `/` can run in this session. `opening` is true only when the menu just opened; only then may a list-only process start. */
commands(id: SessionId, opening: boolean): Promise<CommandList>
// ClaunesEvents
'sessions:commands-changed': { profileId: ProfileId; projectPath: string }

// src/shared/slashCommands.ts
export const HIDDEN_BUILTINS: ReadonlySet<string>
export function toCommandRows(list: readonly { name: string; description: string; argumentHint?: string; aliases?: string[]; builtin?: boolean }[]): CommandRow[]
export function slashQuery(text: string): string | null
export interface CommandGroup { title: string | null; rows: CommandRow[] }
export function matchCommands(rows: readonly CommandRow[], query: string): CommandGroup[]
export function refusedCommand(text: string): string | null

// src/main/sessions/commandCatalog.ts
export const COMMANDS_STALE_MS = 600_000
export interface CommandCatalog {
  get(key: string): { rows: CommandRow[]; at: number } | undefined
  set(key: string, rows: CommandRow[]): void
  isStale(key: string): boolean
  inFlight(key: string): boolean
  begin(key: string, abort: AbortController): void
  end(key: string): void
  failed(key: string): boolean
  setFailed(key: string, failed: boolean): void
  abortAll(): void
}
export function createCommandCatalog(now: () => number): CommandCatalog

// src/main/sessions/commandList.ts
export const COMMAND_LIST_TIMEOUT_MS = 45_000
export interface CommandListDeps {
  run: Pick<SdkQueryHandle, 'supportedCommands' | 'mcpServerStatus' | 'close'>
  onRows(rows: CommandRow[]): void
  onFailed(reason: string): void
  sleep(ms: number): Promise<void>
  now(): number
  cleanup(): void   // runFiles.remove(id)
}
export function runCommandList(deps: CommandListDeps): Promise<void>

// src/main/sessions/sdkClient.ts: SdkQueryHandle, realSdkClient
supportedCommands(): Promise<SlashCommand[]>   // q.supportedCommands()

// src/renderer/src/chat/slashMenuLogic.ts
export function wrapHighlight(current: number, delta: 1 | -1, count: number): number
export function argHintLine(text: string, rows: readonly CommandRow[]): string | null
export function isMenuOpen(input: { armed: boolean; dismissed: boolean; blocked: boolean; focused: boolean; text: string }): boolean

// src/renderer/src/chat/useCommands.ts
export function useCommands(draftKey: string, open: boolean): CommandList

// src/renderer/src/chat/SlashMenu.tsx
export function SlashMenu(props: { list: CommandList; groups: CommandGroup[]; highlight: number; onHighlight(index: number): void; onPick(row: CommandRow): void }): React.JSX.Element
```

IPC, `src/main/ipc/sessions.ts`: `commands: async (id, opening) => sessionManager().commands(parseId(id), opening === true)`.

Fakes. `devFakeSdk.ts`: `supportedCommands` answers `FAKE_COMMANDS`: `compact` (builtin, `Compact the conversation`), `context` (builtin, `Show context usage`), `clear` (builtin), `model` (builtin), `shared:fake-skill` (`<file>`, `A fake skill`), `fake-plugin:review` (`Reviews code`), `fx:hello (MCP)` (`A fake prompt`). `tests/fakes/fakeSdk.ts`: `commands: SlashCommand[] = []`, `commandsCalls = 0`, `commandsError: Error | null = null`, the same pattern as `models` at lines 75-84.

## Decisions

Follows 62, 63 (setup per session), 64 (`shared:` names show as they are), 76 (no process for an empty session until a send; a list-only process is not that session's process), 80 (run files, deleted at the end), 99 (⌘T), 124 (refused send), 138 (panel data stays in memory). All below were asked of waldo on 2026-11-06.

| P | Choice | waldo's answer |
|---|---|---|
| P1 | List content | All commands the session can run, no subagents |
| P2 | No process running | A list-only process, closed after reading; cached |
| P3 | Pick | Inserts `/name `; you send |
| P4 | Command output in the chat | No `translate.ts` change, one pinning test (his first answer, "show it", rested on a wrong reading that the probe corrected, and he revised it) |
| P5 | Trigger | Only at the start of the message; closes at the first space |
| P6 | Order with only `/` | Two groups, `Skills and commands` first, then `Built-in`, A-Z |
| P7 | Matching | Name, then description, case-insensitive; no fuzzy |
| P8 | `/clear`, `/reset`, `/new` | Probe first; it showed a new session id. So hidden, and refused when typed |
| P9 | Look | Popover above the composer, 8 rows, one line per row |
| P10 | Esc and no match | Esc closes and keeps the text; `No matching commands`, and Enter sends |
| P11 | Cache | Memory per profile and folder; older than 10 minutes, one background refresh |
| P12 | Load failure | 45 s, then `Commands could not be loaded.`; the next `/` retries; reason in the log only |
| P13 | List-only setup | The full setup, MCP servers included |
| P14 | Argument hint | A small line above the field |
| P15 | Restored draft | The menu opens only on typing |
| P16 | First-message title | Unchanged |
| P17 | Hide list | All ten: internal, terminal-only, no effect here, out of step with Claunes' UI |
| P18 | Restored chats and Archive | Fixed here: `/name args` plus its stored output |
| P19 | Aliases | Found, ranked like a name; the pick inserts the real name |
| P20 | While narrowing | Flat by rank, no headings |
| P21 | Refusal text | Names what was typed |
| P22 | Parts | 42a main, then 42b menu |
| P23 | Restored sessions (found by 42a, 2026-11-06) | `history.ts` gets the minimal edit (decision 294); `subagentHistory.ts` stays untouched |

## Tests (Red first)

### 42a

- `tests/slashCommands.test.ts`:
  - T1 `toCommandRows`: every name in `HIDDEN_BUILTINS` with `builtin: true` is gone; the same name without `builtin` stays.
  - T2 `toCommandRows`: `__remote-workflow` with `builtin: true` is gone.
  - T3 `toCommandRows`: two rows named `x`, the second `builtin` → one row, `builtin: true`.
  - T4 `toCommandRows`: missing `argumentHint` and `aliases` → `''` and `[]`.
  - T5 `slashQuery`: `/` → `''`; `/co` → `co`; `/co x`, ` /co`, `a/co`, `/co\nx`, `` → `null`.
  - T6 `matchCommands(rows, '')`: `Skills and commands` before `Built-in`, each A-Z; with no custom rows only `Built-in`.
  - T7 `matchCommands`: `rev` with `code-review`, `plugin:review-x`, `z` (description `to review`) → `plugin:review-x`, `code-review`, `z`; one group, title `null`.
  - T8 `matchCommands`: `cost` with `usage` (alias `cost`) → `usage`.
  - T9 `matchCommands`: `COM` matches `compact`; `zzz` → no rows.
  - T10 `refusedCommand`: `/clear`, `/reset now`, `/NEW`, each returned as typed; `/clearly`, `x /clear`, `/compact` → `null`.
- `tests/sessionsCommandCatalog.test.ts`:
  - T11 Fake clock: `isStale` false at 599,999 ms after `set`, true at 600,000.
  - T12 `begin`, `inFlight` true, `end`, false; `abortAll` aborts every begun controller.
- `tests/sessionsCommandList.test.ts` (fake handle, fake `sleep` and `now`):
  - T13 Statuses `pending`, `pending`, `connected`, lists of 46 then 47 → `onRows` twice, 46 then 47; `close` and `cleanup` once.
  - T14 First `supportedCommands` rejects → `onFailed`, no `onRows`, `close` and `cleanup` still once.
  - T15 Second read rejects → `onRows` once, no `onFailed`.
  - T16 Status stays `pending`, `now` passes 45,000 → the loop ends, the second read runs, `close` once.
  - T17 First read never resolves, `now` passes 45,000 → `onFailed`, `cleanup` once.
- `tests/sessionsCommands.test.ts` (fake SDK, temp `CLAUNES_HOME`, harness of `tests/pickersModels.manager.test.ts`):
  - T18 Live run, `commands` set → `ready` with rows; the same call again asks the run again (`commandsCalls` 2).
  - T19 Empty session, `opening: true` → `loading` and exactly one more `sdk.start`, whose options have no `sessionId`, no `resume`, `persistSession: false`.
  - T20 Same, twice while in flight → still one start; two sessions on one profile and folder share it.
  - T21 Empty session, `opening: false`, nothing cached → `loading`, no start.
  - T22 After a list run, `sessions:commands-changed` was emitted and `commands(id, false)` is `ready`.
  - T23 List run failed → `failed`; `opening: false` keeps `failed` with no start; `opening: true` starts again.
  - T24 Cached, fake clock past 10 minutes, `opening: true` → `ready` at once and one background start; at 9 minutes no start.
  - T25 Deleted profile with no process → `failed`, no start.
  - T26 The list run's options through `argvExposure` hold no secret from a fixture MCP config and settings `env`, and `<home>/run/cmdlist-*` is gone after the run.
  - T27 `system/commands_changed` on a live run → the next no-process `commands` for that key returns the pushed rows; a message without an array changes nothing.
  - T28 `send(id, '/clear')` rejects with `/clear does not work here yet. Start a new session with ⌘T.`; no `sdk.start`, no event, `started` still `false`, title unchanged.
  - T29 `send(id, '/new x')` rejects naming `/new`; `send(id, '/compact')` reaches the run.
  - T30 Pinning: an `assistantText(id, 'Not enough', 'm1', '<synthetic>')` on a live run ends up as an `assistant_message` whose text shows through `reduceEvents`.
  - T31 `quitAll` aborts a list run in flight.
- `tests/archiveReplayCommands.test.ts`:
  - T32 `linesToEvents` on a caveat line, a command line for `/context` with empty args, and a `local_command` line → `user_message` `/context`, `assistant_message` with the stdout text, nothing else.
  - T33 The command line with args `world` and the name `/fx:hello (MCP)` → text `/fx:hello (MCP) world`.
  - T34 `local_command` with empty stdout → no message; another `system` line holding `"subtype":"local_command"` only in text content is not a message.
  - T35 A normal user text starting with `<command-name>` but no `/` stays as it is.
  - T36 `readHistory` on a temp transcript with a `/context` command line and its `local_command` line → the restored log holds `/context` and the output. In `tests/archiveReplayCommands.test.ts`, with the helpers of `tests/sessionsHistory.test.ts`. `history.ts` admits `type === 'system' && subtype === 'local_command'` and skips its `message` check for that line, nothing else.

**Mutation 42a:** in `refusedCommand`, remove `new` from the pattern; T10 and T29 must fail.

### 42b

- `tests/chatSlashMenu.test.ts`:
  - T37 `isMenuOpen`: true only with `armed`, not `dismissed`, not `blocked`, `focused`, text `/co`; each flag flipped alone → false; text `/co x` → false.
  - T38 `wrapHighlight`: 0, -1, 3 → 2; 2, 1, 3 → 0; 0, 1, 0 → 0.
  - T39 `argHintLine`: rows `a` hint `<f>`, `a b` hint `<g>`, text `/a b x` → `/a b <g>`; text `/a x` → `/a <f>`; hint empty or text `/a` → `null`.
  - T40 `argHintLine`: name `fx:hello (MCP)` hint `<who>`, text `/fx:hello (MCP) w` → `/fx:hello (MCP) <who>`.
- `tests/chatSlashMenuView.test.ts` (`renderToStaticMarkup`, as `tests/chatComposerDraft.test.ts`):
  - T41 `state: 'loading'`, no rows → `Loading commands…`.
  - T42 `state: 'failed'`, no rows → `Commands could not be loaded.`.
  - T43 `state: 'ready'`, rows, empty groups → `No matching commands`.
  - T44 Two titled groups → both headings; bold `/name`, hint, description, `title` with the full description.
  - T45 The row at `highlight` has `aria-selected="true"`; a single untitled group prints no heading.
  - T46 `Composer` with draft `/co` renders no `.slash-menu` (not armed, B10) and `aria-label="Message"` still there.

**Mutation 42b:** in `isMenuOpen`, drop the `armed` check; T37 must fail.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app (`CLAUNES_AGENTS_APP`). Build a copy first with `scripts/build-app-copy.sh --adhoc`, then pass its path as `SMOKE_APP`.

```sh
export CLAUNES_HOME=$(mktemp -d); mkdir -p "$CLAUNES_HOME/alpha"
CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_STEP_MS=50 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9342   # note the pid it prints
E() { node scripts/eval-window.mjs 9342 "$1"; }
E "window.claunes.accounts.create({label:'Test-Slash-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-Slash', color:'#336699', icon:'T', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/alpha'}).then(s => (window.__s = s.id))"
E "window.claunes.sessions.commands(window.__s, true)"       # S1
sleep 2
E "window.claunes.sessions.commands(window.__s, false)"      # S2
E "window.claunes.sessions.send(window.__s, '/clear').catch(e => e.message)"   # S3
kill <the pid smoke.sh printed>
```

- S1 `state: 'loading'`. S2 `ready`, rows without `clear` and `model`, with `shared:fake-skill` and `fx:hello (MCP)`.
- S3 the message ends in `/clear does not work here yet. Start a new session with ⌘T.`
- 42b adds, with the helpers of slice 32's smoke (`BOX`, `TYPE`), on the session's tab: S4 typing `/` shows `.slash-menu` with both headings. S5 `/rev` shows only `fake-plugin:review`. S6 keydown Enter leaves `/fake-plugin:review ` in the field, no `.slash-menu`, and nothing sent (no new user bubble). S7 pick `shared:fake-skill` shows `.composer-arg-hint` with `/shared:fake-skill <file>`. S8 `/zzz` shows `No matching commands`. S9 keydown Esc on `/co` closes it and keeps the text. S10 the TEST COPY banner is there.

### Manual steps for waldo (not blocking)

- M1 On a real session after deploy: `/compact` on a long conversation shows its result, an MCP prompt from one of your servers runs from the menu, and the first `/` in a new folder with your full setup fills in without an unreasonable wait. Send back the wait in seconds; it goes in `docs/SDK-FACTS.md`. Too slow comes back as a fix.

## Files

**42a owns:** `src/shared/slashCommands.ts`, `src/main/sessions/commandCatalog.ts`, `src/main/sessions/commandList.ts`, `scripts/probe-slash-commands.ts` (fixture only: scratch `HOME` and `CLAUDE_CONFIG_DIR`, no login, the probes A-F of the verification table), `tests/slashCommands.test.ts`, `tests/sessionsCommandCatalog.test.ts`, `tests/sessionsCommandList.test.ts`, `tests/sessionsCommands.test.ts`, `tests/archiveReplayCommands.test.ts`.

**42a edits:** `manager.ts` (`commands`, `startCommandList`, one line each in `send`, `handleMessage`, `quitAll`), `sdkClient.ts` (one method), `devFakeSdk.ts` and `tests/fakes/fakeSdk.ts` (list), `archive/replay.ts` (B8), `sessions/history.ts` (the filter of line 63 and 65, P23), `ipc/sessions.ts` (one line), `contracts.ts` (add only), `docs/SDK-FACTS.md` (append the table's probe facts), `STATUS.md`, `docs/slices/README.md`.

**42b owns:** `src/renderer/src/chat/{slashMenuLogic.ts,SlashMenu.tsx,useCommands.ts}`, `tests/{chatSlashMenu,chatSlashMenuView}.test.ts`.

**42b edits:** `chat/Composer.tsx` (state, `onKeyDown`, `onChange`, focus handlers, two elements), `chat/chat.css` (append; one `position: relative`), `README.md` (B18), `STATUS.md`, `docs/slices/README.md`.

`translate.ts`, the preload and every config dir stay untouched.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke passes; each part's mutation fails its named tests; `README.md` and `STATUS.md` updated; reviewed by `claunes-reviewer` with `LAND`; landed on main, one part at a time.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (Fixture probes ran in the spec session; 42a records them.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
