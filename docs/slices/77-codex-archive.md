---
slice: 77
title: Codex history and archive
parts: 77a, 77b
depends: 76
owns.77a: src/main/archive/copy/codexLayout.ts, src/main/archive/index/codexRollout.ts, tests/codexArchiveCopy.test.ts, tests/codexRolloutIndex.test.ts
edits.77a: src/main/archive/copy/{roots,copier,importer,watcher,service}.ts, src/main/archive/index/{service,indexer}.ts, src/main/db/repositories.ts, src/main/sessions/codex/history.ts, tests/codexAccountGuards.test.ts, tests/copilotAccountGuards.test.ts
owns.77b: src/main/archive/codexReplay.ts, tests/codexArchiveReplay.test.ts
edits.77b: src/main/archive/replay.ts, src/main/ipc/archive.ts, src/main/sessions/manager.ts, src/main/sessions/codex/{runner,pictures}.ts, src/main/codex/devFakeCodex.ts, tests/fakes/fakeCodexThreads.ts, src/renderer/src/archive/{model.ts,ArchiveBrowser.tsx}, src/renderer/src/chat/{MessageList.tsx,codex/CodexPicture.tsx}
---

# Slice 77: Codex history and archive

`now`, released 2026-11-16. Depends on: 76 (shares the manager and runner files). Decisions: 19, 32, 33, 62, 63, 65, 69, 630, 638, 667, 700,
792; P1-P10 below = 808-817. Owns: see the frontmatter.

Seventh spec of the Codex series (`docs/CODEX-ROADMAP.md`, row 7). waldo, 2026-11-16: the spec session takes its recommendation for every
choice of specs 5 to 8, accepted in advance; each is listed below for him to overrule later.

## Goal

Codex sessions are in Claunes' archive: their raw history files and pictures are copied byte-exact (decision 638), their text is
searchable, the archive shows them, and a Codex conversation found there (also one made outside Claunes in a Claunes Codex home) can be
resumed on its account. Out of scope: `~/.codex` (never, decision 624), Copilot, an archive of `history.jsonl` (the prompt history, P4).

## Verified against the code (2026-11-16, commit 4c8849f)

| Fact | Where | Consequence |
|---|---|---|
| Codex and Copilot accounts are left out of the archive roots (decision 667); two tests pin it | `src/main/archive/copy/roots.ts:29-31`; `tests/codexAccountGuards.test.ts:76-77`, `tests/copilotAccountGuards.test.ts:81-82` | B1 adds Codex roots; the Copilot exclusion stays |
| `ArchiveRoot { profileId, configDir }`; `archiveDirFor` only accepts `<configDir>/projects` and writes `<archive>/<profileId>/projects/<dir>` | `src/main/archive/copy/copier.ts:13-41` | B1: a `layout` field and a Codex mapping |
| The copier copies with `wx`/append, versions a changed file `<name>.v<n>.<ext>`, fsyncs before the manifest; the only unlink is the plain copy after its gzip round-trips | `copier.ts:159-249`; `compress.ts:27-32` | reused unchanged (decision 33) |
| `locate()` accepts only `<profile>/projects/<slug>/<file>.jsonl[.gz]`; `sessionIdFor` takes the file name; the parser matches Claude line types only | `src/main/archive/index/service.ts:57-66`; `indexer.ts:66-68`; `parse.ts:43` | B2 adds a Codex branch |
| `indexFile` never overwrites a Claunes session row (`origin === 'claunes'`); otherwise it upserts `import`/`external` rows | `src/main/archive/index/indexer.ts:179`, `:337-348` | B2 maps a rollout to its Claunes session by thread id |
| `sessions.codex_thread_id` exists (migration 011); no lookup by thread id in the repository | `src/main/db/repositories.ts:38`, `:92`, `:136` | B2 adds `findByCodexThread` |
| Replay reads the archived Claude transcript (`replayEvents`, `findArchivedTranscript`); throws `This session is not in the archive index (yet).` | `src/main/archive/replay.ts:170-196` | B3 adds the Codex replay |
| Resume from the archive on a Codex account throws `CODEX_NO_ARCHIVE_RESUME` in `startSession`; `startChat` has no such guard | `src/main/sessions/manager.ts:269`, `:361-362`, `:399-428` | B4 implements resume and closes the chat gap |
| The renderer's `resumeState` gives `open` for any `origin === 'claunes'` row | `src/renderer/src/archive/model.ts:67-82` | resume matters for imported or external Codex rows |
| `history.ts:6` cites decision 631 for "Claunes keeps no copy", which contradicts decision 638 | `src/main/sessions/codex/history.ts:6` | fix the comment |
| Rollouts `CODEX_HOME/sessions/YYYY/MM/DD/rollout-<timestamp>-<thread id>.jsonl` (optional `.jsonl.zst`), archived threads in `archived_sessions/`; lines `{ timestamp, type, payload }` with `session_meta` (holds `cwd`), `response_item`, `event_msg`, `turn_context`; pictures in `generated_images/<thread id>/`; never `auth.json`, the SQLite files, locks, `installation_id`, caches | `docs/CODEX-FACTS.md` "History on disk", L-7, L-8, the 66 M1 list | B1 include list |
| `thread/read { threadId, includeTurns: true }` answers the thread with its turns (L-8) | `docs/CODEX-FACTS.md:268` | B3 reads through the pinned binary (decision 638) |

## Behaviour

### B1. Copying (77a, `codexLayout.ts`, roots and copier)

1. `ArchiveRoot` gains `layout: 'claude' | 'codex'` (absent = `claude`). `archiveRoots` adds every Codex account (not deleted) as
   `{ profileId: account.id, configDir: <Codex home>, layout: 'codex' }`. Copilot accounts stay out.
2. A Codex root copies only (P1): `sessions/**` and `archived_sessions/**` files named `rollout-*.jsonl` or `rollout-*.jsonl.zst`, and
   `generated_images/**` files with a png, jpg, jpeg or webp name. Everything else of the Codex home is never read (P2): no `auth.json`,
   no SQLite, no locks, no `history.jsonl`. Symlinks are skipped as today.
3. Archive layout: `<archive>/<account id>/codex/<path below the Codex home>` (e.g. `<archive>/<id>/codex/sessions/2026/11/16/rollout-...jsonl`).
4. The watcher watches `sessions`, `archived_sessions` and `generated_images` of each Codex home (recursive, as today; a missing folder is
   watched when it appears on the next rescan). Byte-exact copy, versioning and gzip of old files are unchanged; a `.zst` file is copied
   as it is and not gzipped again.

### B2. The index (77a, `codexRollout.ts`, `locate`, `indexer`)

1. `locate` recognises `<account>/codex/(sessions|archived_sessions)/.../rollout-*.jsonl[.gz]` as a main file; its thread id is the
   UUID at the end of the name; `.zst` files are not indexed (P3: copied, not searched).
2. Search text from a rollout (best effort, P5): each line's `payload` gives a user text (`type` `event_msg` with `payload.type`
   `user_message` → `payload.message`) and an agent text (`agent_message` → `payload.message`), and `session_meta` gives `cwd`. Other
   lines are skipped. Kinds `user` and `assistant`, the same caps as the Claude parser (decision 32), redaction for the index (decision 33).
   The rollout shape is recorded as [inferred] in CODEX-FACTS: a later probe may refine it.
3. The session row: a thread id found in `sessions.codex_thread_id` (new `findByCodexThread(threadId)`) indexes into that Claunes
   session and never changes its row. An unknown thread (made outside Claunes, P6) gets an `external` row with id `codex-<thread id>`,
   `accountId` the account, `projectPath` from `session_meta.cwd`, title from the first user text (60 characters), `codexThreadId` set.

### B3. Replay (77b, `codexReplay.ts`)

1. `archive.replay(id)` for a Codex session (a row with `codexThreadId`): a short process on the account (the `createCodexModels` pattern,
   30 s) calls `thread/read { threadId, includeTurns: true }` and returns `historyEvents(turns, false, ...)` (decision 638).
2. When the account is gone or the read fails (P7): the archived rollout is read best effort with the B2.2 rules into `user_message` and
   `assistant_message` events, preceded by the notice `Shown from the archive copy: only the messages, without tools or pictures.`
3. Pictures in a replay (decision 630, P8): `sessions.picture` for an archive view reads the picture from the account's
   `generated_images` when present, else from `<archive>/<account>/codex/generated_images/` with the same checks (decision 792); the path
   of the archive copy is the only extra root allowed.

### B4. Resume (77b, `manager.ts`)

1. `startSession` with `resumeSessionId` on a Codex account (P9): for a row with `codexThreadId` the new live session keeps that thread
   id (`thread/resume` on the first message, history as slice 68 B8); a row without one throws
   `This Codex conversation has no thread to resume.` The `CODEX_NO_ARCHIVE_RESUME` refusal is removed.
2. `startChat` with `resumeSessionId` on a Codex account follows the same rule (closing today's gap).
3. An `external` Codex row resumes on a profile of its account; the archive's existing Resume form decides the profile as for Claude.

## Interfaces

```ts
// src/main/archive/copy/copier.ts
export interface ArchiveRoot { profileId: string; configDir: string; layout?: 'claude' | 'codex' }
// src/main/archive/copy/codexLayout.ts
export const CODEX_ARCHIVE_DIRS = ['sessions', 'archived_sessions', 'generated_images'] as const
export function codexArchivable(relPath: string): boolean
export function codexArchiveDirFor(archiveRoot: string, root: ArchiveRoot, sourcePath: string): string
// src/main/archive/index/codexRollout.ts
export function rolloutThreadId(fileName: string): string | null
export function rolloutTexts(lines: string[]): { cwd: string | null; entries: Array<{ kind: 'user' | 'assistant'; text: string }> }
// src/main/db/repositories.ts
findByCodexThread(threadId: string): SessionSummary | undefined
// src/main/archive/codexReplay.ts
export async function codexReplay(input: { summary: SessionSummary; account: Account | undefined; connect?: (a: Account) => CodexConnection; archiveRoot: string }): Promise<ChatEvent[]>
```

## Decisions

Followed: 19, 32, 33, 62, 63, 65, 69, 624, 630, 638, 667 (narrowed: Codex now copied), 700, 792.

| P | Choice | Answer (spec session's recommendation, accepted in advance by waldo 2026-11-16) |
|---|---|---|
| P1 | What is copied | Rollouts (`sessions/`, `archived_sessions/`) and pictures (`generated_images/`), byte-exact. |
| P2 | Never copied | Everything else of a Codex home: login, SQLite, locks, caches, skills, `history.jsonl`. |
| P3 | `.zst` rollouts | Copied as they are, not indexed. |
| P4 | Prompt history | `history.jsonl` stays out. |
| P5 | Search text | User and agent messages from `event_msg` lines, best effort, marked [inferred]. |
| P6 | Threads made outside Claunes | Indexed as `external` rows with id `codex-<thread id>`, resumable on their account. |
| P7 | Replay without the account | From the archive copy, messages only, with a notice. |
| P8 | Pictures in a replay | The account's folder first, then the archive copy, same checks. |
| P9 | Resume | Keeps the thread id and resumes it; no thread id is refused with a clear text. |
| P10 | Parts | Two, in order: 77a copy and index, 77b replay, resume and the window. |

## Tests (Red first)

77a:
- `tests/codexArchiveCopy.test.ts` (temp dirs): a Codex home with `auth.json`, `state_5.sqlite`, `sessions/2026/11/16/rollout-a-<uuid>.jsonl`, `generated_images/t/x.png` and `history.jsonl`: the copy holds exactly the rollout and the picture under `<archive>/<id>/codex/`, byte-identical; nothing else.
- `tests/codexArchiveCopy.test.ts`: `archiveRoots` has the Codex account with `layout: 'codex'`; the Copilot account stays out (update both guard tests).
- `tests/codexRolloutIndex.test.ts`: `rolloutThreadId('rollout-2026-11-16T10-00-00-0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000.jsonl')` is the UUID; garbage gives null.
- `tests/codexRolloutIndex.test.ts`: `rolloutTexts` of lines with `session_meta { cwd }`, a `user_message` and an `agent_message` gives the cwd and two entries; other line types are skipped.
- `tests/codexRolloutIndex.test.ts` (temp db): a rollout whose thread id belongs to a Claunes session indexes into that session and leaves its row unchanged; an unknown thread gets an `external` row `codex-<id>` with the cwd and title; search finds a word of the agent text.

77b:
- `tests/codexArchiveReplay.test.ts` (fake Codex): `codexReplay` returns the `thread/read` turns as events; with no account it returns the archive-copy events after the notice.
- `tests/codexArchiveReplay.test.ts` (manager harness): `startSession` with `resumeSessionId` of an external Codex row keeps its thread id and calls `thread/resume` on the first message; a row without a thread id throws `This Codex conversation has no thread to resume.`; `startChat` follows the same rule.
- `tests/codexArchiveReplay.test.ts`: `sessions.picture` for a picture present only in the archive copy returns it; a path outside both roots throws.

**Mutation** (77a): `codexArchivable` accepts `auth.json`. The "copy holds exactly the rollout and the picture" test must fail.

## Smoke

Test copy, scratch `CLAUNES_HOME` and `HOME`, fake SDK, login and Codex. The smoke's setup step (test scaffolding, never app code) writes a
rollout file and a picture into the scratch account's Codex home, as Codex would, plus an `auth.json` and a `state_5.sqlite`.

77a: after a copy pass, the archive holds the rollout and the picture and not the other two; archive search finds a word of the rollout.
77b: the archive shows the conversation (fake `thread/read`); with the fake disabled the archive-copy fallback with its notice; Resume
opens a session that resumes the thread.

### Manual steps for waldo

In the final 0.8.4 M1: after a Codex session, the archive search finds a word from it; opening it in the archive shows the conversation;
a picture from it shows there too.

## Files

- 77a owns `src/main/archive/copy/codexLayout.ts`, `src/main/archive/index/codexRollout.ts` and their tests; edits `edits.77a`.
- 77b owns `src/main/archive/codexReplay.ts` and its test; edits `edits.77b`.
- Shared one-liners: `src/shared/contracts.ts` (add-only), `docs/slices/STATUS.md`, `README.md`, `docs/CODEX-FACTS.md` (the [inferred] rollout text shape).

## Done when

Each part: Red, Green, the mutation (77a), smoke, `STATUS.md` `review`, `claunes-reviewer` LAND, landed.

## 77b notes (choices the coder took; for waldo to overrule)

- P-a: a picture request of an archive view resolves item ids from the saved paths the last `archive.replay` of that session saw (memory, 20 sessions); without a replay it is refused. A session that is not open in this run is never rehydrated for a picture (that started a second `codex app-server`); it reads only.
- P-b: the archive-copy fallback gives every event the mtime of the archive file as `at` (`rolloutTexts` has no times).
- P-c: `thread/read` is assumed to answer `thread.turns` oldest first with every item ([inferred] in CODEX-FACTS L-8; confirm in the 0.8.4 M1).
- P-d: the archive Resume form ignores `resumable` for a Codex account (Codex reads its own thread; the plain `.jsonl` may have been compressed).
- P-e: `chat/MessageList.tsx` and `chat/codex/CodexPicture.tsx` are edited (a replay with a session id asks for pictures; no "Use in next message" there), so they are in `edits.77b`.
- P-f: `SessionManagerDeps.archiveRoot` (default `paths.archive()`) and the public `codexArchiveReplay` are added to the manager.
- P-g: Markdown Export of a Codex session still goes through `replayEvents` (empty); routing it is a follow-up.
- P-h: a Claunes-started Codex session needs no rollout to replay: `thread/read` answers.
- P-i (review round 1): the Codex replay applies the Claude replay's limits (`REPLAY_MAX_EVENTS` 20,000, `REPLAY_MAX_TOOL_OUTPUT` 50,000) with the same notice; only a Codex account is ever started or read (a Claude account's row with a thread id shows its archive copy).

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
