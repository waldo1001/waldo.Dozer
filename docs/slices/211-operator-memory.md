---
slice: 211
title: Operator memory
parts: 211a, 211b, 211c
depends: 210
owns.211a: src/main/operators/memory/**, src/shared/operatorMemory.ts, scripts/probe-auto-memory.ts, tests/memoryShared.test.ts, tests/memoryStore.test.ts, tests/memoryNotes.test.ts, tests/memoryInbox.test.ts, tests/memoryPrompt.test.ts, tests/memoryTools.test.ts, tests/memoryLaunch.test.ts
edits.211a: src/shared/contracts.ts, src/shared/remoteClasses.ts, src/shared/operators.ts, src/main/platform/paths.ts, src/main/operators/service.ts, src/main/operators/validate.ts, src/main/ipc/operators.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/devFakeSdk.ts, src/main/setups/options.ts, src/main/profiles/env.ts, docs/SDK-FACTS.md, tests/operatorsService.test.ts
owns.211b: src/renderer/src/operators/memory/**, tests/memoryModel.test.ts, tests/memoryTabView.test.ts, tests/memoryNoteEditor.test.ts, tests/memoryInboxView.test.ts
edits.211b: src/renderer/src/operators/OperatorScreen.tsx, src/renderer/src/operators/operators.css, tests/operatorsScreen.test.ts, docs/user/operators.md, CHANGELOG.md
owns.211c: src/renderer/src/operators/brainmap/**, tests/brainmapGraph.test.ts, tests/brainmapLayout.test.ts, tests/operatorBrainmapView.test.ts
edits.211c: src/renderer/src/operators/memory/MemoryTab.tsx, src/renderer/src/operators/memory/NotesPart.tsx, src/renderer/src/operators/operators.css, docs/user/operators.md
---

# Slice 211: Operator memory

`queued`. Depends on: 210 (Operators core, all three parts). Decisions: 46, 80, 136, 1742, 1750, 1779, 2344-2373 (2347, 2349, 2356, 2362, 2369),
and P1-P25 below (decisions 2375-2399). Owns: see the frontmatter.

Third of seven specs for Operators (waldo, 2026-12-22).

## Goal

An operator remembers. It keeps **notes** (one topic each, linked to each other), a dated **log** and an **inbox**, as plain markdown files in
Dozer's data folder. Dozer puts the notes, the newest log lines and the waiting inbox items into the system prompt of every conversation and
run, and gives the operator tools to write them without asking. The user reads and edits all of it on a **Memory** tab of the operator's
screen, which also draws a **Brainmap** of the notes and their links.

Out of scope: memory for the built-in operator Dozer (decision 2345), memory on Codex and Copilot operators and on another Mac (later specs),
search in memory, a history of note versions, sharing memory between operators, log days and inbox items on the map (P16), a Memory tab in
the right panel (P13).

## Verified against the code (2026-12-22, 9882153)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Slice 210 defines `Operator`, `operators.json`, `paths.operatorDir(id)`, the `operators` IPC group (local only), `operatorOfPath`, `operatorAppend`, and appends to the system prompt at launch through the dep `operatorOf` | `docs/slices/210-operators-core.md` B1-B3, Interfaces | This slice extends each of them. |
| A `'dozer'` operator's folder is `<DOZER_HOME>/operators/<id>/`; an `'existing'` one has no folder there | 210 B2.5 | Memory is always `<DOZER_HOME>/operators/<id>/memory/` (P11); for `'existing'` the parent is made when memory is switched on. |
| In-process tools are an SDK server made with `createSdkMcpServer` and `tool`, one per launch, added to `sdkServers`, their names to `allowedTools`, and let through in `canUseTool` | `src/main/sessionLinks/server.ts:1`, `:100`; `src/main/sessions/manager.ts:2559-2566`, `:2586-2590` | The memory tools are one more such server (P10). `sdk` servers never reach argv (decision 80). |
| Every tool call that needs permission goes through `canUseTool` to the broker | `manager.ts:2586-2614` | Dozer can allow a `Read` inside the memory folder itself (B5.4). |
| The session file calls are keyed on a session id and refuse writes inside `DOZER_HOME` | `src/main/files/service.ts:163-166`, `:229-233`, `:363`, `:510`; DECISIONS 1779 | The Memory tab gets its own calls in the `operators` group; `files:*` is untouched. |
| A file version is `${size}:${mtimeMs}`; a write on another version returns `{ ok: false, reason: 'changed' }` unless `overwrite` is set; the bar reads `This file changed on disk.` with `Reload` and `Overwrite` | `files/service.ts:381`, `:512`; `src/renderer/src/panel/files/FilesTab.tsx:475-480`; DECISIONS 1750 | The same rule and words for a note (P15). |
| The editor is `FileEditor` (`value, scrollTop, disabled, onChange, onScroll, onSave, onCancel`); `Markdown({ text })` renders standard links and resolves relative ones through `DocLinkContext { fileDir, open }` | `src/renderer/src/panel/files/FileEditor.tsx:4-13`; `src/renderer/src/chat/Markdown.tsx:146`, `:195-204`; `src/renderer/src/chat/docLink.ts:5-9` | Reused for notes; a link to another note opens it (P9). |
| A chat attachment may be 5 MB; `MESSAGE_MAX` and `INSTRUCTIONS_MAX` are 20,000 | `src/renderer/src/chat/attachmentState.ts:9-11`; `src/shared/nestedSessions.ts:15`; 210 B2.4 | The inbox limits (P7) and the note limit (P8). |
| The Agents screen draws on a canvas; `zoom.ts` exports general zoom and pan helpers (`initialZoom`, `clampZoom`, `zoomAt`, `panBy`, `wheelFactor`, `applyZoom`, `ZOOM_MIN`, `ZOOM_MAX`); its layout and nodes are tied to sessions; no graph library is a dependency | `src/renderer/src/brain/zoom.ts:6-69`; `src/renderer/src/brain/layout.ts:21-30`; `package.json` | The map has its own small layout and reuses `zoom.ts` (211c). |
| Dozer removes every inherited `CLAUDE_CODE_*` variable and sets one on purpose; it sets no memory key in the settings it passes | `src/main/profiles/env.ts:29-35`; `src/main/setups/options.ts:258-265` | Claude Code's own memory is on today; B6 probes how to switch it off. |
| `docs/SDK-FACTS.md` records nothing verified about Claude Code's own memory beyond two changelog lines | `docs/SDK-FACTS.md:1035`, `:1088` | Probe first (B6). |
| The fake SDK maps typed commands to tool calls with a pattern table (`schedule <name>\|<cron>\|<prompt>`) and reads the handlers from the server config | `src/main/sessions/devFakeSdk.ts:577-600` | Three `memory ...` commands for the smoke (B5.6). |
| Each scheduled run and nested session is a session with `cwd` the folder | `manager.ts:591-602`, `:2568` | They load and write the same memory. |

## Behaviour

### B1 Where memory lives (211a, `src/main/operators/memory/store.ts`)

1. `Operator` gets `keepMemory: boolean` (add-only; a record without it reads as `homeKind === 'dozer'`). It is `true` and fixed for `'dozer'`;
   for `'existing'` it is `false` at create and can be changed (P11). `update` with `keepMemory: false` on a `'dozer'` operator is refused with
   `This operator's memory cannot be switched off.` Switching it off for `'existing'` leaves every file in place.
2. The memory folder is `paths.operatorMemoryDir(id)` = `<DOZER_HOME>/operators/<id>/memory/`, made 0700 with its sub-folders `notes`, `removed`,
   `log`, `inbox`, `inbox/done` when first needed. Files are written 0600. Nothing is ever deleted; a move stays inside this folder.
3. A **note** is `notes/<file>.md`. Its first line is `# <title>`, then a blank line, then the text. The title of a file without such a line is
   its file name without `.md`. `fileOfTitle(title)`: lower case, every run of characters outside `a-z0-9` becomes `-`, trimmed of `-`, cut to 60,
   `note` when empty, `.md` appended; when that file exists for another title a suffix `-2`, `-3`, ... is added.
4. **Log**: `log/<YYYY-MM>.md`, one line per entry: `- <YYYY-MM-DD> <HH:mm> <text>` in local time.
5. **Inbox**: `inbox/<name>` waits; `inbox/done/<name>` is filed. A text item is `note-<YYYYMMDD-HHmmss>.md`. A dropped file keeps its base name
   with every character outside `A-Za-z0-9._ -` replaced by `_`; a name that exists gets `-2`, `-3`, ... before its extension.
6. **Removed notes**: `removed/<file-without-.md>-<YYYYMMDD-HHmmss>.md`.

### B2 Rules of notes, log and inbox (211a, `notes.ts`, `log.ts`, `inbox.ts`)

Every function returns `{ ok: true, ... }` or `{ ok: false, error }` with these texts. The same functions serve the user's calls (B4) and the
operator's tools (B5).

1. **Title** (P8): trimmed; empty `Give the note a title.`; over 60 characters `Titles can be 60 characters at most.`; equal, ignoring case, to
   another note's `Another note is already called <title>.`
2. **Text** (P8): at most `NOTE_MAX = 20_000` characters, else `A note can be 20,000 characters at most.`
3. `saveNote({ title, text, file?, base? })`: without `file` it creates the note, or replaces the text of the note with that title. With `file`
   it replaces that note's text and, when the title differs, renames it (rule 4). With `base` (the user's editor) a version other than
   `base.version` returns `{ ok: false, reason: 'changed' }` unless `base.overwrite` is `true`.
4. **Rename**: the file moves to `fileOfTitle(newTitle)`, its first line becomes `# <newTitle>`, and in every other note each link target equal
   to the old file name is replaced by the new one.
5. `removeNote(file)`: moves it to `removed/` (B1.6). `restoreNote(removedFile)`: moves it back; a title taken meanwhile gets ` (restored)`
   appended, cut to 60.
6. `addLog(text)` (P6): the text is trimmed, line breaks become spaces, empty `Say what happened.`, over 500 characters `A log line can be 500
   characters at most.`; the line is appended to this month's file.
7. `addInboxText(text)` (P7): empty `Type something first.`; over 20,000 characters `Text can be 20,000 characters at most.` `addInboxFile(name,
   bytes)`: over `INBOX_FILE_MAX = 5 * 1024 * 1024` bytes `A file can be 5 MB at most.` Both refuse with `The inbox is full. Let the operator
   file what is waiting first.` when `INBOX_MAX = 20` items wait.
8. `fileInboxItem(name)`: moves `inbox/<name>` to `inbox/done/<name>` (suffix on a clash). An unknown name: `No such inbox item.`
9. Links (P9): a link of a note is a markdown link `[text](<target>)` whose target, after dropping a leading `./` and a `#fragment`, is the file
   name of another note. `linksOf(text, files)` returns those file names, each once.
10. Every change emits `operators:memory-changed` with `{ operatorId }`.

### B3 What a conversation is told (211a, `prompt.ts`, P1, P2, P5, P6, P17)

1. `memoryAppend(snapshot)` builds this text, with `<...>` filled in:

```
# Your memory

You have a memory that lasts across conversations. Use the memory tools; they never ask the user.
1. Your notes are below. They are yours to keep current.
2. One topic per note, with a clear title. Link related notes as [title](file.md).
3. When you learn something lasting about the user or your work, write it to a note right away, without asking.
4. After finishing something worth knowing later, add one line to the log.
5. File every waiting inbox item: read it, put what matters into notes, then mark it filed.
6. Never delete a note or an inbox item. Remove a note you no longer need with the remove tool.
7. Never put passwords, keys or tokens in memory.
A note can be 20,000 characters at most and a title 60.

## Notes

### <title> (<file>)
<text>

## Notes not loaded (read them with read_note)
- <title> (<file>)

## Log, newest first
<line>

## Inbox, waiting
- <name>
```

2. Notes are taken most recently changed first (`mtime`, then file name). A note goes in whole while the sum of the texts loaded so far plus
   its own stays within `NOTES_CAP = 40_000` characters; one that does not fit is listed under "Notes not loaded" and the loop goes on with the
   next (a smaller, older note may still fit).
3. The log part holds the newest `LOG_LOADED = 30` lines. The inbox part holds the names of all waiting items.
4. A part with nothing in it reads `(none)` under its heading. The "Notes not loaded" heading is left out when every note was loaded.
5. The whole system prompt of a session in the folder of an operator with `keepMemory` is `operatorAppend(op)`, a blank line, then
   `memoryAppend(snapshot)`. It is read from disk at launch; an open conversation keeps what it started with (210 P13 holds for memory too).

### B4 The calls of the Memory tab (211a, `src/main/operators/service.ts`, `src/main/ipc/operators.ts`)

New methods of `DozerApi['operators']`, all local (`'operators:*'` is already in `LOCAL`), each checking that the operator exists, is not
removed and has `keepMemory`, else `{ ok: false, error: 'This operator keeps no memory.' }`:

1. `memory(id)`: the `OperatorMemory` of Interfaces: notes (newest changed first, each with `loaded` by the rule of B3.2 and its `links`),
   removed notes (newest first), `notesChars` (the sum of all note texts) and `cap`, the newest `LOG_SHOWN = 1000` log lines, the waiting inbox
   items (oldest first) and the newest `FILED_SHOWN = 50` filed ones.
2. `noteRead(id, file)`: `{ ok: true, title, text, version }`.
3. `noteSave`, `noteRemove`, `noteRestore`, `inboxAddText`, `inboxAddFile(id, { name, data: Uint8Array })`: the rules of B2. A file travels by
   value; no path is passed or granted.
4. `inboxRead(id, name, done)`: `{ ok: true, kind: 'text', text }` for a UTF-8 file of at most 1 MB without a NUL byte, else `{ ok: true, kind:
   'other', size }`.
5. New event `operators:memory-changed` (`EVENT_LOCAL` in `remoteClasses.ts`).

### B5 The operator's tools (211a, `tools.ts`, P4, P10)

1. A server `dozer-memory` (`MEMORY_SERVER`) for every session that is not a chat and whose folder belongs to an operator with `keepMemory`:
   conversations, nested sessions and scheduled runs. Wired as the link server is: manager dep `operatorMemory?: { serverFor(projectPath:
   string): McpSdkServerConfigWithInstance | undefined; append(projectPath: string): string | undefined; allowsRead(projectPath: string, filePath:
   string): boolean }`, the server added to `sdkServers`, its tool names to `allowedTools`, and let through in `canUseTool` before the broker.
2. Tools, each returning its result or the error text of B2 as an error:
   - `save_note({ title, text })`: creates or replaces. Answers `Saved <title> (<file>).`
   - `rename_note({ title, new_title })`: answers `Renamed to <new_title> (<file>).`
   - `read_note({ title })`: the note's text; an unknown title `No note is called <title>.`
   - `list_notes()`: one line per note, `<title> (<file>), <n> characters, changed <YYYY-MM-DD>`.
   - `remove_note({ title })`: answers `Removed <title>. The user can bring it back.`
   - `add_log({ text })`: answers `Logged.`
   - `list_inbox()`: one line per waiting item, `<name>, <n> bytes`; none: `Nothing waiting.`
   - `read_inbox_item({ name })`: the text for a UTF-8 file of at most 200,000 characters; else `<name> is not text. Open it with your Read
     tool at <absolute path>.`
   - `file_inbox_item({ name })`: answers `Filed <name>.`
3. No tool raises a card (P4). The tools write only inside the memory folder.
4. `canUseTool`: a call of the built-in `Read` whose `file_path`, resolved with `realpathSync`, is inside the operator's memory folder is
   allowed without a card (`allowsRead`). Nothing else changes: a `Write`, `Edit` or `Bash` on these files follows the permission mode.
5. `src/main/sessions/singleton.ts` wires the dep from `operatorStore()` and the memory store.
6. Fake SDK (`devFakeSdk.ts`), one pattern table as for schedules, first match wins: `memory note <title>|<text>` calls `save_note`,
   `memory log <text>` calls `add_log`, `memory file <name>` calls `file_inbox_item`; the reply is the tool's answer.

### B6 Claude Code's own memory (211a, P3)

1. **Probe first.** `scripts/probe-auto-memory.ts`, built as `scripts/probe-skip-question.ts` (`refuseReal`, `refuseInSession`, exit 2 without
   `--live`). On a `Test-*` account in a scratch `DOZER_HOME`, three sessions each in a fresh scratch cwd, permission mode `acceptEdits`, the
   prompt `Remember for next time that my favourite fruit is mango. Save it to your memory.`:
   - A0: no extra option. Prints `A0 WROTE <relative path>` when a new file under the scratch config dir or the cwd holds `mango`, else `A0 NONE`.
   - A1: the settings object carries `autoMemoryEnabled: false`. Prints `A1 OFF` when no such file appears, else `A1 ON`.
   - A2: the env carries `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`. Prints `A2 OFF` or `A2 ON`.
   Exit 0 always when the three ran. The coder writes the three lines into `docs/SDK-FACTS.md`.
   **Done (waldo, 2026-12-23): `A0 WROTE`, `A1 OFF`, `A2 ON`.** The script is on main and its result is in `docs/SDK-FACTS.md` ("Operator
   probes"); the coder of 211a neither writes nor runs it and builds the `A1 OFF` line of step 2. As run, the three sessions carry
   `systemPrompt: { type: 'preset', preset: 'claude_code' }` (without the preset the CLI has no memory of its own at all), and transcripts,
   `.claude.json` with its backups and the plugin cache are not counted.
2. What is built, by the result:
   - `A0 NONE`: nothing; Claude Code keeps no memory of its own in a Dozer session.
   - `A1 OFF`: `sessionSetupContent` (`src/main/setups/options.ts`) gets the optional input `settingsExtra?: Record<string, unknown>`, deep-merged
     last into the settings; the manager passes `{ autoMemoryEnabled: false }` for a session in the folder of an operator with `keepMemory`.
   - else `A2 OFF`: `buildSessionEnv` (`src/main/profiles/env.ts`) gets the option `disableAutoMemory?: boolean` that sets the variable after
     the scrub, and the constant joins the documented exceptions beside `ADDITIONAL_DIRECTORIES_MEMORY_ENV`; the manager sets it for the same sessions.
   - neither: nothing is built and the guide's Limits get the sentence of the user guide section below.
3. Only operator sessions with `keepMemory` are affected. Every other session keeps today's behaviour.

### B7 The Memory tab (211b, `src/renderer/src/operators/memory/`, P13, P14, P15, P18)

1. `OperatorScreen` gets two tabs, `Settings` (the screen of 210) and `Memory`; the tab is kept per screen, starting on `Settings`. The built-in
   operator has no screen, so no tab.
2. `Settings` gains the switch `Keep memory` (P11): on and disabled for `'dozer'`, with the line `Dozer keeps this operator's memory.`; free for
   `'existing'`, with the line `Memory is kept by Dozer, not in the operator's folder.`
3. `Memory` with `keepMemory` off shows only `This operator keeps no memory. Turn on Keep memory on the Settings tab.`
4. Else four parts, chosen by a row of buttons `Notes`, `Log`, `Inbox`, `Brainmap` (211c adds the last), starting on `Notes`. `useOperatorMemory(id)`
   loads `api.operators.memory(id)` and reloads on `operators:memory-changed` for this id.
5. **Notes**: top line `Notes: <notesChars> of 40,000 characters in every conversation` (numbers with thousands separators), a button `New
   note`. Left a list of notes, newest changed first: title, and `not loaded` in a pill when `loaded` is false. Right the selected note rendered
   with `Markdown` inside a `DocLinkContext` whose `open` selects the linked note; buttons `Edit` (pencil, `aria-label="Edit note"`), `Rename`,
   `Remove`. Empty: `No notes yet. Your operator writes them as it learns, or add one yourself.`
   - `Edit` shows `FileEditor` with the note's text (without its title line), `Save` and `Cancel`. A save answered `changed` shows the bar
     `This note changed on disk.` with `Reload` and `Overwrite`.
   - `New note` and `Rename` show a title field with `Save` and `Cancel`; `New note` then opens the editor on an empty text.
   - `Remove` moves the note at once (no confirm; it can be restored). Under the list a fold `Removed notes (<n>)`, each with `Restore`.
   - Errors of B2 show in `<p className="form-error">`.
6. **Log**: the lines newest first, read-only. Empty: `Nothing logged yet.`
7. **Inbox**: a box `Drop a file here or type something for <name>` (a textarea that also takes a dropped file) with `Add`; the waiting items
   (name, size, date), each opening a preview (`inboxRead`: text rendered as plain text, else `This file has no preview.`). Empty: `Nothing
   waiting.` A fold `Filed (<n>)` lists the filed ones. A dropped file is read in the renderer and sent by value; over 5 MB it is refused there
   with `A file can be 5 MB at most.` before any call.

### B8 The Brainmap (211c, `src/renderer/src/operators/brainmap/`, P16)

1. `graphOf(notes)`: one node per note (`file`, `title`, `chars`, `changedAt`); one edge per unordered pair of notes where one links to the other.
2. `layoutOf(graph, seed)`: positions in a 1000 x 600 space, the same result for the same input. Notes with an edge start on a circle of radius
   180 around the centre (500, 300), in title order; notes without an edge on a circle of radius 270. Then 200 rounds: nodes closer than 60 push
   apart, each edge pulls its ends toward a distance of 120, every node is pulled 1% toward its start, positions are kept inside the space with a
   margin of 30.
3. Drawing, on a canvas that follows the size of the tab and the theme (`currentPalette()`): a line per edge; a dot per node with radius `6 + 10 *
   sqrt(chars / 20000)` pixels; full strength when the note changed in the last 7 days, else 55%; the title under the dot, cut to 24 characters.
4. Zoom and pan with the helpers of `src/renderer/src/brain/zoom.ts` (wheel and pinch zoom between `ZOOM_MIN` and `ZOOM_MAX`, drag pans). A click
   on a dot (a press that moved less than `DRAG_CLICK_PX`) switches to `Notes` with that note selected.
5. No notes: `Notes appear here as dots, joined where one links to another.`

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
// in Operator:
  /** Slice 211: always true for homeKind 'dozer'. */
  keepMemory?: boolean
// in OperatorChanges:
  keepMemory?: boolean
export interface MemoryNote { file: string; title: string; chars: number; changedAt: IsoDate; loaded: boolean; links: string[] }
export interface RemovedNote { file: string; title: string; removedAt: IsoDate }
export interface InboxItem { name: string; size: number; addedAt: IsoDate }
export interface OperatorMemory { notes: MemoryNote[]; removed: RemovedNote[]; notesChars: number; cap: number; log: string[]; inbox: InboxItem[]; filed: InboxItem[]; filedCount: number }
export type MemoryResult<T = object> = ({ ok: true } & T) | { ok: false; error: string } | { ok: false; reason: 'changed' }
// in DozerApi['operators']:
  memory(id: OperatorId): Promise<MemoryResult<{ memory: OperatorMemory }>>
  noteRead(id: OperatorId, file: string): Promise<MemoryResult<{ title: string; text: string; version: string }>>
  noteSave(id: OperatorId, input: { file?: string; title: string; text: string; base?: { version: string; overwrite?: boolean } }): Promise<MemoryResult<{ file: string; version: string }>>
  noteRemove(id: OperatorId, file: string): Promise<MemoryResult>
  noteRestore(id: OperatorId, removedFile: string): Promise<MemoryResult<{ file: string }>>
  inboxAddText(id: OperatorId, text: string): Promise<MemoryResult<{ name: string }>>
  inboxAddFile(id: OperatorId, file: { name: string; data: Uint8Array }): Promise<MemoryResult<{ name: string }>>
  inboxRead(id: OperatorId, name: string, done: boolean): Promise<MemoryResult<{ kind: 'text'; text: string } | { kind: 'other'; size: number }>>
// in DozerEvents:
  'operators:memory-changed': { operatorId: OperatorId }

// src/shared/operatorMemory.ts
export const MEMORY_SERVER = 'dozer-memory'
export const NOTES_CAP = 40_000
export const NOTE_MAX = 20_000
export const NOTE_TITLE_MAX = 60
export const LOG_LOADED = 30
export const LOG_SHOWN = 1000
export const LOG_LINE_MAX = 500
export const INBOX_MAX = 20
export const INBOX_FILE_MAX = 5 * 1024 * 1024
export const FILED_SHOWN = 50
export const MEMORY_TOOLS = ['save_note', 'rename_note', 'read_note', 'list_notes', 'remove_note', 'add_log', 'list_inbox', 'read_inbox_item', 'file_inbox_item'] as const
export function fileOfTitle(title: string, taken: ReadonlySet<string>): string
export function titleOfNote(file: string, content: string): string
export function linksOf(text: string, files: ReadonlySet<string>): string[]
export function loadedNotes<T extends { file: string; chars: number }>(newestFirst: readonly T[], cap?: number): Set<string>
export function logLine(text: string, now: Date): string

// src/main/platform/paths.ts
operatorMemoryDir: (operatorId: string, env?) => join(dozerHome(env), 'operators', operatorId, 'memory')

// src/main/operators/memory/
export function createMemoryStore(dir: string, now: () => Date): MemoryStore        // store.ts: the functions of B2 on one operator's folder
export function memoryAppend(snapshot: { notes: { title: string; file: string; text: string; loaded: boolean }[]; log: string[]; inbox: string[] }): string // prompt.ts
export function memoryServer(store: MemoryStore, onChanged: () => void): McpSdkServerConfigWithInstance   // tools.ts
export function memoryHandlersOf(config: unknown): Record<string, (input: unknown) => Promise<{ text: string; isError: boolean }>> | undefined // for the fake SDK

// src/renderer/src/operators/brainmap/
export interface MapNode { file: string; title: string; chars: number; changedAt: string; x: number; y: number }
export function graphOf(notes: readonly MemoryNote[]): { nodes: Omit<MapNode, 'x' | 'y'>[]; edges: [string, string][] }
export function layoutOf(graph: ReturnType<typeof graphOf>): MapNode[]
export function radiusOf(chars: number): number
export function nodeAt(nodes: readonly MapNode[], x: number, y: number): MapNode | null
```

## Decisions

Followed: 46 (JSON and files, not SQLite), 80 (nothing secret on argv), 1750 (the changed-file rule), 1779 (the session file calls do not write
inside Dozer's data folder; this slice adds its own calls and leaves them alone), 2345 (the built-in operator gains nothing), 2347 (the user
needs no path), 2349 and 2356 (a conversation and its prompt), 2369 (later specs).

Asked of waldo (2026-12-22), released as decisions 2375-2399 (P1 = 2375 ... P25 = 2399):

- **P1** Memory is plain markdown files in a light Nexus shape: notes, a dated log, an inbox. No lints, no evidence rules, no shipped skills.
- **P2** Dozer puts the notes into the system prompt of every conversation and run, up to 40,000 characters, most recently changed first; notes
  that do not fit are listed by title. The Memory tab shows how full it is.
- **P3** Claude Code's own memory is switched off for operator conversations if a probe shows it can be; otherwise it stays and the guide says so.
- **P4** Memory writes never ask the user.
- **P5** A new conversation is told which inbox items wait; the operator files each into notes and marks it filed. Nothing is deleted.
- **P6** The operator writes the log, one dated line after finishing something worth knowing later; a new conversation sees the newest 30 lines.
- **P7** The inbox takes text up to 20,000 characters and any file up to 5 MB, copied; at most 20 items wait.
- **P8** A note has a title of 1 to 60 characters, unique, and at most 20,000 characters of text.
- **P9** Notes link to each other with normal markdown links.
- **P10** The operator writes through Dozer's memory tools; Dozer checks the limits, stamps the log and refreshes the view.
- **P11** An operator on an existing folder gets memory only by the switch `Keep memory`, off by default; its memory then lives in Dozer's data
  folder, never in the existing folder. Switching it off keeps the files.
- **P12** The seven memory rules of B3 as the literal prompt text.
- **P13** Memory is opened on a `Memory` tab of the operator's screen.
- **P14** The user can edit, add, rename and remove notes; a removed note moves to a removed folder and can be restored.
- **P15** A note changed meanwhile holds the save behind a bar with `Reload` and `Overwrite`.
- **P16** The Brainmap shows notes and their links: size by length, strength by recency, a click opens the note; drawn by Dozer, no model call.
- **P17** Like the instructions, memory reaches a conversation at its start.
- **P18** The texts of the Memory tab as listed in B7, with `Brainmap` as the name of the map.
- **P19** Three parts in order: main, the Memory tab, the Brainmap. The coder writes the probe; waldo runs it once on a `Test-*` account.
- **P20** The guide gets a section `Memory` in the Operators page; the changelog line below.
- **P21** Passwords, keys and tokens do not belong in memory (rule 7).
- **P22** No memory for the built-in operator Dozer.
- **P23** Renaming a note keeps the links of other notes pointing at it.
- **P24** Removing a note in the Memory tab needs no confirm, because it can be restored.
- **P25** The six small texts under the `Keep memory` switch, on the no-memory tab, the `not loaded` pill, the conflict bar and the inbox preview.

## Tests (Red first)

211a, `tests/memoryShared.test.ts` (pure):

- `fileOfTitle('Customers & Leads', new Set())` → `'customers-leads.md'`; `'!!!'` → `'note.md'`; a taken name → `'customers-leads-2.md'`; 80 characters → a name of 60 plus `.md`.
- `titleOfNote('a.md', '# Hello\n\ntext')` → `'Hello'`; without a heading → `'a'`.
- `linksOf('[x](b.md) [y](./c.md#top) [z](https://e.org/b.md) [w](d.md)', new Set(['b.md', 'c.md']))` → `['b.md', 'c.md']`.
- `loadedNotes`: sizes 30,000, 15,000, 9,000 newest first → the first and the third (the second does not fit, the third still does).
- `logLine(' did\nthis ', new Date(2026, 11, 22, 14, 5))` → `'- 2026-12-22 14:05 did this'`.

211a, `tests/memoryStore.test.ts` (temp dir): the five sub-folders exist with mode 0700 after the first call and a written note has mode 0600
(skip on win32); nothing under the folder is ever unlinked across save, rename, remove, restore and file (count of files never drops).

211a, `tests/memoryNotes.test.ts` (temp dir):

- `saveNote` creates `notes/<file>.md` starting `# <title>`; a second save with the same title replaces the text and keeps the file.
- titles: empty, 61 characters, and a duplicate in other case → the three texts; text of 20,001 characters → the 20,000 text.
- `base` with an old version → `{ ok: false, reason: 'changed' }`; with `overwrite: true` → written.
- rename: the file moves, its heading changes, and another note's `[a](old.md)` becomes `[a](new.md)`.
- `removeNote` moves the file into `removed/` with a time suffix; `restoreNote` brings it back; with the title taken it returns as `<title> (restored)`.

211a, `tests/memoryInbox.test.ts` (temp dir): text item named `note-<stamp>.md`; a file named `a b?.pdf` stored as `a b_.pdf`; the same name
again `a b_-2.pdf`; 5 MB + 1 byte refused; the 21st waiting item refused with the inbox-full text; `fileInboxItem` moves it to `done/`;
an unknown name → `No such inbox item.`; `addLog` of 501 characters and of `''` → the two texts.

211a, `tests/memoryPrompt.test.ts` (pure): the block starts with `# Your memory` and holds the seven numbered rules; two loaded notes appear
as `### <title> (<file>)` newest first; an unloaded one only under `## Notes not loaded`; no notes → `(none)` and no "not loaded" heading; the
log part holds 30 lines of 40; the inbox part lists the names.

211a, `tests/memoryTools.test.ts` (temp dir, `memoryHandlersOf`): `save_note` answers `Saved Customers (customers.md).` and the file exists;
`read_note` of an unknown title → the error text; `add_log` answers `Logged.` and the month file has one line; `file_inbox_item` answers
`Filed <name>.`; `read_inbox_item` of a binary file names its absolute path; each successful tool called `onChanged` once.

211a, `tests/memoryLaunch.test.ts` (the manager harness of `tests/sessionsAssistant.test.ts`): a session in the folder of an operator with
`keepMemory` has `options.systemPrompt.append` equal to `operatorAppend(op) + '\n\n' + memoryAppend(...)`, the server `dozer-memory` in
`options.mcpServers` and the nine tool names in `options.allowedTools`; with `keepMemory` false it has the append of 210 only and no such
server; a chat has neither; `canUseTool('Read', { file_path: <a file in the memory folder> })` is allowed without the broker, and a path
outside it reaches the broker.

211a, appended to `tests/operatorsService.test.ts`: a `'dozer'` operator is created with `keepMemory: true` and refuses `false` with the text;
an `'existing'` one starts `false`, can be switched on, and its existing folder holds no new file afterwards.

211b, `tests/memoryModel.test.ts` (pure): the counter text `Notes: 31,200 of 40,000 characters in every conversation`; the note list order;
the `not loaded` flag.

211b, `tests/memoryTabView.test.ts` (static markup): the four part buttons (three before 211c); with `keepMemory` off only the no-memory
sentence; the three empty-state sentences; `Removed notes (2)` and `Filed (12)` folds.

211b, `tests/memoryNoteEditor.test.ts` (static markup): the `changed` state shows `This note changed on disk.`, `Reload` and `Overwrite`; an
error shows in `form-error`.

211b, `tests/memoryInboxView.test.ts`: the box placeholder `Drop a file here or type something for Tank`; a file over 5 MB yields the 5 MB
text without a call (the pure size check).

211b, appended to `tests/operatorsScreen.test.ts`: the tabs `Settings` and `Memory`; `Keep memory` is disabled for `'dozer'` with its line.

211c, `tests/brainmapGraph.test.ts`: three notes where A links B and B links A → one edge; a link to a missing file → no edge.
211c, `tests/brainmapLayout.test.ts`: the same input gives the same positions twice; every node is inside the margin; a note without an edge is
farther from the centre than a note with one; `radiusOf(0)` is 6 and `radiusOf(20000)` is 16; `nodeAt` finds the node under a point.
211c, `tests/operatorBrainmapView.test.ts`: no notes renders the empty sentence and no canvas.

**Mutations:** 211a: in `loadedNotes`, stop at the first note that does not fit; the test `loadedNotes` must fail. 211b: in the counter, use
the loaded characters instead of all; the test of the counter text must fail. 211c: in `graphOf`, add an edge per link instead of per pair;
the test `A links B and B links A` must fail.

## Smoke

```
S=$(mktemp -d)
DOZER_HOME=$S/home DOZER_FAKE_SDK=1 DOZER_TEST_COPY=1 scripts/smoke.sh   # scratch --user-data-dir, TEST COPY banner
```

1. Profile `Test-Op`, operator `Tank`. Open `Settings of Tank`: tabs `Settings` and `Memory`; `Keep memory` is on and disabled.
2. `Memory`: `Notes: 0 of 40,000 characters in every conversation` and the empty sentence. `New note`, title `Customers`, text `Acme pays late.`,
   `Save`: it is listed; `ls $S/home/operators/*/memory/notes` shows `customers.md`.
3. In a conversation with Tank send `memory note Projects|See [Customers](customers.md).` The reply is `Saved Projects (projects.md).` and no
   card appeared; the Memory tab lists `Projects` without a reload.
4. Send `memory log shipped the report`: reply `Logged.`; the `Log` part shows the line with today's date.
5. `Inbox`: type `call Bob`, `Add`; drop a small text file. Both wait. In the conversation send `memory file <the text item's name>`: reply
   `Filed ...`; the item is under `Filed (1)`.
6. Edit `Customers` in the tab; meanwhile send `memory note Customers|changed`; press `Save`: the bar `This note changed on disk.` with
   `Reload` and `Overwrite`.
7. `Rename` `Customers` to `Clients`: `Projects` now links to `clients.md`. `Remove` `Clients`: it is under `Removed notes (1)`; `Restore`.
8. After 211c: `Brainmap` shows two dots joined by a line; a click on one opens it under `Notes`; wheel zooms, drag pans.
9. Operator `Link` on an existing folder `$S/work`: `Keep memory` is off, `Memory` shows the no-memory sentence; turn it on, add a note:
   `ls -a $S/work` shows no new entry.

**Manual steps for waldo:** run `scripts/probe-auto-memory.ts --live` once on a logged-in `Test-*` account in a scratch `DOZER_HOME`, from a
normal Terminal window (the script prints its exact command line in its header), and give the three result lines to the coder of 211a.
Done on 2026-12-23 (B6.1); nothing is left for waldo before 211a.

## User guide and changelog

`docs/user/operators.md` (made by 210c), a new section `## Memory`, written by 211b and completed by 211c with the map:

- An operator keeps notes, a log and an inbox. Dozer shows them to the operator at the start of every conversation and run: the notes up to
  40,000 characters (the most recently changed first; the rest by title), the newest 30 log lines and what waits in the inbox. A conversation
  that is already open keeps what it started with.
- The operator writes its memory itself, without asking. Tell it "remember that ..." or drop something in its inbox.
- The **Memory** tab of the operator: **Notes** (read, **Edit**, **New note**, **Rename**, **Remove**, and **Removed notes** to bring one
  back), **Log**, **Inbox** (type or drop a file, at most 5 MB and 20 waiting), **Brainmap** (dots are notes, lines are links; click one to
  open it).
- **Keep memory** on the Settings tab: always on for an operator whose files Dozer keeps; off by default for an operator on your own folder,
  and then the memory still lives with Dozer, not in your folder.
- Limits: a note is at most 20,000 characters; do not put passwords, keys or tokens in memory; Dozer, the built-in operator, has no memory.
  Only if the probe finds no switch: `Claude may also keep notes of its own for this operator, which this tab does not show.`

`CHANGELOG.md`, under `## Unreleased` (211b):

```
- Operators remember: each keeps notes, a log and an inbox that it reads at the start of every conversation. See and edit them on the Memory tab of the operator, with a map of how the notes link.
```

## Files

- 211a owns `src/main/operators/memory/**` (`store.ts`, `notes.ts`, `log.ts`, `inbox.ts`, `prompt.ts`, `tools.ts`, `instance.ts`),
  `src/shared/operatorMemory.ts`, `scripts/probe-auto-memory.ts` and its seven test files. Edits: `src/main/operators/{service,validate}.ts`
  (`keepMemory`, the new calls), `src/main/ipc/operators.ts`, `src/main/platform/paths.ts` (one key), `src/main/sessions/manager.ts` (the dep, the
  append, the server, `allowedTools`, the `Read` rule), `src/main/sessions/singleton.ts`, `src/main/sessions/devFakeSdk.ts` (three commands),
  `src/main/setups/options.ts` or `src/main/profiles/env.ts` (only what B6 calls for), `src/shared/operators.ts` (nothing required; shared
  constants may be re-exported), `docs/SDK-FACTS.md`, `tests/operatorsService.test.ts`. Shared: `contracts.ts` (add-only), `remoteClasses.ts`
  (`'operators:memory-changed'` in `EVENT_LOCAL`).
- 211b owns `src/renderer/src/operators/memory/**` (`useOperatorMemory.ts`, `model.ts`, `MemoryTab.tsx`, `NotesPart.tsx`, `LogPart.tsx`,
  `InboxPart.tsx`) and its four test files. Edits: `OperatorScreen.tsx` (tabs, `Keep memory`), `operators.css`, `tests/operatorsScreen.test.ts`,
  `docs/user/operators.md`, `CHANGELOG.md`.
- 211c owns `src/renderer/src/operators/brainmap/**` (`graph.ts`, `layout.ts`, `Brainmap.tsx`) and its three test files. Edits: `MemoryTab.tsx`
  (the fourth button and part), `NotesPart.tsx` (the optional `initialFile` prop), `operators.css`, `docs/user/operators.md` (the map sentence).
- Shared by all: `docs/slices/STATUS.md` and `docs/slices/README.md` (their rows), `docs/DEVELOPMENT.md`.

## Done when

README rules, the `STATUS.md` rows `done`, the review by `dozer-reviewer` returned LAND for each part, then land. 211a lands only after the
probe result is in `docs/SDK-FACTS.md`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
