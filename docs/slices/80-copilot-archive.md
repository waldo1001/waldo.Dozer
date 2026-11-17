---
slice: 80
title: Copilot history and archive
parts: 80a, 80b
depends: 74
owns.80a: src/main/archive/copy/copilotLayout.ts, src/main/archive/index/copilotEvents.ts, tests/copilotArchiveCopy.test.ts, tests/copilotEventsIndex.test.ts
edits.80a: src/main/archive/copy/{roots,copier,codexLayout,compress,watcher}.ts, src/main/archive/index/{service,indexer}.ts, src/main/db/repositories.ts, tests/copilotAccountGuards.test.ts, tests/codexArchiveCopy.test.ts, docs/COPILOT-FACTS.md
owns.80b: src/main/archive/copilotReplay.ts, tests/copilotArchiveReplay.test.ts
edits.80b: src/main/archive/{replay,export}.ts, src/main/ipc/archive.ts, src/main/sessions/manager.ts, src/main/sessions/copilot/history.ts, src/renderer/src/archive/{model.ts,ArchiveBrowser.tsx}, tests/copilotSessionGuards.test.ts
---

# Slice 80: Copilot history and archive

`now`, released 2026-11-17 under waldo's standing instruction (decisions 845-856; P<n> is decision 844 + n), written 2026-11-17. Depends on: 74 (80b uses `historyEvents` of 74b and edits the manager after 74b and 74c). Decisions: 19, 32, 33,
62, 63, 65, 69, 667, 711, 786, 788, 808-817, 828, 829; P1-P12 below. Owns: see the frontmatter.

Sixth spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 6). waldo, 2026-11-17: "Go autonomous until all is done. Spec and code all,
at your best effort and take your recommended options." Every P below is the spec session's recommendation, accepted under that standing
instruction; each is listed for him to overrule later.

## Goal

Copilot sessions are in Claunes' permanent archive: the conversation files of every session folder in a Claunes Copilot home are copied
byte-exact, their text is searchable, the archive shows them with the `Copilot` tag, Export writes them as Markdown, and a Copilot session found
there (also one made outside Claunes in a Claunes Copilot home) can be resumed on its account while Copilot still has its folder.
Out of scope, by name: `~/.copilot` (never), copying a session back into a Copilot home (row 8, handover), links to Copilot sessions (row 7),
pictures of `session.binary_asset` (the 74 notice stays), the GitHub history sync (decisions 711, 723 keep it off).

## Verified against the code (2026-11-17, commit d7623ca)

| Fact | Where | Consequence |
|---|---|---|
| Copilot accounts are left out of the archive roots; Codex homes are roots with `layout: 'codex'` | `src/main/archive/copy/roots.ts:29-33` | B1.1 adds Copilot roots |
| Two tests pin "no Copilot root" | `tests/copilotAccountGuards.test.ts:80-86`, `tests/codexArchiveCopy.test.ts:223-226` | both are updated in 80a |
| `ArchiveRoot.layout?: 'claude' \| 'codex'`; `archiveDirFor` branches to `codexArchiveDirFor` | `src/main/archive/copy/copier.ts:14-19`, `:38-48` | B1 adds `'copilot'` and a third branch |
| `sourceDirsOf` and `acceptsSource` (used by the importer and the watcher) live in `codexLayout.ts` and know only Claude and Codex | `src/main/archive/copy/codexLayout.ts:45-56`; `importer.ts:66-68`; `watcher.ts:67`, `:93-96` | B1.4: one Copilot branch each, delegating to `copilotLayout.ts` |
| The watcher skips a missing Codex folder without an error, retried on the next rescan | `watcher.ts:95-96` | same for a Copilot home without `session-state` |
| The walk and the watcher never follow a symlink (decision 828) | `walk.ts:23-33`; `watcher.ts:68-70` | kept |
| The compressor gzips every finished copy except `.gz`, `.zst` and Codex pictures; it is the only delete in the archive | `src/main/archive/copy/compress.ts:25-26`, `:63-66` | B1.5 adds one Copilot exception |
| A changed shorter source becomes `<name>.v<n>.<ext>` (`events.v2.jsonl`) | `copier.ts:31-36`, `:50-54` | the locate and replay patterns accept `.v<n>` and `.gz` |
| The roots key includes `layout`, so a new layout restarts the watchers | `src/main/archive/copy/service.ts:70` | no edit there |
| `locate` branches on `parts[1] === 'codex'`; `mirror` and `indexOne` look up a Claunes session by thread id and pass `layout` | `src/main/archive/index/service.ts:50-84`, `:142-147`, `:180-187` | B2.1 adds a `copilot` branch |
| `indexFile` picks the parser by layout, never overwrites an `origin === 'claunes'` row, and `composeSession` gives an external row its thread id and a 60-character title | `src/main/archive/index/indexer.ts:131-133`, `:177`, `:182-191`, `:326-364` | B2.3 mirrors it for `copilotSessionId` |
| `findByCodexThread` returns the Claunes row first | `src/main/db/repositories.ts:155-161` | B2.3 adds `findByCopilotSession` the same way |
| `sessions.copilot_session_id` exists (migration 012) and maps to `copilotSessionId` | `src/main/db/repositories.ts:42`, `:99`, `:145`; `src/main/db/migrations/012_copilot_session.ts` | no migration in this slice |
| `resumable` is true when `source_path` ends in `.jsonl` and is still a plain file | `src/main/archive/index/search.ts:149` | for Copilot it means `session-state/<id>/events.jsonl` still exists (B4) |
| `archiveReplay(cdb, id, codexRoute, options)` routes a row with `codexThreadId` first, else the Claude transcript | `src/main/archive/replay.ts:220-224` | B3.1 adds a Copilot route before the Claude one |
| `limitEvents` with `REPLAY_MAX_EVENTS` 20,000 and `REPLAY_MAX_TOOL_OUTPUT` 50,000 | `replay.ts:27-28`, `:142` | the Copilot replay uses them |
| `toMarkdown(events, meta, agentName: 'Claude' \| 'Codex')`; `exportMarkdown` and `saveExport` take the Codex route | `src/main/archive/export.ts:56`, `:117-120`, `:136-146` | B5 adds `'Copilot'` and a route |
| The IPC passes the Codex route to replay, export and save | `src/main/ipc/archive.ts:19-30` | B3, B5 pass the Copilot route too |
| A Copilot `resumeSessionId` throws `COPILOT_NO_ARCHIVE_RESUME` in `startSession` and `startChat`; the Codex resume keeps the stored thread and loads history before the first turn | `src/main/sessions/manager.ts:297`, `:392-401`, `:442-448`, `:513-523` | B4 replaces the refusal |
| The runner resumes when the summary already has a `copilotSessionId` | `src/main/sessions/copilot/runner.ts:333-334` | B4 only sets that field |
| `codexArchiveReplay(summary, limits)` uses `liveAccountOf` and `deps.archiveRoot` | `manager.ts:764-775`, `:187` | B3.2 `copilotArchiveReplay` the same way |
| `translateCopilotEvent` takes `{ type, data, timestamp }` and gives `[]` for unknown types | `src/main/sessions/copilot/translate.ts:8-12`, `:26` | the replay feeds parsed lines to 74b's `historyEvents`, which uses it |
| A Copilot home is `<CLAUNES_HOME>/accounts/<id>/copilot` and is `account.configDir` | `src/main/platform/paths.ts:23`; `src/main/copilot/connection.ts:44` | B1 roots use `configDir` |
| The renderer refuses a resume without `resumable` except for Codex, with a Claude text; no provider tag in the archive | `src/renderer/src/archive/model.ts:55`, `:68-83`; `ArchiveBrowser.tsx:132`, `:308`; `ProviderTag.tsx:6-8` | B6 |

## Verified about Copilot (SDK 1.0.34, runtime 1.0.112)

| Fact | Source | Consequence |
|---|---|---|
| A session folder `session-state/<id>/` holds `events.jsonl`, `workspace.yaml`, `checkpoints/`, `files/`, `research/`, `.workspace-fork.lock`, while in use `inuse.<pid>.hold` and `inuse.<pid>.lock`, and for a plan session `plan.md` and `session.db`; `.session-operation-locks/` sits beside the folders | `docs/COPILOT-FACTS.md` L-10 (line 481) and D-7 | B1.2 allow-list |
| `config.json` holds the signed-in accounts (the token); `logs/`, `session-store.db`, `mcp-oauth-config/`, `permissions-config.json`, `providers.json` are in the home | `docs/COPILOT-FACTS.md` section 5 | never copied (P2) |
| Sessions are kept until deleted and are not encrypted | `docs/COPILOT-FACTS.md` section 5 [help sessions] | the archive is the only lasting copy once deleted |
| A new runtime resumes by session id with the history; `getEvents()` then holds a new `session.resume` (and `session.shutdown`) event | probe S-6 | a read through `resumeSession` changes the session: the archive reads files (P4) |
| Every event is `{ id, parentId, timestamp, type, data, ephemeral?, agentId?, checkpoint? }`; `ephemeral: true` is "not persisted to the session event log on disk"; `checkpoint: true` is "a physical journal record [that] belongs to a replay checkpoint rather than original session history" | `@github/copilot-sdk-darwin-arm64@1.0.34` `schemas/session-events.schema.json` (`npm pack` in a `mktemp -d` folder, read 2026-11-17) | B2.2: skip both kinds of line |
| Persisted event data used here: `session.start { sessionId, startTime, selectedModel, context { cwd, gitRoot, repository, branch } }`; `session.context_changed { cwd }`; `user.message { content, source?, attachments? }`; `assistant.message { messageId, content, model?, parentToolCallId? }`; `tool.execution_start { toolCallId, toolName, arguments?, shellToolInfo?, mcpServerName?, mcpToolName? }`; `tool.execution_complete { toolCallId, success, result? { content, detailedContent? }, error? { message } }` | same schema | B2.2 search text |
| `session.title_changed` is ephemeral, so `events.jsonl` has no title | same schema | the title is the first user message (B2.3) |
| `session.binary_asset { data }` is persisted with base64 bytes | same schema | the cheap line filter skips it (B2.2) |
| [inferred] Each line of `events.jsonl` is one such event as JSON. The schema describes the events of the runtime; no file in the SDK documents the file's line format | the schema's `ephemeral` and `checkpoint` texts; `grep` of the SDK and the platform package found no reader of `events.jsonl` | the parser skips every line it does not recognise (never fatal); M1 confirms on a real session; the line goes into `COPILOT-FACTS.md` as [inferred] |

## Behaviour

### B1. Copying (80a, `copilotLayout.ts`, roots, copier, compress, watcher)

1. `ArchiveRoot.layout` becomes `'claude' | 'codex' | 'copilot'`. `archiveRoots` (`roots.ts`) adds every Copilot account as
   `{ profileId: account.id, configDir: account.configDir, layout: 'copilot' }`, the same way as Codex accounts (the comment cites slice 80a,
   decision 667 narrowed again).
2. A Copilot root copies only (P1), below `<configDir>/session-state/`: for a session folder whose name matches `SESSION_DIR`
   (`/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/`): the files `events.jsonl`, `workspace.yaml` and `plan.md` directly in it, and every regular file
   below its `checkpoints/`, `files/` and `research/` folders. Refused everywhere (P2): any path segment that starts with `.` (so
   `.session-operation-locks/` and `.workspace-fork.lock`), names ending in `.lock` or `.hold`, names starting with `session.db`, anything else
   directly in the session folder, and everything outside `session-state/` (`config.json`, `settings.json`, `logs/`, `session-store.db`,
   `mcp-config.json`, `mcp-oauth-config/`, `permissions-config.json`, `providers.json`, `installed-plugins/`, ...). Symlinks are skipped (decision 828).
   `copilotArchivable(relPath)` holds this rule; the walk starts only in `session-state/`, so the allow-list is the second gate.
3. Archive layout: `<archive>/<account id>/copilot/<path below the Copilot home>`, for example
   `<archive>/<id>/copilot/session-state/<session id>/events.jsonl`. `copilotArchiveDirFor` throws
   `source is not a Copilot session file below the Copilot home` for anything refused.
4. `codexLayout.ts`: `sourceDirsOf` returns `[<configDir>/session-state]` for a Copilot root; `acceptsSource` uses `copilotArchivable` of the path
   below the home for it. `copier.ts` `archiveDirFor` branches to `copilotArchiveDirFor`. `watcher.ts` skips a missing folder for a Copilot root
   as for Codex (no error, tried again on the next rescan).
5. `compress.ts` (P3): a Copilot copy is gzipped only when its name matches `/^events(?:\.v\d+)?\.jsonl$/`; every other Copilot copy stays plain
   (`COPILOT_PLAIN = /[\\/]copilot[\\/]session-state[\\/]/` together with the name test). Copy, versioning and fsync are unchanged.

### B2. The index (80a, `copilotEvents.ts`, `locate`, `indexer`, `repositories`)

1. `locate` (`service.ts`): `parts[1] === 'copilot'` goes to `locateCopilot`. `<account>/copilot/session-state/<id>/<name>`: `main` is true when
   there are exactly 5 parts, `<id>` matches `SESSION_DIR` and `<name>` matches `/^events(?:\.v\d+)?\.jsonl(?:\.gz)?$/`. Every file of the
   folder is located with `sessionId` `copilot-<id>` and `copilotSessionId` `<id>`; anything else under `copilot/` gives `undefined`.
   `mirror` files a copy under `findByCopilotSession(id)?.id ?? 'copilot-<id>'`; `indexOne` passes `layout: 'copilot'`.
2. Search text (P5), `CopilotEventsParser` (same `push`/`take`/`pendingTextChars` shape as `CodexRolloutParser`). A cheap filter first:
   only lines matching `/"type"\s*:\s*"(?:session\.start|session\.context_changed|user\.message|assistant\.message|tool\.execution_start|tool\.execution_complete)"/`
   are parsed (so `session.binary_asset` and `assistant.message_delta` lines are never parsed). A parsed line counts only when it is an object
   with a string `type`, an object `data`, and neither `ephemeral === true` nor `checkpoint === true`. Then:
   - `session.start`: `startedAt` from `data.startTime` (else the line `timestamp`), `cwd` from `data.context.cwd`, `model` from `data.selectedModel`.
   - `session.context_changed`: `cwd` from `data.cwd` when none was found yet.
   - `user.message`: a `user` text from `data.content`, unless `data.source` is a non-empty string other than `user` (a skill or agent prompt,
     hidden in Copilot's own timeline). Each counted one is a turn; the first is `firstPrompt`.
   - `assistant.message`: an `assistant` text from `data.content` (empty skipped); `model` from `data.model` when present.
   - `tool.execution_start`: `tools[<name>] += 1`, where `<name>` is `mcp:<mcpServerName>/<mcpToolName>` for an MCP call, else `toolName`;
     a `tool_input` text: `JSON.stringify(data.arguments)` capped at `TOOL_INPUT_CAP` (when arguments are present).
   - `tool.execution_complete`: a `tool_output` text from `result.detailedContent`, else `result.content`, else `error.message`, capped at
     `TOOL_OUTPUT_CAP`.
   Every text goes through `capText` (`MESSAGE_CAP` for messages) and is redacted by the indexer as today (decision 33). Every line's `timestamp`
   widens `startedAt`/`endedAt`. Any other line is skipped, never fatal.
3. The session row (P6): `findByCopilotSession(id)` (new, the Claunes row first, as `findByCodexThread`) indexes into a Claunes session and
   never changes its row. An unknown session gets an `external` (or `import` for `mixed`) row with id `copilot-<id>`, `accountId` the root,
   `projectPath` from B2.2, title from the first counted user text (60 characters), `model`, and `copilotSessionId` `<id>`. A `.v<n>` copy
   replaces the derived rows of the earlier version as today.

### B3. Replay (80b, `copilotReplay.ts`, `replay.ts`, manager)

1. `archiveReplay(cdb, id, codexRoute, options, copilotRoute?)`: a row with `copilotSessionId` (and no `codexThreadId`) goes to `copilotRoute`
   when given; without a route it throws `Copilot sessions are not readable here.` The Codex and Claude paths are unchanged.
2. `SessionManager.copilotArchiveReplay(summary, limits?)` calls `copilotReplay({ summary, account: <live account if it is a Copilot account>,
   archiveRoot, limits })`. Read only: no runtime is started, nothing is written (P4).
3. `copilotReplay` (P7): the source is, in this order, (a) `<account.configDir>/session-state/<id>/events.jsonl` when the account is a live
   Copilot account and that path is a regular file (`lstat`, no symlink); (b) the newest copy in
   `<archive>/<accountId>/copilot/session-state/<id>/` (highest `.v<n>`, plain name is version 1; a plain file before its `.gz` of the same
   version). `<id>` and `<accountId>` must match `SESSION_DIR`, else (b) is skipped. Neither: throw
   `The archive has no copy of this Copilot session.` A row without `copilotSessionId` throws `This session has no Copilot session.`
4. The lines are read with `readLines` (gzip aware); an incomplete or unparsable line is skipped; lines with `ephemeral` or `checkpoint` true are
   skipped. The events go to 74b's `historyEvents(events, { model: summary.model ?? null, maxEvents: Infinity })`, then `limitEvents(..., limits)`
   (window: 20,000 events and 50,000 characters of tool output; export: `EXPORT_REPLAY_LIMITS`). No notice for either source: both are the full
   history.
5. `history.ts` (74b) gains the optional `ctx.maxEvents` (default 300, the 74b rule); only this slice passes another value.

### B4. Resume (80b, `manager.ts`)

1. `startSession` and `startChat` with `resumeSessionId` on a Copilot account (P8), replacing `COPILOT_NO_ARCHIVE_RESUME` (remove the constant):
   - the stored row has no `copilotSessionId`: throw `This Copilot conversation has no Copilot session to resume.`
   - `<account.configDir>/session-state/<copilotSessionId>/events.jsonl` is not a regular file: throw
     `Copilot no longer has this session, so it cannot be resumed. The archive copy stays readable.`
   - else the new live session keeps the row's id and gets `copilotSessionId` from it; the runner resumes it on the first send
     (`runner.ts:333-334`). Before the first turn the earlier conversation is loaded: `live.copilotHistoryPending = true` (the field of 74b,
     `manager.ts:245-246`), then the manager's 74b Copilot history load is awaited before `beginTurn` (the Codex pattern of `manager.ts:517-521`).
2. The account is the row's own account (as today: `stored?.accountId` first). Nothing is copied into a Copilot home.
3. `startChat` follows the same rules (a Copilot chat row resumes as a chat).

### B5. Export (80b, `export.ts`, `ipc/archive.ts`)

1. `toMarkdown(..., agentName: 'Claude' | 'Codex' | 'Copilot')`: headings `## You` / `## Copilot` for a Copilot session (P10).
2. `exportMarkdown(cdb, id, profiles, codexRoute, copilotRoute?)` and `saveExport(cdb, id, profiles, codexRoute, options, copilotRoute?)` pass
   `copilotRoute` to `archiveReplay` with `EXPORT_REPLAY_LIMITS`; the agent name is `Copilot` when the row has `copilotSessionId`.
3. `ipc/archive.ts`: `replay`, `exportMarkdown` and `saveExport` pass
   `(summary) => sessionManager().copilotArchiveReplay(summary)` (export: with `EXPORT_REPLAY_LIMITS`).

### B6. The window (80b, `model.ts`, `ArchiveBrowser.tsx`)

1. The result line (`ArchiveBrowser.tsx:308`) and the detail header (`:132`) show `<ProviderTag account={<the hit's live account>} />` right
   after the account label: `Copilot` for a Copilot account, `Codex` for a Codex account, nothing for Claude or a deleted account (P9).
2. `resumeState`: for a Copilot account, `!hit.resumable` (its `events.jsonl` is gone from the home) gives
   `{ kind: 'disabled', reason: 'Copilot no longer has this session (its folder was deleted). The archive copy is read-only.' }`, also on the chat
   branch. The Codex exception stays. The other texts are unchanged.

## Interfaces

```ts
// src/main/archive/copy/copier.ts
export interface ArchiveRoot { profileId: string; configDir: string; layout?: 'claude' | 'codex' | 'copilot' }
// src/main/archive/copy/copilotLayout.ts
export const SESSION_DIR = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
export const COPILOT_SESSION_FILES = ['events.jsonl', 'workspace.yaml', 'plan.md'] as const
export const COPILOT_SESSION_FOLDERS = ['checkpoints', 'files', 'research'] as const
export function copilotArchivable(relPath: string): boolean
export function copilotArchiveDirFor(archiveRoot: string, root: ArchiveRoot, sourcePath: string): string
// src/main/archive/index/copilotEvents.ts
export const EVENTS_FILE: RegExp // /^events(?:\.v\d+)?\.jsonl(?:\.gz)?$/
export class CopilotEventsParser { push(line: string): boolean; take(): ParsedSession; get pendingTextChars(): number }
export function copilotEventLine(line: string): { type: string; data: Record<string, unknown>; timestamp?: string } | null
// src/main/archive/index/indexer.ts
// IndexTarget.layout?: 'claude' | 'codex' | 'copilot'
// src/main/db/repositories.ts
findByCopilotSession(copilotSessionId: string): SessionSummary | undefined
// src/main/archive/copilotReplay.ts
export const NO_COPILOT_COPY = 'The archive has no copy of this Copilot session.'
export async function copilotReplay(input: { summary: SessionSummary; account: Account | undefined; archiveRoot: string; limits?: ReplayOptions }): Promise<ChatEvent[]>
// src/main/archive/replay.ts
export type CopilotRoute = (summary: SessionSummary) => Promise<ChatEvent[]>
export async function archiveReplay(cdb: ClaunesDb, sessionId: SessionId, codexRoute: (s: SessionSummary) => Promise<ChatEvent[]>, options?: ReplayOptions, copilotRoute?: CopilotRoute): Promise<ChatEvent[]>
// src/main/sessions/manager.ts
copilotArchiveReplay(summary: SessionSummary, limits?: ReplayOptions): Promise<ChatEvent[]>
// src/main/sessions/copilot/history.ts (74b), add-only
// historyEvents(events, ctx: { model: string | null; now?: () => Date; maxEvents?: number })
```

`copilotEventLine` is shared by the parser and the replay: it returns null for a line that is not JSON, not an object, has no string `type` or
no object `data`, or has `ephemeral === true` or `checkpoint === true`.

## Decisions

Followed: 19 (the archive outlives a deleted account), 32 and 33 (index contents, redaction, byte-exact copies), 62 and 63 (Claunes writes nothing
into a config dir; the archive only reads it), 65, 69, 667 (narrowed again: Copilot homes are copied now), 711 and 723 (remote sync stays off),
786 (a live reopen still reads through the runtime; this slice does not change it), 788 (its "archive resume refused" text is replaced by B4),
808-817 (the Codex archive pattern), 828 (no symlinks), 829 (export through the window's route).

| P | Choice | Answer (recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17) |
|---|---|---|
| P1 | What is copied | Per session folder: `events.jsonl`, `workspace.yaml`, `plan.md`, and every regular file below `checkpoints/`, `files/`, `research/`, byte-exact. |
| P2 | Never copied | Everything outside `session-state/` (`config.json` with the token, settings, logs, `session-store.db`, MCP and OAuth files, plugins) and, inside it, `session.db*`, locks and holds, dot files, symlinks. |
| P3 | Compression | `events*.jsonl` copies are gzipped like Claude transcripts; other Copilot copies stay plain. |
| P4 | How the archive reads Copilot | The files, never the runtime: a `resumeSession` for a read appends `session.resume` to the user's session and needs the login. Differs from the Codex pattern (decision 638), which reads through the binary. |
| P5 | Search text | User and assistant messages, tool names, tool inputs and outputs from `events.jsonl`; hidden user messages (`source` other than `user`), ephemeral and checkpoint lines skipped; the line shape marked [inferred]. |
| P6 | Sessions made outside Claunes | Indexed as `external` rows `copilot-<session id>`, with their `copilotSessionId`, resumable on their account. |
| P7 | Replay source | The account's own `events.jsonl` (read only) when present, else the newest archive copy; the full chat through 74b's `historyEvents`, with the replay limits instead of the 300-event cap; no notice. |
| P8 | Resume | Keeps the Copilot session id and resumes it while its `events.jsonl` exists in the account's home; otherwise a clear refusal. Nothing is copied back into a Copilot home. |
| P9 | The tag | The provider tag (`Copilot`, also `Codex`) beside the account in the result line and the detail header. |
| P10 | Export | `## Copilot` headings, through the same read-only route without the window's limits. |
| P11 | Parts | Two, in order: 80a copy and index, 80b replay, resume, export and the window. |
| P12 | Every literal text and limit of B1-B6 | As written (the 128-character session folder name, the refusal texts, the tool name `mcp:<server>/<tool>`). |

## Tests (Red first)

80a:
- `tests/copilotArchiveCopy.test.ts` (temp dirs): a Copilot home with `config.json`, `settings.json`, `logs/process-1.log`, `session-store.db`, `session-state/.session-operation-locks/a.lock` and `session-state/s1/{events.jsonl,workspace.yaml,plan.md,session.db,session.db-wal,inuse.9.lock,inuse.9.hold,.workspace-fork.lock,checkpoints/c1.md,files/out.txt,research/r.md,stray.txt}`: after `importExisting`, the archive holds exactly `events.jsonl`, `workspace.yaml`, `plan.md`, `checkpoints/c1.md`, `files/out.txt`, `research/r.md` under `<archive>/<id>/copilot/session-state/s1/`, byte-identical; nothing else.
- `tests/copilotArchiveCopy.test.ts`: a symlink `session-state/s1/files/link` pointing at `config.json` is not copied; `copilotArchivable` is false for `session-state/../config.json`, `session-state/.x/events.jsonl`, `session-state/s1/sub/events.jsonl`, and true for `session-state/s1/events.jsonl`.
- `tests/copilotArchiveCopy.test.ts`: `archiveRoots` holds the Copilot account with `layout: 'copilot'` (update `tests/copilotAccountGuards.test.ts:80-86` and `tests/codexArchiveCopy.test.ts:223-226` to expect it).
- `tests/copilotArchiveCopy.test.ts`: `compressFinished` on a day-old Copilot copy set gzips `events.jsonl` and leaves `workspace.yaml` and `files/out.txt` plain.
- `tests/copilotArchiveCopy.test.ts` (watcher): a Copilot home without `session-state` starts the watcher without an error; after the folder and a session file appear and a rescan runs, the file is copied.
- `tests/copilotEventsIndex.test.ts`: `copilotEventLine` gives null for `not json`, `[]`, `{"type":"user.message"}`, an `ephemeral: true` line and a `checkpoint: true` line, and the object for a plain `user.message` line.
- `tests/copilotEventsIndex.test.ts`: `CopilotEventsParser` over a `session.start` (cwd `/tmp/p`, `selectedModel` `m1`), a `user.message`, a `user.message` with `source: 'skill-pdf'`, an `assistant.message`, a shell `tool.execution_start` and its `tool.execution_complete`, an MCP `tool.execution_start` and a `session.binary_asset`: cwd `/tmp/p`, model `m1`, one turn, texts user, assistant, tool_input, tool_output, tool_input in order, tools `{ bash: 1, 'mcp:srv/tl': 1 }` (the fixture's shell tool has `toolName: 'bash'`, the MCP one `mcpServerName: 'srv'`, `mcpToolName: 'tl'`), no text from the skill prompt.
- `tests/copilotEventsIndex.test.ts`: `locate` of `<a>/copilot/session-state/s1/events.v2.jsonl.gz` is main with session `copilot-s1`; of `.../s1/workspace.yaml` is not main; of `<a>/copilot/logs/x.log` is undefined.
- `tests/copilotEventsIndex.test.ts` (temp db): a copy whose session id is the `copilotSessionId` of a Claunes session indexes into it and leaves its row unchanged; an unknown one gets an `external` row `copilot-s2` with cwd, a 60-character title and `copilotSessionId` `s2`; `search` finds a word of the assistant text and a word of the tool output.

**Mutation** (80a): `copilotArchivable` accepts names starting with `session.db`. The "archive holds exactly ..." test must fail.

80b:
- `tests/copilotArchiveReplay.test.ts` (temp dirs): `copilotReplay` with a live Copilot account whose home has the session's `events.jsonl` returns the `historyEvents` of its lines (a user message, an assistant message, a tool card with its result) and does not read the archive.
- `tests/copilotArchiveReplay.test.ts`: with no account, it reads the newest archive copy (`events.v2.jsonl.gz` over `events.jsonl`); with neither it throws `The archive has no copy of this Copilot session.`; 301 events are all returned (no 300 cap); a broken last line is skipped.
- `tests/copilotArchiveReplay.test.ts`: `archiveReplay` routes a row with `copilotSessionId` to the Copilot route; `toMarkdown` of a Copilot export has `## Copilot` headings.
- `tests/copilotSessionGuards.test.ts` (manager harness, fake Copilot client): `startSession` with `resumeSessionId` of an external `copilot-s1` row whose home has `session-state/s1/events.jsonl` keeps the id, sets `copilotSessionId` `s1`, and the first send calls `resumeSession('s1', ...)`; without the folder it throws `Copilot no longer has this session, so it cannot be resumed. The archive copy stays readable.`; a row without `copilotSessionId` throws `This Copilot conversation has no Copilot session to resume.`; `startChat` follows the same rules (replace the old `Copilot sessions cannot be resumed from the archive yet.` assertion).
- `tests/copilotArchiveReplay.test.ts`: `resumeState` of a Copilot hit with `resumable: false` gives the B6.2 reason; with `resumable: true` and a profile on the account it is `enabled`.

**Mutation** (80b): `startSession` skips the `events.jsonl` check. The "without the folder it throws" test must fail.

## Smoke

`scripts/smoke.sh` with `CLAUNES_HOME=$(mktemp -d)`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`,
`CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_COPILOT=1 SMOKE_KEEP=1` on the launch command; a `Test-Copilot` account logged in through the
fake and a `Test-Copilot-Profile` on it. The smoke's setup step (test scaffolding, never app code, only inside the scratch home) writes, as Copilot
would, `<CLAUNES_HOME>/accounts/<Test-Copilot id>/copilot/session-state/11111111-2222-4333-8444-555555555555/` with an `events.jsonl` (a
`session.start` with a scratch cwd, a `user.message` `find the PELICAN`, an `assistant.message` `PELICAN found`, a shell tool start and
complete), `workspace.yaml`, `plan.md`, `session.db`, `inuse.1.lock`, plus `config.json` and `logs/x.log` in the Copilot home. No runtime,
browser, real home, keychain, `/Applications` or running app.

- 80a: after the copy pass the archive holds `events.jsonl`, `workspace.yaml`, `plan.md` of the session and nothing else of that home
  (`find <CLAUNES_HOME>/archive/<id>/copilot -type f`); archive search for `PELICAN` returns the session `copilot-11111111-...`.
- 80b: the archive window shows the hit with `Copilot` after `Test-Copilot`; opening it shows the user message, the reply and the tool card;
  Export produces `## Copilot`; Resume with `hello` opens a session whose fake client was asked `resumeSession('11111111-...')` and answers
  `Fake Copilot reply to: hello`; after moving the session folder to a scratch spot (scaffolding), Resume is disabled with the B6.2 text.

### Manual steps for waldo (M1, after 80b lands, in the next release)

On his real Copilot account: run a short Copilot session in Claunes that uses one shell command; then (1) archive search finds a word of the
reply; (2) the archive shows the conversation with the tool card and the `Copilot` tag; (3) `ls <archive>/<account id>/copilot/session-state/<id>/`
shows no `session.db`, no lock and no `config.json` anywhere under `<archive>/<account id>/copilot`; (4) Resume from the archive continues the
conversation (the reply remembers it). If (1) or (2) shows nothing, the [inferred] line shape is wrong: report one line of `events.jsonl` (no
secrets) for `COPILOT-FACTS.md`.

## Files

- 80a owns `src/main/archive/copy/copilotLayout.ts`, `src/main/archive/index/copilotEvents.ts` and their tests; edits `edits.80a`
  (`roots.ts` B1.1, `copier.ts` the layout and branch, `codexLayout.ts` the two Copilot branches, `compress.ts` B1.5, `watcher.ts` the missing
  folder, `index/service.ts` B2.1, `indexer.ts` B2.3, `repositories.ts` `findByCopilotSession`, the two guard tests, `COPILOT-FACTS.md` the
  [inferred] line shape).
- 80b owns `src/main/archive/copilotReplay.ts` and its test; edits `edits.80b` (`replay.ts` B3.1, `export.ts` B5, `ipc/archive.ts` B5.3,
  `manager.ts` B3.2 and B4, `copilot/history.ts` `maxEvents`, the renderer archive B6, `tests/copilotSessionGuards.test.ts`).
- Shared one-liners: `docs/slices/STATUS.md`, `docs/slices/README.md`. No change to `src/shared/contracts.ts`.

## Done when

Each part: Red, Green, its mutation, smoke, `STATUS.md` `review`, `claunes-reviewer` LAND, landed. M1 by waldo after 80b, not blocking.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
      (The `events.jsonl` line shape is [inferred]; the code skips what it does not recognise and M1 confirms it.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
