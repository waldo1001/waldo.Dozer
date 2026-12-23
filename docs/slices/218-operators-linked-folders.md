---
slice: 218
title: Operators: linked folders and worktrees
parts: 218
depends: 210, 213, 214
owns.218: src/main/sessions/realPath.ts, tests/sessionsRealPath.test.ts
edits.218: src/main/sessions/manager.ts, src/main/ipc/sessions.ts, src/main/operators/validate.ts, tests/operatorsValidate.test.ts, docs/slices/209-schedules-tab.md, docs/slices/210-operators-core.md, docs/slices/213-schedules-codex-copilot.md, docs/CODEX-FACTS.md, docs/user/operators.md, CHANGELOG.md
---

# Slice 218: Operators: linked folders and worktrees

`queued`. Depends on: 210, 213, 214 (all done, released in 1.2.0). Decisions: 112, 1547, 1901, 2348, 2351, 2437 (amended by 2538), 2534-2544. Owns: `src/main/sessions/realPath.ts`, `tests/sessionsRealPath.test.ts`.

A follow-up of the Operators work (slices 210 to 215), from two open points of the reviews of 210a and 210b, plus three corrections of older
specs and facts.

## Goal

A session started through a symlink to an operator's folder shows under that operator, gets its system prompt and counts for Remove, because
every session start stores the real path of its folder. The new-operator dialog refuses a folder inside a Claude worktree with
`This folder is a Claude worktree. Pick its repo instead.` Three texts that do not match the code (210 smoke step 5, 209 smoke step 3,
decision 2437 with 213 B3.6 and the CODEX-FACTS T2 line) are corrected.

Out of scope: rewriting stored rows (sessions, space rows, schedules) that already hold a link path (P2); resolving paths in the renderer;
changing `operatorOfPath`, `homeKeyOf`, `isOperatorHomePath`, `buildSpaces` or `spaceKeyOf`; changing what a reopened Codex session does
(P5: words only); the guide line `docs/user/operators.md:55`, which stays.

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| An existing folder of an operator is stored as its real path. | `src/main/operators/validate.ts:84` (`realpathSync`), `:93` returns `realPath`; `src/main/operators/service.ts:121-123` stores it as `homePath` | The operator side is already real; the session side must be too. |
| A Dozer-made operator folder is stored as its real path. | `src/main/operators/home.ts:11-17` (`makeHome` returns `realpathSync(folder)`) | Same. |
| `operatorOfPath` compares `homeKeyOf(path)` with `homePath` as plain strings. | `src/shared/operators.ts:15-29` | A link path never matches a real `homePath`. Not changed here. |
| `startSession` already resolves the requested folder, but only for the chat check, and stores the path as given. | `src/main/sessions/manager.ts:551-558` (`requested = realpathSync(...)`, a missing folder keeps the path), `:588` (`projectPath: request.projectPath`) | Store `requested` instead (B1.1). |
| Every start goes through `startSession`: the IPC start, a resume, a scheduled run, nested, linked, Assistant and operator starts. | `manager.ts:546`, `:632` (scheduled run), `:1942`, `:2045`, `:2173`, `:3515` | One change covers them all. |
| The session's folder is the cwd of the Claude launch and of a Codex resume. | `manager.ts:1323`, `:2770` (`cwd: summary.projectPath`); `src/main/sessions/codex/runner.ts:423` | The CLI gets the real path as cwd. |
| The CLI files a transcript under the slug of the REAL path of cwd. | `docs/SDK-FACTS.md:646` (`/tmp/x` gave `-private-tmp-x`) | Storing the real path matches what the CLI does. |
| Finding a transcript tries the slug of `projectPath`, then scans every project folder for the id. | `src/main/archive/sessionEnd.ts:56-89` (`slugCandidates`, `findTranscript`) | An old row with a link path is still found; a new row hits the slug first. |
| A resume writes the new summary, its `projectPath` included. | `manager.ts:584-588` (`newLive`), `:4075-4083` (`publish` upserts the summary) | A reopened old session gets the real path (P3). |
| A handover copies `source.projectPath` without going through `startSession`. | `manager.ts:1655-1661` (`newContinuation`), callers `:1634` (Claude) and `:1786` (Copilot) | Resolve there too (P4). |
| The handover copy keeps the source's own project folder name. | `src/main/handover/copy.ts:61-80` (`to = resolve(targetProjects, ...file.relPath.split('/').slice(1))`) | The resolved path changes nothing in the copy. |
| The IPC `start` records the space with the path as typed, not the stored one. | `src/main/ipc/sessions.ts:41-47` (`recordStart({ projectPath: parsed.projectPath, ... })`) | Use `started.projectPath` (B1.3). |
| The IPC `continueOnAccount` records the space with the continuation's path. | `src/main/ipc/sessions.ts:106-109` | Follows B1.2 without its own change. |
| `assertDirectory` refuses a path that is not a folder before the manager is reached. | `src/main/ipc/sessions.ts:26-43` | The IPC start never reaches the "missing folder keeps the path" branch; other starts can. |
| The renderer matches operators with `operatorOfPath` per session and has no file access. | `src/renderer/src/operators/model.ts:54`, `:156`; `src/renderer/src/operators/reach/model.ts:32`; `src/renderer/src/operators/remote/model.ts:26` | Resolving at match time cannot work in the renderer; the stored path must already be real. |
| Spaces leave out operator folders with `isOperatorHomePath` on the session's path. | `src/main/spaces/buildSpaces.ts:82-84`, `src/main/spaces/instance.ts:37`, `src/main/operators/home.ts:29-35` | A real stored path leaves Spaces; nothing to change there. |
| `homeKeyOf` cuts a Claude worktree to its repo, both separators. | `src/shared/operators.ts:9-23` | A worktree folder has `homeKeyOf(realPath) !== realPath`; that is the B2 test. |
| Scheduled and Remote roll a worktree into its repo; Spaces keeps a started worktree as its own space. | `src/renderer/src/schedules/groups.ts:19-30` (`spaceKeyOf`), DECISIONS 1901, 1547, 112 (P1) | An operator cannot own a worktree alone; refusing it (P6) keeps `homeKeyOf` as is. |
| `checkExistingFolder` refuses in this order: not found, chats, Dozer data, owner. | `src/main/operators/validate.ts:79-94` | The worktree refusal goes between Dozer data and owner (P8). |
| The new-operator dialog shows main's error verbatim. | `src/renderer/src/operators/NewOperatorDialog.tsx:121`, `:155` | No renderer change. |
| A test already starts a session through a link (to the chat folder). | `tests/chatManager.test.ts:123-130` | Pattern for the new tests. |
| A test already drives the IPC `sessions:start` handler with a `recordStart` spy. | `tests/chatHandoverManager.test.ts:6-13`, `:312-327` | Pattern for the IPC test. |
| On macOS, `mktemp -d` and `os.tmpdir()` sit under `/var/folders`, a link to `/private/var/folders`. | `realpath "$(mktemp -d)"` prints `/private/var/folders/...` | 210 smoke step 5 fails as written (B3.1); tests with tmpdir fixtures that are not resolved may see a different path (B1.5). |
| 210 smoke step 5 uses `$S` from `mktemp -d`. | `docs/slices/210-operators-core.md:428`, `:439-441` | Corrected in B3.1. |
| A run that reports `news: false` closes by itself. | `src/main/schedules/tools.ts:40`; fake: `src/main/sessions/devFakeSdk.ts:646-650` (`report (news\|quiet)(?:\|summary)`) | 209 smoke step 3 (`report quiet`) cannot show an open run (B3.2). |
| `report news` needs a summary. | `src/main/schedules/tools.ts:266` (`Give a one-line summary when there is news.`) | The corrected step uses `report news\|hello`. |
| A Codex resume sends `thread/resume` without `dynamicTools`. | `runner.ts:420-434` | The model is not told the tools after a resume. |
| A reopened Codex session still answers a tool call. | `runner.ts:181` (`linksOn = deps.links !== undefined`), `:189` (the handler gets `deps.links` while `linksOn`); `manager.ts:3673` (`links: this.codexLinks(live)` on every runner, resumed or not) | Decision 2437 and 213 B3.6 say "no Dozer tools"; that is wrong (B3.3). |
| CODEX-FACTS says Dozer passes the tools on every start and resume. | `docs/CODEX-FACTS.md:515`; `:522` says the opposite, correctly | Line 515 is corrected (B3.4). |
| Decision 2437 text. | `DECISIONS.md:3092` | Amended by P5 at release. |
| 213 B3.6 text. | `docs/slices/213-schedules-codex-copilot.md:103` | Corrected in B3.3. |
| The guide's Limits list. | `docs/user/operators.md:67-78` | One line added (B4). |

## Behaviour

### B1 Every session start stores the real path (`src/main/sessions/realPath.ts`, `manager.ts`, `ipc/sessions.ts`)

1. New file `src/main/sessions/realPath.ts` exports `realOrGiven(path: string): string`: `realpathSync(path)` (the JS one, not `.native`, as
   `manager.ts:554` uses today); on any throw it returns `path` unchanged. `startSession` (`manager.ts:551-557`) uses it for `requested`
   (same behaviour as today), and `newLive` at `manager.ts:588` gets `projectPath: requested` instead of `request.projectPath`. Nothing else
   in `startSession` reads `request.projectPath` after that line; where something does, it reads `requested` too. Because of this, every
   start (new, resume, scheduled run, nested, linked, Assistant, operator) stores and launches with the real path. A folder that does not
   exist keeps the path as given (today's rule).
2. Handover: `newContinuation` (`manager.ts:1655-1661`) sets `projectPath: realOrGiven(source.projectPath)`. That covers the Claude handover
   (`:1634`) and the Copilot handover (`:1786`). A chat's folder is already real (`src/main/sessions/chat.ts:36`), so a chat handover is
   unchanged.
3. `src/main/ipc/sessions.ts:46`: `recordStart({ projectPath: started.projectPath, profileId: started.profileId })`. So the space row of a
   new start holds the real path as well, and an operator's folder reached through a link does not come back as a space.
4. Stored rows are not rewritten (P2). An old session stored with a link path keeps it until it is reopened (P3) or handed over (P4).
   Schedules keep the `projectPath` they were made with; their runs start in the real path (B1.1).
5. Existing tests: a test that now fails ONLY because its fixture path under `os.tmpdir()` comes back resolved (macOS `/private/var/...`)
   gets its fixture wrapped in `realpathSync` (the pattern of `tests/chatManager.test.ts:18`), never a weaker assertion. The coder lists
   each such file in the report. A test with a path that does not exist (`/work/alpha`, `/tmp/project`) is unchanged.

### B2 A Claude worktree is refused as an operator's folder (`src/main/operators/validate.ts`)

1. `checkExistingFolder` (`validate.ts:79-94`), after the check `This folder is part of Dozer's own data.` (`:90`) and before the owner check
   (`:91-92`): `if (homeKeyOf(realPath) !== realPath) return { ok: false, error: 'This folder is a Claude worktree. Pick its repo instead.' }`.
   `homeKeyOf` is imported from `../../shared/operators`. So a folder that IS `<repo>/.claude/worktrees/<w>` or lies inside one is refused,
   with either separator; `<repo>/.claude/worktrees` itself and `<repo>` are not.
2. Order of the refusals afterwards (P8): `Folder not found.`, `This folder belongs to chats.`, `This folder is part of Dozer's own data.`,
   `This folder is a Claude worktree. Pick its repo instead.`, `This folder already belongs to <name>.` A worktree of a repo that operator
   `Tank` already has gives the worktree text.
3. The dialog shows the text as it shows every error of main (`NewOperatorDialog.tsx:121`); no renderer change. The remote dialog (slice
   215) gets it from the host's own `checkExistingFolder`.
4. An operator already stored with a worktree folder (possible since 1.2.0) is left as it is.

### B3 Corrections of older texts (docs only; the coder makes these edits)

1. `docs/slices/210-operators-core.md`, Smoke: line 428 `S=$(mktemp -d)` becomes `S=$(cd "$(mktemp -d)" && pwd -P)   # the real path: on macOS
   mktemp gives /var/folders, a link to /private/var/folders (slice 218)`. Step 5 (`:439-441`) is unchanged.
2. `docs/slices/209-schedules-tab.md:276`, step 3: `say hi report quiet` becomes `say hi report news|hello`. The rest of the step is unchanged.
   Add at the end of that step: `(slice 218: a quiet run closes by itself, so it would not show as an open run.)`
3. `docs/slices/213-schedules-codex-copilot.md:103`, B3.6 becomes: `6. A Codex session reopened after its process ended is not offered
   Dozer's tools (thread/resume carries no dynamicTools); a tool call it still makes is answered as in a new session, with the same cards. A
   schedule is best made from a new session. (Corrected by slice 218: decision 2437 as amended by 2538.)`
4. `docs/CODEX-FACTS.md:515`: keep the measured part, replace the last sentence `Dozer keeps passing the tools on every start and resume.`
   with `Dozer passes the tools only on thread/start; a call after a resume is still answered (runner.ts linksOn stays true), but the model
   is not told the tools (slice 218).` Line 522 stays.

### B4 Guide and changelog

See `## User guide and changelog`.

## Interfaces

```ts
// src/main/sessions/realPath.ts (new)
import { realpathSync } from 'node:fs'

/** Slice 218 (B1): the real path of a folder, so a session reached through a link stores what the CLI and the operators store; a path that cannot be resolved stays as given. */
export function realOrGiven(path: string): string
```

No change to `src/shared/contracts.ts`, to any IPC signature or to the preload.

## Decisions

Followed: 112 (Spaces), 1901 (Scheduled group key), 1547 (Remote roll-up), 2348 (a session belongs to an operator by its folder), 2351 (one
operator per folder), 2437 (amended by P5).

Asked of waldo in this spec session (2026-12-23), released as decisions 2534-2544:

- P1 (decision 2534) Symlinked folders: every session start stores the real path of its folder (`startSession` stores the realpath it already computes) and
  `recordStart` gets it too; no extra field, no resolving in `operatorOfPath`. (waldo: "Real path at start")
- P2 (decision 2535) Rows stored before this slice with a link path are left as they are; nothing is rewritten. (waldo: "Leave them")
- P3 (decision 2536) A resume of an old session goes through the same start and stores the real path from then on. (waldo: "Real path on resume")
- P4 (decision 2537) A handover (`newContinuation`) stores the real path of the source's folder as well. (waldo: "Yes, real path")
- P5 (decision 2538) Decision 2437 amended: a reopened Codex session is not offered Dozer's tools; a tool call it still makes is answered, with the usual
  cards; a schedule is best made from a new session. Code unchanged; 213 B3.6 and CODEX-FACTS T2 corrected. (waldo: "Fix the words")
- P6 (decision 2539) A folder inside a Claude worktree is refused as an operator's existing folder. (waldo: "Refuse it")
- P7 (decision 2540) Its text: `This folder is a Claude worktree. Pick its repo instead.` (waldo: "Pick the repo instead")
- P8 (decision 2541) That check runs after `This folder is part of Dozer's own data.` and before the owner check. (waldo: "Before the owner check")
- P9 (decision 2542) The corrections of 210 smoke step 5, 209 smoke step 3, 213 B3.6 and CODEX-FACTS T2 are part of this slice. (waldo: all three items)
- P10 (decision 2543) Guide: one Limits line; changelog: one fix line (texts below). (waldo: "Limit + one fix line")
- P11 (decision 2544) One part. (waldo: "One part")

## Tests (Red first)

`tests/sessionsRealPath.test.ts` (new; harness `createHarness` from `tests/fakes/sessionsHarness.ts`; folders from
`mkdtempSync(join(tmpdir(), 'dozer-realpath-'))`, `real = realpathSync(root)`, a folder `real/work` and a link `real/link -> real/work`
made with `symlinkSync`):

1. `realOrGiven` of the link returns `real/work`; of `/no/such/folder-218` returns `/no/such/folder-218`.
2. `manager.start({ profileId: 'p1', projectPath: link, firstMessage: 'x' })`: the returned summary, `h.repository.get(id)` and the launch
   options' `cwd` (`h.runs[0].options.cwd`) all hold `real/work`.
3. Start with `projectPath: '/no/such/folder-218'` (manager directly): the stored `projectPath` is `/no/such/folder-218`.
4. Resume: `h.repository.upsert(summary({ id: R, profileId: 'p1', accountId: 'a1', projectPath: link, status: 'done' }))` (not opened), then
   `manager.start({ profileId: 'p1', projectPath: link, resumeSessionId: R, firstMessage: 'again' })`: `h.runs[0].options.resume` is `R` and
   `h.repository.get(R).projectPath` is `real/work` (pattern: `tests/chatManager.test.ts:76-82`).
5. Scheduled run: `manager.startScheduledRun({ ...schedule, projectPath: link }, null, new Date())`: the run's stored `projectPath` is
   `real/work`.
6. Handover: the `setup()` of `tests/handoverManager.test.ts:32-55` (fake `locate` and `copy`), copied into the new file;
   `h.repository.upsert(summary({ id: H, profileId: 'p1', accountId: 'a1', projectPath: link, status: 'done' }))` (not opened), then
   `continueOnAccount(H, 'pb')`: the created session's `projectPath` is `real/work`.
7. Operator match end to end: `operatorOfPath([{ homePath: real/work, removedAt: null }], startedSummary.projectPath)` is defined for a
   session started through `link`.
8. IPC (the `vi.mock` pattern of `tests/chatHandoverManager.test.ts:6-13`): `sessions:start` with `projectPath: link` calls `recordStart`
   with `{ projectPath: real/work, profileId: 'p1' }`.

`tests/operatorsValidate.test.ts` (add):

9. A real folder `repo/.claude/worktrees/w` exists: `checkExistingFolder(<that>, deps([]))` is `{ ok: false, error: 'This folder is a Claude
   worktree. Pick its repo instead.' }`.
10. `repo/.claude/worktrees/w/sub`: the same error.
11. `repo/.claude/worktrees` (the folder itself) and `repo`: `ok: true`.
12. A link `elsewhere -> repo/.claude/worktrees/w`: the same worktree error (the check runs on the real path).
13. Operator `Tank` owns `repo`; `repo/.claude/worktrees/w`: the worktree error, not `This folder already belongs to Tank.` (P8).
14. Unchanged: a worktree under `DOZER_HOME` still gives `This folder is part of Dozer's own data.`

**Mutation:** in `manager.ts` `startSession`, put back `projectPath: request.projectPath` on the `newLive` call. Tests 2, 4, 5 and 7 of
`tests/sessionsRealPath.test.ts` must fail. (Second, for B2: drop the worktree line in `checkExistingFolder`; tests 9, 10, 12, 13 fail.)

## Smoke

```
S=$(cd "$(mktemp -d)" && pwd -P)
mkdir -p $S/real/work $S/repo/.claude/worktrees/w && ln -s $S/real/work $S/link && git -C $S/repo init -q
DOZER_HOME=$S/home DOZER_FAKE_SDK=1 DOZER_TEST_COPY=1 scripts/smoke.sh   # scratch --user-data-dir, TEST COPY banner
```

1. Profile `Test-Link` (fake SDK). New operator `Linker`, Advanced, `Use an existing folder`, `$S/real/work`, `Create`. Mark its first
   conversation Done.
2. Start a normal session in `$S/link` (New session, folder `$S/link`): it shows under `Linker`, not under Spaces; its header reads
   `Test-Link · Linker`. `Spaces` has no row `link` and no row `work`.
3. Open `Settings of Linker`: Remove is disabled with `Mark its 1 open conversation Done first.` Mark it Done.
4. New operator `Wt`, `Use an existing folder`, `$S/repo/.claude/worktrees/w`: the dialog shows `This folder is a Claude worktree. Pick its
   repo instead.` and no operator is made. With `$S/repo` it is made.
5. Stop only the smoke's own pid.

**Manual steps for waldo:** none.

## User guide and changelog

`docs/user/operators.md`, section `Limits`, after the line `- One operator per folder. ...` (line 70), add:

`- A Claude worktree (a folder inside .claude/worktrees) cannot be an operator's folder; pick its repo instead.`

`CHANGELOG.md`, under `## Unreleased`:

`- Fixed: a session started through a link to an operator's folder now shows under that operator.`

## Files

Owned: `src/main/sessions/realPath.ts` (new), `tests/sessionsRealPath.test.ts` (new).

Edits (one concern each):

- `src/main/sessions/manager.ts`: `startSession` uses `realOrGiven` and stores `requested` (B1.1); `newContinuation` resolves (B1.2).
- `src/main/ipc/sessions.ts:46`: `recordStart` with `started.projectPath` (B1.3).
- `src/main/operators/validate.ts`: the worktree refusal (B2.1).
- `tests/operatorsValidate.test.ts`: tests 9-14.
- Tests of other slices only as B1.5 allows (fixture wrapped in `realpathSync`), listed in the report.
- `docs/slices/209-schedules-tab.md`, `docs/slices/210-operators-core.md`, `docs/slices/213-schedules-codex-copilot.md`,
  `docs/CODEX-FACTS.md`: the texts of B3.
- `docs/user/operators.md`, `CHANGELOG.md`: the lines above.
- `docs/slices/STATUS.md`: the row of 218.

## Done when

The rules of `docs/slices/README.md`, `npm test`, `npm run typecheck` and `npm run build` green, the mutation shown failing, the smoke done,
the `STATUS.md` row of 218 set to done, the review by `dozer-reviewer` returns LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
