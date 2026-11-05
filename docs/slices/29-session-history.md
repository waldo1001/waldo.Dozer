---
slice: 29
title: Earlier messages after a restart
parts: 29
depends: 06, 11, 22
notWith: 28
owns.29: src/main/sessions/history.ts, tests/sessionsHistory.test.ts, tests/sessionsHistoryManager.test.ts
edits.29: src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/ipc/sessions.ts, src/main/archive/replay.ts, docs/SDK-FACTS.md, README.md, docs/slices/STATUS.md, docs/slices/README.md
---
# Slice 29: Earlier messages after a restart

**Released 2026-11-05** (P1-P9 as recommended, decision 101). The "Verified against the code" table was checked at `fc3b777`; no file under `src/` or `tests/` changed up to the release commit. Re-check it at Step 1 if `manager.ts` moved since (slice 22 follow-ups and 24a also edit it).

`ready`. One slice, main process only. Depends on: 06 (session manager), 11 (`archive/replay.ts`), 22 (`handover/source.ts`,
`continuedFromId`). Decisions: 22, 29, 62, 63, 65, 69, 76, 78, 80, 90 and the `P<n>` below. Owns: `src/main/sessions/history.ts`,
`tests/sessionsHistory.test.ts`, `tests/sessionsHistoryManager.test.ts`; edits listed under "Files".

## Goal

After an app restart (or any time a session is loaded from the database instead of memory), opening a Claunes session shows its
earlier conversation in the normal session log, rendered exactly like live events (same `ChatEvent`s, same `ChatPane`), followed by
one notice; a message sent afterwards resumes the session and continues live below it. Today the log is empty with the notice "This
session is from an earlier run; its earlier messages are not shown here." (waldo: "I NEED to be able to see them, or I have no idea how
to continue.")

**Out of scope, by name:** sub-agent inner turns (`<id>/subagents/*.jsonl`) and files under `<id>/tool-results/` (P6); turn dividers
with cost and duration for history (the transcript has no `result` lines, P9); a loading indicator or any renderer change (P9);
persisting the in-memory event log (permission cards, notices, attachment chips of earlier runs stay gone); history for sessions of
origin `import`/`external` (they are not live sessions, decision 28); any write to a config dir or the archive.

## Verified against the code (2026-11-05, commit `fc3b777`)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A stored session is loaded by `rehydrate(id)`: empty `events`, one `status` event, then a notice: `'This session is from an earlier run. Send a message to resume it.'` for done/interrupted, else `'This session is from an earlier run; its earlier messages are not shown here.'`; an empty session (`started === false`) gets no notice | `src/main/sessions/manager.ts:917-944` (notice at 937-942, empty at 936) | The place to fill the log. The two strings are replaced (B4) when a history loader is wired; without one (tests that do not pass it) they stay as they are |
| `rehydrate` is reached from `events()` (174-177), `require()` (907-911, so every command), `setGeneratedTitle` (316) and `handoverSubject` (431) | `manager.ts` | Loading starts on the first touch of a stored session, whatever the command (P3) |
| `events(id)` is synchronous; about 20 test lines call `manager.events(...)` without `await` | `manager.ts:174-177`; `grep -rn "\.events(" tests` | `events()` stays synchronous and unchanged; a new `loadEvents(id)` awaits the history (Interfaces) |
| IPC `sessions.events` is already async and calls `sessionManager().events(id)` | `src/main/ipc/sessions.ts:46` | One-line change to `loadEvents`; `contracts.ts` and the preload stay as they are |
| `SessionView` subscribes to `session:event` first, then asks `sessions.events(id)`; live events that arrive before the answer are dropped because "they are already inside" the snapshot | `src/renderer/src/overview/SessionView.tsx:33-46` | History must be inside `live.events` before `loadEvents` answers, and must never be emitted as `session:event` (B3). Events appended while the load runs are emitted and also kept in `live.events`, so the invariant holds |
| `ArchiveBrowser` `Detail` with `liveFallback` falls back to `api.sessions.events(id)` | `src/renderer/src/archive/ArchiveBrowser.tsx:86-89` | Gets the history too; no change |
| `send` checks `transition(...,'send')`, builds the message, then `ensureRun` (resume) and `beginTurn` | `manager.ts:249-261`; resume options `manager.ts:608` | `send` must await the history load before `ensureRun`, or the loader could read lines the resumed process is appending (B5) |
| `start()` with `resumeSessionId` (archive "Resume", decision 73) creates a fresh `LiveSession` with `events: []` and launches at once | `manager.ts:185-247` (resume check 189, 195-197) | B6 loads the history first |
| A continuation (decision 90) is created with `started: false`, `continuedFromId`, and its first launch forks `resume: continuedFromId, forkSession: true, sessionId: id`; the copy notice lives only in memory | `manager.ts:501-540, 608` | After a restart an unstarted continuation shows nothing (`rehydrate` returns at 936): B7 loads the copied source transcript |
| `liveAccountOf(summary)` gives the live account or `undefined` (deleted) | `manager.ts:413-416` | The loader gets `undefined` for a deleted account and falls back to the archive |
| `linesToEvents(lines, { maxToolOutput, maxEvents })` turns transcript lines into `user_message`, `assistant_message` (via slice 06's `translate`) and `tool_result` events in file order; skips `isSidechain` and `isMeta` lines and unparseable lines; cuts a tool result over `maxToolOutput` with `… N more characters not shown here (the archive copy has them)`; keeps the FIRST `maxEvents` | `src/main/archive/replay.ts:54-107`; `REPLAY_MAX_TOOL_OUTPUT = 50_000` at 23; `cut` at 45-51 | Reused as is for the conversion (P2). It keeps the first events, so the tail cut is done on lines before it (B2) |
| `readLines(path)` (stream, gunzip by `.gz` extension) and `CONVERSATION` are module-private | `replay.ts:109-124, 27` | Two `export`s and a `gz` parameter (Files); replay tests unaffected |
| `translate` maps `assistant` content blocks `text`/`thinking`/`tool_use` and `user` `tool_result` blocks; it is the same function the live stream uses | `src/main/sessions/translate.ts:61-92` | History renders like live events (goal) |
| The chat model merges several `assistant_message`s with one `messageId` (one line per content block) and keeps a `tool_result` whose tool card is missing in `earlyResults` | `src/renderer/src/chat/model.ts:110-134, 148-153` | A tail that starts in the middle of a tool call renders without error; no renderer change |
| `findTranscript(configDir, projectPath, id)` tries the slug candidates, then scans `projects/*/` for `<id>.jsonl`; read-only | `src/main/archive/sessionEnd.ts:73-90` | The account lookup (B1) |
| `locateHandoverSource` with `sourceAccount: undefined` goes straight to the archive rows of `archive_files` (by session id and account id) and returns the main file as the entry whose `relPath` is `projects/<slug>/<id>.jsonl`, with `from` and `gz` | `src/main/handover/source.ts:83-110, 116-128`; `archiveFilesForSession` 39-44 | The archive fallback (B1, P5). With a live account it would also walk `<id>/` (63-67), which history does not need, so the account branch uses `findTranscript` |
| The singleton wires the manager's deps, including `handover.locate` with `archiveFilesForSession(getDb(), …)` | `src/main/sessions/singleton.ts:62-102` | One new dep `loadHistory` next to `handover` |
| `getSessionMessages(id, { dir })`: `dir` is the PROJECT path; the config dir comes from `process.env.CLAUDE_CONFIG_DIR`, else `~/.claude` | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:926-961`; `grep -o "process.env.CLAUDE_CONFIG_DIR[^;]\{0,120\}" node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs`; `docs/SDK-FACTS.md:137-139` | Not usable from the main process without mutating `process.env` per call (races between accounts, and the default would read `~/.claude`, decision 65). Rejected (P2) |
| Transcript layout, line types, `isSidechain`, line sizes: 68 lines over 1 MB, largest 5.6 MB, `JSON.parse` 2 ms; main transcripts average 2.4 MB (1.88 GB / 787 files) | `docs/SDK-FACTS.md:142-150, 194-204` | Limits of B2: a line cap and a character cap, a single oversized line is still kept |
| A fork's transcript holds the whole conversation under the new id | Read-only check on waldo's Mac, 2026-11-05: `sqlite3 "file:$HOME/.claunes/claunes.db?mode=ro" "select id, turns from sessions where continued_from_id is not null"` gave continuations with `turns` 1; their `<id>.jsonl` had 142 and 112 lines, every line with the one new `sessionId`, and 26 and 20 `user` lines (counts only, no content read) | A started continuation loads its own `<id>.jsonl` (B7). Not yet in `SDK-FACTS.md`: step 1 appends it |
| The session of waldo's screenshot (`e8e65969…`, `idle`, 3 turns, account `cf889179…`) has `projects/-Users-waldo-SourceCode-Community-waldo-Claunes-Agents/e8e65969-….jsonl`, 643,413 bytes, 109 lines, one `sessionId`, plus `subagents/` and `tool-results/` folders | `ls -la`, `wc -l`, `grep -o '"sessionId":"[^"]*"' \| sort \| uniq -c` (counts only) | The data is there; the slice only has to read it |
| Not verified: that a plain `resume` (no fork) appends to the same `<id>.jsonl` | Not in `SDK-FACTS.md` | The manager already relies on it for resuming (`manager.ts:608`); M1 checks it for history |
| The fake SDK writes no transcript | `docs/slices/STATUS.md` row 11 ("the fake SDK writes no transcript") | The smoke writes a fixture transcript into the scratch `Test-A` account dir itself |
| `accounts.create` puts the config dir at `<CLAUNES_HOME>/accounts/<id>/claude` | `src/main/profiles/store.ts:87`; `src/main/platform/paths.ts:17` | Where the smoke fixture goes |
| `README.md` states "The message log of a session from an earlier run is not kept; it says so in the chat." and the queued spec 21 accepted the empty log ("nothing to add") | `README.md:247`; `docs/slices/21-session-tabs.md:45` | This slice reverses a documented behaviour that has no decision number: P1. README line is replaced (Files); spec 21's row is re-verified at its release |
| No decision covers the empty log | `grep -n -i "earlier run\|event log\|rehydrat" DECISIONS.md` (no hit) | P1 records it |

## Behaviour

Terms: "history" = the `ChatEvent`s rebuilt from a transcript; "the subject" = the session whose transcript is read (normally the
session itself, for an unstarted continuation its source, B7).

1. **B1 Where the transcript comes from** (`loadSessionHistory`, `src/main/sessions/history.ts`). In this order, first hit wins:
   1. The live account (`account` given, not deleted): `findTranscript(account.configDir, subject.projectPath, subject.id)`. Found →
      read it with `gz: false`, `from: 'account'`.
   2. The archive (P5), when `subject.accountId` is set: `locateHandoverSource({ summary: subject, sourceAccount: undefined,
      sourceAccountId: subject.accountId, archiveFiles })`; the main file is the entry whose `relPath.split('/').length === 3` and
      `relPath.endsWith('/' + subject.id + '.jsonl')`. Found → read `from` with its `gz`, `from: 'archive'`.
   3. Otherwise `{ kind: 'missing' }`.
   Any throw in 1 or 2 (outside the read) → `{ kind: 'failed', reason: <error message> }`. Nothing is written anywhere (decisions 62,
   63, 69); the archive's own files are only read.
2. **B2 Reading and limits** (`readHistory`). Stream the file with `readLines(path, gz)`. For each line: skip unless
   `CONVERSATION.test(line)`; `JSON.parse` it (skip on error, a partial last line); keep it only when the parsed value is an object
   with `type` `'user'` or `'assistant'`, `isSidechain !== true`, `isMeta !== true` and an object `message` (so a large `api-request`
   line that merely contains `"type":"user"` never takes budget). Kept lines go into a tail buffer: after each push, drop the OLDEST
   line while `kept.length > maxLines` or (`keptChars > maxChars` and `kept.length > 1`), counting each drop in `dropped`.
   Defaults: `HISTORY_MAX_LINES = 2_000`, `HISTORY_MAX_CHARS = 32 * 1024 * 1024` (string length), `HISTORY_MAX_TOOL_OUTPUT =
   REPLAY_MAX_TOOL_OUTPUT` (50,000), `HISTORY_DEADLINE_MS = 10_000`. A single line over `maxChars` is kept alone. Then
   `linesToEvents(kept, { maxToolOutput, maxEvents: Infinity })` → `{ kind: 'loaded', events, from, dropped }`.
   Deadline: `now()` (default `Date.now`) is read once at the start and after every line; past `deadlineMs` →
   `{ kind: 'failed', reason: 'it took longer than 10 seconds' }` (the number is `deadlineMs / 1000`). A read error →
   `{ kind: 'failed', reason: error.message }`. Log `log('warn', 'sessions', 'history load failed', { sessionId, reason })` in the
   manager; never log content.
3. **B3 What the log shows** (`historyEvents(load, { continuation, at })`, pure, `history.ts`), prepended to `live.events` by the
   manager without emitting anything (`session:event` is never sent for history):

   | Load | Events, in order | Notice level |
   |---|---|---|
   | `loaded`, `dropped > 0` | first: `Only the latest part of this session is shown: ${dropped.toLocaleString('en-US')} older transcript lines are left out. The Archive has the whole conversation.` | info |
   | `loaded`, ≥ 1 event, not continuation | the events, then `The messages above are from an earlier run of this session, read from its ${from === 'archive' ? 'archive copy' : 'transcript'}. Send a message to continue it.` | info |
   | `loaded`, 0 events, not continuation | `This session is from an earlier run. Send a message to resume it.` | info |
   | `loaded`, continuation (B7) | the events, then `Continued from another account: the conversation above was copied here. Your first message re-reads it without the prompt cache, which uses more of this account's usage than a normal turn.` | info |
   | `missing` | `This session is from an earlier run, and its transcript is neither in its account nor in the archive, so its earlier messages cannot be shown.` | warning |
   | `failed` | `This session is from an earlier run; its transcript could not be read (${reason}), so its earlier messages are not shown here.` | warning |

   Every notice has `at` = the `at` passed in (the manager's `now()` at load end).
4. **B4 Rehydrate** (`SessionManager.rehydrate`, `manager.ts`). Unchanged up to the `status` event. Then:
   - `deps.loadHistory` absent → exactly today's behaviour (both old strings, `started === false` without notice).
   - `started === false` and no `continuedFromId` → no history, no notice (decision 76).
   - `started === false` with `continuedFromId` → B7.
   - otherwise `live.history = this.fillHistory(live, { id, projectPath, accountId }, false)`.
   `fillHistory(live, subject, continuation)`: `load = await deps.loadHistory(subject, this.liveAccountOf(live.summary)).catch(e =>
   ({ kind: 'failed', reason: String(e instanceof Error ? e.message : e) }))`; log on `failed`; `live.events =
   [...historyEvents(load, { continuation, at: this.now().toISOString() }), ...live.events]`. Never throws. Runs once per
   `LiveSession` (a second `rehydrate` cannot happen: the session is in the map).
5. **B5 Order and the resume race.** `loadEvents(id)` = `live = sessions.get(id) ?? rehydrate(id)`; `await live?.history`; return a
   copy of `live.events` (`[]` for an unknown id, as `events()` does). `send(id, …)` awaits `live.history` right after the
   `transition(..., 'send')` check and before `buildUserMessage`, so no process is started while the transcript is read and the new
   `user_message` lands after the history. `events(id)` stays synchronous: during a load it returns what is there (the `status` event).
6. **B6 Resume from the archive** (`start` with `resumeSessionId`, P8). After `sessions.set(id, live)` and before `launch`, when
   `deps.loadHistory` is set: `await this.fillHistory(live, { id, projectPath: request.projectPath, accountId: account.id }, false)`.
   A failed or missing load does not stop the start.
7. **B7 Continued sessions** (decision 90, P7). A continuation that has run (no `started` flag) is an ordinary session: its own
   `<id>.jsonl` holds the whole conversation (verified table), B4 applies. A continuation with `started === false` loads its SOURCE:
   subject `{ id: continuedFromId, projectPath: summary.projectPath, accountId: repository.get(continuedFromId)?.accountId ?? null }`,
   account = the continuation's own live account (the copy of decision 90 lives there; the archive fallback then looks under the
   source's account), `continuation: true`.
8. **B8 Sub-agents and tool-results** (P6): history holds only what the main transcript's non-sidechain lines hold. An `Agent` tool
   card shows its input and its final `tool_result`; nothing nests under it. Files in `<id>/subagents/` and `<id>/tool-results/` are
   not opened.

## Interfaces

```ts
// src/main/sessions/history.ts (new)
import type { Account, ChatEvent, SessionSummary } from '../../shared/contracts'
import type { ArchiveFileForHandover } from '../handover/source'

export const HISTORY_MAX_LINES = 2_000
export const HISTORY_MAX_CHARS = 32 * 1024 * 1024
export const HISTORY_MAX_TOOL_OUTPUT = REPLAY_MAX_TOOL_OUTPUT // 50_000, from ../archive/replay
export const HISTORY_DEADLINE_MS = 10_000

export type HistorySubject = Pick<SessionSummary, 'id' | 'projectPath'> & { accountId: string | null | undefined }

export type HistoryLoad =
  | { kind: 'loaded'; events: ChatEvent[]; from: 'account' | 'archive'; dropped: number }
  | { kind: 'missing' }
  | { kind: 'failed'; reason: string }

export interface ReadHistoryOptions {
  maxLines?: number
  maxChars?: number
  maxToolOutput?: number
  deadlineMs?: number
  now?: () => number
}

export function readHistory(file: { path: string; gz: boolean; from: 'account' | 'archive' }, options?: ReadHistoryOptions): Promise<HistoryLoad>

export function loadSessionHistory(args: {
  subject: HistorySubject
  account: Pick<Account, 'configDir'> | undefined
  archiveFiles: (sessionId: string, accountId: string) => ArchiveFileForHandover[]
  options?: ReadHistoryOptions
}): Promise<HistoryLoad>

export function historyEvents(load: HistoryLoad, context: { continuation: boolean; at: string }): ChatEvent[]
```

```ts
// src/main/sessions/manager.ts (additions)
export interface SessionManagerDeps {
  // ...existing...
  /** Slice 29: the earlier conversation of a stored session. Without it, a stored session opens with today's notice only. */
  loadHistory?: (subject: HistorySubject, account: Account | undefined) => Promise<HistoryLoad>
}
interface LiveSession {
  // ...existing...
  /** Slice 29: resolves when the history is in `events` (never rejects). Undefined when nothing is loaded. */
  history?: Promise<void>
}
class SessionManager {
  /** Slice 29: like `events`, after the history of a stored session is in the log. Used by IPC `sessions.events`. */
  loadEvents(id: SessionId): Promise<ChatEvent[]>
  private fillHistory(live: LiveSession, subject: HistorySubject, continuation: boolean): Promise<void>
}
```

```ts
// src/main/sessions/singleton.ts, inside new SessionManager({ ... })
loadHistory: (subject, account) =>
  loadSessionHistory({ subject, account, archiveFiles: (id, accountId) => archiveFilesForSession(getDb(), id, accountId) }),

// src/main/ipc/sessions.ts:46
events: async (id) => sessionManager().loadEvents(parseId(id)),

// src/main/archive/replay.ts
export const CONVERSATION = /"type"\s*:\s*"(?:user|assistant)"/          // line 27: add `export`
export async function* readLines(path: string, gz = path.endsWith('.gz')): AsyncGenerator<string>  // line 109; line 112 `if (gz)`
```

## Decisions

Follows: 22 (sessions of an earlier run are resumable on demand), 28 (only Claunes sessions are live), 29 (the archive copies at
session end, so the fallback has a copy), 62/63/69 (nothing written into a config dir), 65 (`~/.claude` is never a session; nothing
here targets it: an account's `configDir` is all that is read), 76 (an empty session has no history), 78 (Done sessions in the space's
group still open through the archive replay; "Open session" now shows history too), 80 (no process, no argv), 90 (continuations).

Open, for waldo:

| P | Choice | Recommendation | Why |
|---|---|---|---|
| P1 | Record the new behaviour as a decision: "A Claunes session loaded from the database shows its earlier conversation, rebuilt from its transcript (account first, then archive), in its normal log", superseding the README sentence and spec 21's "nothing to add" row | **Yes, one decision at release** | It reverses a documented behaviour (README:247) that a queued spec (21) builds on |
| P2 | Source of the history | **The transcript file through slice 11's `linesToEvents`** (same `translate` as live) | `getSessionMessages` resolves the config dir from `process.env` (default `~/.claude`), so per-account use needs a racy env swap in the main process; the archive parser is tested, handles `.gz`, and is what the Archive view shows. Alternative: SDK `getSessionMessages` (follows `parentUuid`, so it would hide rewound branches) |
| P3 | When to load | **Lazily, on the first touch of a stored session (opening it), kept in memory for the app run** | 22 Claunes sessions × MBs at every start buys nothing; tabs that slice 21 restores load when shown. Alternative: eager at app start |
| P4 | Limits | **The latest 2,000 conversation lines and at most 32 Mi characters, tool output cut at 50,000 characters, 10 s deadline; older part replaced by one notice** | The end of a session is what you need to continue; memory and IPC stay bounded (lines reach 5.6 MB). Alternative: the whole transcript (a 100 MB session would be sent over IPC on every open) |
| P5 | Live transcript gone (deleted account, swept by `cleanupPeriodDays`) | **Show the archive copy, with "archive copy" in the notice** | Same rule as decision 91 P7; the conversation is readable even when resuming fails. Alternative: the "missing" notice only |
| P6 | Sub-agent turns and `tool-results/` files | **Not loaded in this slice** (as in the Archive view) | Mapping `subagents/agent-*.jsonl` to the parent `tool_use` id is not in `SDK-FACTS.md` and needs a probe; the main conversation is what waldo asked for. Follow-up slice if wanted |
| P7 | A continuation that has not sent its first message yet | **Show the copied source conversation and repeat the no-cache note** | It is exactly the "how do I continue" moment; the copy is already in the account (decision 90) |
| P8 | Archive "Resume" (`start` with `resumeSessionId`) | **Load the history before launching** | The resumed session otherwise opens empty, the same complaint |
| P9 | History without turn dividers and costs, and no loading indicator (the view stays empty for the load time, under 10 s) | **Accept** | Keeps the slice in main only, so it can run beside 21b, 24b and 17; a renderer spinner can follow |

## Tests (Red first)

Vitest, `environment: 'node'`. Temp dirs from `mkdtempSync(join(tmpdir(), 'claunes-history-'))`, removed in `afterEach`. No test
reads `~/.claude` or `~/.claunes`. Transcript lines are built by a local helper `line(type, fields)` writing JSON like
`{"type":"user","uuid":"u1","sessionId":ID,"timestamp":"2026-11-05T10:00:00.000Z","isSidechain":false,"message":{"role":"user","content":"q1"}}`.

`tests/sessionsHistory.test.ts` (`history.ts`):

1. `readHistory`: file with a user text line `q1`, an assistant line (`message.id 'm1'`, text `a1`), a `file-history-snapshot` line and an `api-request` line whose body contains `"type":"user"` → `kind 'loaded'`, event types `['user_message','assistant_message']`, `from 'account'`, `dropped 0`.
2. `readHistory`: lines with `isSidechain: true` and `isMeta: true` plus one normal user line → exactly one `user_message`.
3. `readHistory`: 2,005 user lines `m0`..`m2004` → `dropped 5`, 2,000 events, first `user_message.text === 'm5'`, last `'m2004'`.
4. `readHistory` with `{ maxChars: 1000 }`: ten 300-character user lines → 3 events (the last three); a single 5,000-character line with `{ maxChars: 1000 }` → 1 event.
5. `readHistory`: a `tool_result` of 60,000 characters → event content starts with the first 50,000 characters and contains `more characters not shown here`.
6. `readHistory` on `gzipSync` of test 1's content at `x.jsonl.gz` with `gz: true` → the same event types as test 1.
7. `readHistory` with `{ now: clock }` advancing 6,000 ms per call and 5 lines → `{ kind: 'failed', reason: 'it took longer than 10 seconds' }`.
8. `readHistory`: valid line plus a truncated last line `{"type":"user","mess` → 1 event, `kind 'loaded'`.
9. `loadSessionHistory`: transcript at `<configDir>/projects/-tmp-p/<ID>.jsonl`, subject `{ id: ID, projectPath: '/tmp/p', accountId: 'A' }` → `from 'account'`; a recursive listing of `configDir` (path, size, `mtimeMs`) is identical before and after.
10. `loadSessionHistory`: no account file, `archiveFiles` returns a row whose `archivePath` is a gz copy under the temp archive and `sourcePath` ends `projects/-tmp-p/<ID>.jsonl` → `from 'archive'`, events as test 1.
11. `loadSessionHistory` with `account: undefined` and the archive row of test 10 → `from 'archive'`.
12. `loadSessionHistory`: neither → `{ kind: 'missing' }`; `accountId: null` and no account → `missing` without calling `archiveFiles` (spy not called).
13. `loadSessionHistory`: the transcript file `chmod 0o000` → `kind 'failed'`, `reason` contains `EACCES` (restore the mode in `afterEach`).
14. `historyEvents`: each row of the B3 table gives the exact strings, levels and order (6 cases, `dropped: 1234` → `1,234`), all with the given `at`.

`tests/sessionsHistoryManager.test.ts` (`SessionManager` with `createFakeSdk`, `InMemorySessionRepository`, `fakeSetupDeps`, a
`loadHistory` stub; summaries from `tests/overviewHelpers.ts` `summary()`):

15. Stored idle session `old`, stub returns `loaded` with `user_message 'q1'` and `assistant_message` → `await m.loadEvents('old')` types start `['user_message','assistant_message','notice','status']`, the notice is B3's "The messages above …transcript…"; the collected `session:event` emits contain no `user_message`.
16. Stub returns a deferred promise → `m.events('old')` is `[status]` while pending; after resolve, `loadEvents` starts with the history.
17. Deferred stub; `void m.send('old', 'carry on')`; `flush()` → `runs.length === 0`; resolve; `flush()` → `runs.length === 1`, `runs[0].options.resume === 'old'`, and the `user_message 'carry on'` comes after the history notice in `loadEvents`.
18. Stub rejects with `new Error('boom')` → `loadEvents` contains the B3 failed notice with `(boom)`; `send` still resumes (`runs.length === 1`).
19. Stored session with `started: false`, no `continuedFromId` → stub never called, no notice.
20. Stored continuation `c` (`started: false`, `continuedFromId: 'src'`, `accountId: 'B'`), stored source `src` (`accountId: 'A'`) → stub called once with `({ id: 'src', projectPath, accountId: 'A' }, account B)`; the log ends with B3's "Continued from another account …" notice before `status`.
21. Stored continuation without `started` → stub called with `id 'c'`.
22. `m.start({ profileId, projectPath: '/w', firstMessage: 'go', resumeSessionId: 'x' })` with a stub that records `sdk.start` call count at call time → recorded `0`; `loadEvents('x')` has the history before `user_message 'go'`.
23. `loadEvents('old')` twice → stub called once.
24. Stored session whose account is deleted (`deletedAt` set in `fakeSetupDeps` accounts) → stub's second argument is `undefined`, subject `accountId` still the stored one.
25. Without `loadHistory` → `m.events('old')` holds today's exact string `This session is from an earlier run; its earlier messages are not shown here.` (idle) and `This session is from an earlier run. Send a message to resume it.` (interrupted).

Existing tests stay green unchanged, in particular `tests/overviewSessionsManager.test.ts:59-64` and `tests/archiveBrowser.replay.test.ts`.

**Mutation M1** (required): in `readHistory`, stop adding lines once `kept.length === maxLines` instead of dropping the oldest →
test 3 fails (first text `m0`). **Mutation M2**: remove `await live.history` from `send` → test 17 fails (`runs.length === 1` before
the resolve). Show both failing, then revert.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app
(`CLAUNES_AGENTS_APP`); never write into `dist-next/` or the running app's folder. When a copy of this repo runs, build a copy first:
`scripts/build-app-copy.sh --adhoc`, then `SMOKE_APP=<the bundle it prints>`. The fixture transcript is written by this script into
the scratch `Test-A` account dir, standing in for what `claude` would write; the app writes nothing there.

```sh
export CLAUNES_HOME=$(mktemp -d)
mkdir -p "$CLAUNES_HOME/x" "$CLAUNES_HOME/y"
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333            # TEST COPY banner, "app left running, pid <PID1>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
A=$(E "window.claunes.accounts.create({label:'Test-A'}).then(a => a.id)" | tr -d '"')
PA=$(E "window.claunes.profiles.create({name:'Test-PA', color:'#336699', icon:'A', accountId: '$A'}).then(p => p.id)" | tr -d '"')
S1=$(E "window.claunes.sessions.start({profileId: '$PA', projectPath: '$CLAUNES_HOME/x'}).then(s => s.id)" | tr -d '"')
S2=$(E "window.claunes.sessions.start({profileId: '$PA', projectPath: '$CLAUNES_HOME/y'}).then(s => s.id)" | tr -d '"')
E "window.claunes.sessions.send('$S1', 'hello'); window.claunes.sessions.send('$S2', 'hello')"; sleep 3   # both run one fake turn
kill <PID1>; sleep 2                                                # only our own pid
SLUG=$(echo "$CLAUNES_HOME/x" | sed 's#[/.]#-#g'); D="$CLAUNES_HOME/accounts/$A/claude/projects/$SLUG"; mkdir -p "$D"
printf '%s\n' \
 '{"type":"user","uuid":"u1","sessionId":"'$S1'","timestamp":"2026-11-05T10:00:00.000Z","isSidechain":false,"message":{"role":"user","content":"Smoke question from the earlier run"}}' \
 '{"type":"assistant","uuid":"a1","sessionId":"'$S1'","timestamp":"2026-11-05T10:00:05.000Z","isSidechain":false,"message":{"id":"msg_1","role":"assistant","model":"fake","content":[{"type":"text","text":"Smoke answer from the earlier run"}]}}' \
 > "$D/$S1.jsonl"
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333            # second launch, same CLAUNES_HOME, "app left running, pid <PID2>"
E "window.claunes.sessions.events('$S1').then(l => l.map(e => e.type + ':' + (e.text ?? (e.blocks ? e.blocks.map(b => b.text).join('') : ''))))"
#   ["user_message:Smoke question from the earlier run","assistant_message:Smoke answer from the earlier run",
#    "notice:The messages above are from an earlier run of this session, read from its transcript. Send a message to continue it.","status:"]
E "window.claunes.sessions.events('$S2').then(l => l.filter(e => e.type === 'notice').map(e => e.text))"
#   ["This session is from an earlier run, and its transcript is neither in its account nor in the archive, so its earlier messages cannot be shown."]
E "[...document.querySelectorAll('.sp-session')].find(b => b.textContent.includes('hello')).click(); new Promise(r => setTimeout(r, 800)).then(() => document.querySelector('.sv-chat').innerText.includes('Smoke answer from the earlier run'))"
#   true (if the first .sp-session is S2, click the other one: both are titled "hello")
E "window.claunes.sessions.send('$S1', 'and now?').then(() => new Promise(r => setTimeout(r, 2000))).then(() => window.claunes.sessions.events('$S1')).then(l => l.filter(e => e.type === 'user_message').map(e => e.text))"
#   ["Smoke question from the earlier run","and now?"]: the new message comes after the history, the fake turn ran (resume)
shasum "$D/$S1.jsonl"                                               # equal to the value printed right after the printf above
kill <PID2>
```

Run `shasum "$D/$S1.jsonl"` right after writing the fixture and again at the end; the two must be equal (the fake SDK writes nothing,
and the app must not either).

### Manual steps for waldo

- **M1** (after landing, in his real app, read-only for Claunes): quit and reopen the app, open a session that he resumed at least
  once after an earlier restart (for example "Chat-Attached Terminal Session Spec"), and check that messages from BOTH runs are shown
  and the last one is his latest. That confirms a plain `resume` appends to the same `<id>.jsonl`; the coder then appends that fact
  to `SDK-FACTS.md` from his answer. If only the first run shows, report it: resume then writes elsewhere and B1 needs a follow-up.
- **M2**: open a long session (over 2,000 transcript lines) and confirm the "Only the latest part …" notice and that opening takes
  under a few seconds.

## Files

Owned (no other slice edits them): `src/main/sessions/history.ts` (new), `tests/sessionsHistory.test.ts` (new),
`tests/sessionsHistoryManager.test.ts` (new).

Edits to files of other slices, each named:

- `src/main/sessions/manager.ts` (slice 06): the `loadHistory` dep, `LiveSession.history`, `loadEvents`, `fillHistory`, the B4 branch in
  `rehydrate`, one `await` in `send`, the B6 block in `start`. 24a adds an `export` elsewhere in this file; merge by hand if both are open.
- `src/main/sessions/singleton.ts`: the `loadHistory` dep (Interfaces), two imports.
- `src/main/ipc/sessions.ts:46`: `events` → `loadEvents`.
- `src/main/archive/replay.ts` (slice 11): `export` on `CONVERSATION` and `readLines`, the `gz` parameter.
- `docs/SDK-FACTS.md` (append, step 1): under "Transcript JSONL", the line: "- A fork (`resume` + `forkSession` + `sessionId`) writes the
  whole conversation into the new `<newId>.jsonl`, every line with the new `sessionId`: observed read-only on two continuations on
  waldo's Mac (2026-11-05; `turns` 1 in Claunes; 142 and 112 lines, 26 and 20 `user` lines, one distinct `sessionId` each)."
- `README.md:247`: replace the sentence with "Summaries live in `claunes.db` (SQLite). A session from an earlier run shows its earlier
  conversation, read from its transcript (or the archive copy), the latest 2,000 transcript lines at most; permission cards and
  notices of earlier runs are not kept."
- `docs/slices/STATUS.md`: this slice's row only. `docs/slices/README.md`: this slice's row only.

No change to `src/shared/contracts.ts`, the preload or any renderer file. Can run in parallel with 21b, 24b, 17 and 23-style renderer
slices; not with a slice that edits `rehydrate`, `send` or `start` in `manager.ts` (the open 22 follow-ups).

## Done when

1. Step 1: the `SDK-FACTS.md` line above appended. 2. Red: tests 1-25 written and failing for the right reason. 3. Green.
4. M1 and M2 shown failing, then reverted. 5. `npm test`, `npm run typecheck`, `npm run build` green. 6. The Smoke section run on a
test copy, outputs in the commit message. 7. `STATUS.md` row `done (<commit>)`, README row and `README.md:247` updated. 8. Reviewed
by `claunes-reviewer` (`LAND`). 9. Landed on `main` with "Slice 29" in the commit title (decision 43). M1 and M2 for waldo listed in
the STATUS row until he reports them.

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (No SDK call: files only. The fork fact is appended in step 1 from a recorded read-only check; the plain-resume file is M1 for waldo, and the code already depends on it.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
