# Slice 22: Continue a session on another account

`queued`: P1-P11 decided (decision 91); M1 done: probes P-A and P-B passed, results in `docs/SDK-FACTS.md` (22a skips its probe step and starts at the tests). Depends on: 14c (accounts), 20 (last landed, `fed9629`), decisions 62, 63, 65, 69,
73, 76, 77, 78, 80, 90. Two slices, in order: **22a** main process (probes, copy, manager, migration, IPC), then **22b** renderer
(banner, dialog, Needs me, links). 22b starts once 22a has landed (it codes against the contract block below, which 22a adds).
Owns: see "Files".

## Goal

When a session runs out of usage on its subscription (`rate_limit_event`, `status: 'rejected'`), it shows in Needs me with the
limit and its reset time, and its header offers "Continue on another account…". That copies the transcript (`<id>.jsonl` plus
the `<id>/` folder) into the chosen account's config dir, new files only, and creates a linked session that, on its first message,
resumes the copy with `forkSession` under a new id: the whole conversation carries over, the original stays byte-identical and is
marked Done. The same button works before running out (manual handover).

**Out of scope, by name:** handover of archive hits or sessions from outside Claunes (`origin` not `claunes`; archive Resume of
decision 73 covers those); an automatic handover without a click; sending a first message automatically; a token or cost estimate
beyond the transcript size; notifications or the dock badge for usage limits (decisions 23, 24 unchanged); deleting the copies in
the target account; changing the archive index; the `sessionStore` route (rejected by decision 90).

## Verified against the code (2026-11-05, commit `fed9629` plus the uncommitted decision 90, SDK-FACTS section and probe script)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Copy + `resume` + `forkSession` across two logins works; signed thinking accepted; new id; source byte-identical; `session-owner` lines stay those of the source | `docs/SDK-FACTS.md:312-326`, `scripts/probe-account-handover.ts:114-150` | The mechanism; attribution comes only from `sessions.account_id` (the target), never from the transcript |
| Not covered by that probe: sub-agent and `tool-results/` folders, a fixed id for the fork, a long session's cache miss | `docs/SDK-FACTS.md:325-326` | Probes P-A and P-B are step 1 of 22a; the cost is a warning text, not a number |
| `Options.sessionId` "Cannot be used with `continue` or `resume` unless `forkSession` is also set (to specify a custom ID for the forked session)" | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:2171-2176` (SDK 0.3.318) | The new session can own its id before the process starts (manager keys everything by id); NOT run yet, so probe P-A. `SDK-FACTS.md:184` still says "must not be combined"; 22a rewrites that line after P-A |
| `forkSession?: boolean` "Use with `resume`" | `sdk.d.ts:1782-1786` | Option of the first launch of a continuation only |
| The SDK maps `forkSession` to `--fork-session` | `LC_ALL=C perl -ne 'while(/(.{0,120}fork-session.{0,60})/g){print "$1\n"}' node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs` prints `if(this.options.forkSession)q.push("--fork-session")` | `argvExposure` must classify it (no value, no secret) |
| `argvExposure` throws for an option not in `ARGV_KEYS`/`NON_ARGV_KEYS`; `forkSession` is in neither | `src/main/setups/argv.ts:19-41, 61-64` | 22a adds `'forkSession'` to `ARGV_KEYS` and `if (options.forkSession) out.push('--fork-session')` |
| `SDKRateLimitEvent { type: 'rate_limit_event'; rate_limit_info; uuid; session_id }`; `SDKRateLimitInfo.status: 'allowed' \| 'allowed_warning' \| 'rejected'`, `resetsAt?: number`, `rateLimitType?: 'five_hour' \| 'seven_day' \| 'seven_day_opus' \| 'seven_day_sonnet' \| 'seven_day_overage_included' \| 'overage'`, `overageStatus?`, `overageDisabledReason?` (incl. `'out_of_credits'`), `isUsingOverage?` | `sdk.d.ts:5959-5985` | Trigger and fields of `UsageLimit` |
| `resetsAt` is unix epoch **seconds**; "A rejected window alone does not mean requests are refused; the top-level status says whether they are" | `LC_ALL=C strings -n 20 node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude \| grep 'resetsAt is unix epoch seconds'` (CLI 2.1.318 doc string) | `resetsAt * 1000` → ISO; trigger on the TOP-LEVEL `status` only |
| "While set, overageStatus allowed / allowed_warning means paid extra usage covers the overflow (nothing will be cut off)" | same `strings` command, `grep 'While set, overageStatus allowed'` | A rejection can be followed by a successful turn on overage: a success clears the usage limit (B4) |
| Nothing in `src/main` reads `rate_limit_event`; `translate()` returns `[]` for unknown types | `grep -rn rate_limit src/main` (only `probe` script), `src/main/sessions/translate.ts:111-112` | 22a handles the event in `SessionManager.handleMessage`, not in `translate` |
| `launch(live, resume)` builds options and ends with `...(resume ? { resume: summary.id } : { sessionId: summary.id })` | `src/main/sessions/manager.ts:385-419` | The fork branch goes into that one spread |
| `ensureRun` launches with `resume = summary.started !== false`; `launch` deletes `started` once the process runs | `manager.ts:368-374, 427` | A continuation is created with `started: false`, so its first launch is the non-resume branch, where the fork goes; later launches resume its own id |
| `accountFor` refuses a missing/deleted account and calls `assertNotSourceDir` (decision 65) | `manager.ts:109-115, 377-383` | The target account goes through `accountFor`; `~/.claude` can never be a target |
| `closeRun` sets `live.run = null`, closes the queue, removes the run files, calls `run.close()`; `pump` keeps draining a replaced run and returns when the stream ends | `manager.ts:564-576, 460-485` | Stopping the source = `closeRun` + waiting for its `pump` promise (stream end = process gone) |
| `markDone` = `apply('mark_done')` + `closeRun` + `endedAt`; `mark_done` only from `idle`, `error`, `interrupted` | `manager.ts:255-263`, `src/shared/sessionState.ts:36` | The source is marked Done the same way; a source already `done` stays as it is |
| `beginTurn` clears `unread`/`needsMeSince`; `onTurnResult` sets `needsMeSince` only on success | `manager.ts:551-562, 502-523` | Usage-limited sessions are ordered by `usageLimit.at`, not by `needsMeSince` |
| `rehydrate` restores a stored `claunes` summary without a process | `manager.ts:691-716` | `continuedFromId` and `usageLimit` must be persisted (migration 8) so a restart keeps both |
| `SessionSummary` and `NewSessionRequest` are add-only; `ChatEvent` `notice` has `level` and `text` | `src/shared/contracts.ts:117-142, 197-209, 233-246` | New optional fields only |
| A new `sessions` method needs only the contract line and the handler (generic bridge, proxy API) | `src/shared/ipc.ts:4, 25-34` | No preload edit |
| `sessions.start` handler calls `spacesService().recordStart` after a start | `src/main/ipc/sessions.ts:25-31` | The continuation handler does the same (decision 77: last-used profile is the target's) |
| Sessions table columns are listed in `SESSION_COLUMNS`; `toSummary` maps rows; `upsert` names every column | `src/main/db/repositories.ts:15-61, 63-96` | Migration 8 adds two columns; all three places gain them |
| Migrations follow the `PRAGMA table_info` + `ALTER TABLE` pattern; registry is an ordered array | `src/main/db/migrations/005_session_started.ts`, `migrations/index.ts` | `008_session_handover.ts` |
| `findTranscript(configDir, projectPath, sessionId)` finds `<configDir>/projects/<slug>/<id>.jsonl` (slug candidates, then every folder) | `src/main/archive/sessionEnd.ts:73-90` | The live source locator reuses it; the slug is the folder it was found in |
| `walkFiles(dir)` lists regular files recursively, skips symlinks, missing dir → `[]` | `src/main/archive/copy/walk.ts:14-38` | Lists `<slug>/<id>/**` (subagents, tool-results) of the live source |
| The archive copies every regular file under an account's `projects/` to `<archive>/<rootId>/projects/<same rel path>`; later versions are `<name>.v<n>.<ext>`; finished ones become `<file>.gz` | `src/main/archive/copy/copier.ts:33-48`, `compress.ts:62-91` | The archive source takes the highest `version` per `source_path` and gunzips `.gz` |
| `archive_files(session_id, profile_id, account_id, source_path, archive_path, version, compressed, ...)`; sub-folder files carry the session id of their folder; `account_id` = archive root id = account id | `src/main/db/migrations/001_initial.ts:33-46`, `004_account_backfill.ts:15-18`, `src/main/archive/index/service.ts:56-66, 124-126` | Archive lookup: `WHERE session_id = ? AND account_id = ?` (the source account) |
| `getAccount` and `listAccounts` exclude deleted accounts | `src/main/profiles/store.ts:69-80` | A deleted source account has no config dir: the archive is the only source then |
| The archive copier also watches target account dirs, so the copied `<sourceId>.jsonl` there is archived and indexed under the same session id; the indexer leaves a `claunes` row alone (`liveRow`) and writes only derived data (FTS rows, tool and file counts) | `src/main/archive/copy/roots.ts:21-35`, `src/main/archive/index/indexer.ts:176-187`; search returns one hit per session (`search.ts:44-46`) | Only Claunes sessions can be handed over, so the source row is never overwritten; the FTS rows of that session exist twice (P10) |
| Needs me list: `origin === 'claunes' && needsMe(status, unread)`, waiting first then the rest, both by `needsMeSince` | `src/main/overview/needsMe.ts:18-21`, `src/shared/sessionState.ts:47-49` | 22a extends `needsMeList` (pure, also used by the renderer at `OverviewProvider.tsx:96`) |
| `NeedsMe` row text is `<profile> · <project> · <reason>`, `reason()` gives "has a question" / "needs permission" / "finished" | `src/renderer/src/overview/NeedsMe.tsx:14-17, 46-56` | 22b adds the usage-limit reason |
| `SessionView` header: title, profile chip · account label · project, pickers, Done button; `ChatPane` below | `src/renderer/src/overview/SessionView.tsx:61-95` | 22b adds the banner, the button and the two links |
| Fake SDK test seam: `createFakeSdk()` returns `runs: FakeRun[]`; `FakeRun.emit(message)` pushes an `SDKMessage`; each run keeps its `options` | `tests/fakes/fakeSdk.ts:12-45, 92-104` | Tests emit `rateLimitEvent(...)` and read `runs[n].options` |
| Message helpers live in `src/main/sessions/fakeMessages.ts` (`systemInit`, `resultError`, ...), re-exported by the fake | `fakeMessages.ts:10-121`, `tests/fakes/fakeSdk.ts:106` | 22a adds `rateLimitEvent()` there |
| The dev fake SDK picks a script by prompt text and writes no transcript | `src/main/sessions/devFakeSdk.ts:1-14` | Smoke can show the usage-limit state and the dialog, not a real copy (copy is covered by unit tests and a manual step) |
| Tests: vitest, node environment, `tests/**/*.test.ts`, `CLAUNES_HOME` is a scratch dir | `vitest.config.mts:10` | Renderer rules live in pure modules (`src/renderer/src/handover/model.ts`) |

## Probes (22a, step 1, before any production code)

Both need two logged-in TEST accounts in a scratch Claunes home, so **waldo runs them** (manual step M1); the coder only extends
the script and its header comment. The slice stops after this step until the results are in `docs/SDK-FACTS.md`.

- **P-A, fixed fork id.** In `scripts/probe-account-handover.ts`, step 3 passes `sessionId: <randomUUID()>` together with
  `resume: idA, forkSession: true`. New checks: `PASS  B: fork uses the given session id` when `b.sessionId === fixedId`, and
  `PASS  B: transcript <fixedId>.jsonl exists only in B`. If either fails: stop, record it, report to waldo (P9); do not design around it.
- **P-B, sub-agent and tool-results folders.** Step 1 adds `'Task'` (and `'Agent'`, whichever the init `tools` list holds) to
  `allowedTools` and asks A to "use a subagent to read note.txt". New checks: `PASS  A: session folder <id>/subagents exists`,
  `PASS  B: copied folder identical` (sha-256 of every file under `<id>/` equal in A and B), and B's turn still succeeds.
  `tool-results/` cannot be forced reliably; the probe prints `note  tool-results folder present|absent` without failing.
- Record: append "P-A and P-B (slice 22a)" results under the decision 90 section of `docs/SDK-FACTS.md` and rewrite line 184
  (`sessionId` with `resume`) to the verified statement.
- Not probeable on demand: the exact stream of a real rejected turn. 22a logs every `rate_limit_event` (B2), so waldo's next real
  exhaustion records it (manual step M3).

## Behaviour

`B<n>`, each with its file and function.

1. **B1 Contracts.** Add the types and methods of "Interfaces" to `src/shared/contracts.ts` (22a). Add-only.
2. **B2 Seeing the event.** `SessionManager.handleMessage` (`src/main/sessions/manager.ts`): for a message with
   `type === 'rate_limit_event'`, log `log('info', 'sessions', 'rate limit event', { sessionId, status, rateLimitType, resetsAt,
   overageStatus, overageDisabledReason, isUsingOverage })` (these fields only; no text, no ids of accounts). When the top-level
   `rate_limit_info.status === 'rejected'`, call `this.onUsageRejected(live, info)`. Any other status does nothing else.
3. **B3 `onUsageRejected`.** Sets `live.summary.usageLimit = usageLimitFrom(info, now)` (`src/shared/usageLimit.ts`, below) and
   publishes. Appends at most one notice per turn (`LiveSession.usageNoticed`, reset in `beginTurn`), level `warning`, text
   `usageNoticeText(limit, now)`:
   - with `resetsAt`: `Out of usage: <label>, resets <when>. Continue on another account from the session header, or send again after the reset.`
   - without: `Out of usage: <label>. Continue on another account from the session header, or send again later.`
4. **B4 Clearing.** `usageLimit` becomes `null` in: `beginTurn` (a new send), `onTurnResult` with `success`, `markDone`, and on the
   source in `continueOnAccount` (B9). A failed turn result keeps it. Nothing else clears it (a reset time in the past stays shown
   until the user acts).
5. **B5 Labels** (`src/shared/usageLimit.ts`, pure, used by main and renderer):
   - `usageLimitFrom(info, now)`: `{ at: now ISO, resetsAt: typeof info.resetsAt === 'number' ? new Date(info.resetsAt * 1000).toISOString() : null, rateLimitType: string|null, overageDisabledReason: string|null }`.
   - `limitLabel(limit)`: `five_hour` → `5-hour limit`; `seven_day` and `seven_day_overage_included` → `weekly limit`;
     `seven_day_opus` → `weekly Opus limit`; `seven_day_sonnet` → `weekly Sonnet limit`; `overage` → `extra usage limit`; anything
     else or null → `usage limit`. When `overageDisabledReason === 'out_of_credits'` append ` (no extra usage credits left)`.
   - `formatReset(resetsAtIso, now)`: local time, 24 h, zero-padded. Same local calendar day → `at HH:MM`; otherwise
     `on Ddd D Mmm at HH:MM` with the fixed English arrays `Sun..Sat` and `Jan..Dec` (no `Intl`, no locale). Example
     `on Fri 7 Nov at 09:05`.
6. **B6 Needs me.** `needsMeList` (`src/main/overview/needsMe.ts`): a `claunes` session is usage-limited when `usageLimit` is set
   and its status is `idle`, `error` or `interrupted`. Order (P1): waiting (as now), then usage-limited by `usageLimit.at` oldest
   first (id as tie-break), then the other Needs me entries (as now). A session appears once.
7. **B7 Targets.** `handoverTargets(profiles, accounts, sourceAccountId)` (`src/main/handover/targets.ts`, pure): one entry per
   live profile (`deletedAt === null`) whose `accountId` names a live account that is not the source account and whose
   `lastAuthState === 'logged_in'`. Sorted by account label, then profile name, both `localeCompare(…, 'en', { sensitivity: 'base' })`,
   then profile id. (P3.) `~/.claude` can never be in it: it is no account (decision 65); `accountFor` refuses it again in B9.
8. **B8 Preview.** `SessionManager.handoverPreview(id): Promise<HandoverPreview>`. `blockedReason`, first match wins:
   - `origin !== 'claunes'` → `Only sessions started in Claunes can be continued on another account.`
   - `started === false` → `This session has no conversation yet. Start a new session on the other profile instead.`
   - status `working` or `waiting` → `Stop the session first: it is still working.`
   - no source (B10 finds nothing) → `The transcript of this session is gone from its account and the archive has no copy, so it cannot be continued elsewhere.`
   Then `targets` (B7), `source` (`'account' | 'archive' | null`) and `transcriptBytes` (sum of the files B10 found, or null).
   Blocked previews still list targets. No process starts, nothing is written.
9. **B9 `continueOnAccount(id, targetProfileId)`** (`manager.ts`), in this order; any throw before step 5 leaves no new record:
   1. Re-check B8's blocked reasons; throw `new Error(blockedReason)`.
   2. `profile = getProfile(targetProfileId)` (throws for unknown); `account = accountFor(profile.accountId ?? null, profile.name)`.
      `account.id === source.accountId` → throw `Pick a profile on another account: this one uses the same account as the session.`
      `account.lastAuthState !== 'logged_in'` → throw `<account.label> is not logged in. Log in to it first.`
   3. Stop the source: `closeRun(source)`, then `await Promise.race([source.pumpDone, timeout(HANDOVER_STOP_TIMEOUT_MS = 5000)])`.
      Timed out → throw `Claude Code did not stop within 5 seconds. Try again.` (`LiveSession.pumpDone` is the promise of `pump`, set in `launch`.)
   4. `copied = await deps.handover.copy(source summary, sourceAccount (getAccount, may be undefined), account)` (B10, B11).
   5. Create the continuation: new `randomUUID()`; summary `{ profileId: profile.id, accountId: account.id, projectPath: source.projectPath,
      title: source.title, titleSource: source.titleSource === 'manual' ? 'manual' : 'generated', origin: 'claunes', status: 'idle',
      waitingKind: null, unread: false, needsMeSince: null, model: source.model, permissionMode: source.permissionMode, startedAt: now,
      endedAt: null, turns: 0, started: false, continuedFromId: source.id, usageLimit: null }` (P5, P6). `assertOffered(permissionMode)`.
      Store in `sessions`, publish, append notice level `info`:
      `Continued from “<source title>” on <source account label>. The whole conversation was copied (<formatBytes(copied.bytes)>, from <the account | the archive>). Your first message re-reads it without the prompt cache, which uses more of this account's usage than a normal turn.`
      (`<source account label>` = `getAccount(source.accountId)?.label ?? 'another account'`.)
   6. Source: `usageLimit = null`; if `canTransition(status, 'mark_done')` → `apply('mark_done')`, `endedAt = now`, `unread = false`,
      `needsMeSince = null` (P4); append notice `info` `Continued on <account.label> as a new session.`; publish.
   7. Return the new summary.
10. **B10 Locating the source** (`src/main/handover/source.ts`, `locateHandoverSource`). Only one source is used per handover (P7):
    - **account**: when the source account is live and `findTranscript(configDir, projectPath, id)` finds `<id>.jsonl`. Files: that
      file (`relPath` `projects/<slug>/<id>.jsonl`) plus every file of `walkFiles(<configDir>/projects/<slug>/<id>)` (`relPath`
      `projects/<slug>/<id>/<rest>`).
    - **archive**, otherwise: rows of `archive_files` with `session_id = id AND account_id = source.accountId`; per `source_path`
      the highest `version`; a row is used only when its `source_path` has a segment `projects`, followed by a slug segment, followed
      by `<id>.jsonl` or `<id>` (then the rest). `relPath` is built from those segments of `source_path` (never from `archive_path`).
      `gz = compressed || archive_path.endsWith('.gz')`. No main `<id>.jsonl` row → no source.
    - none → `undefined`. `bytes` = sum of on-disk sizes (`fs.stat` of the source file or archive copy).
11. **B11 Copying** (`src/main/handover/copy.ts`, `copyHandoverFiles(source, targetConfigDir, sourceDir)`):
    - Refuses (throws, nothing written) when `targetConfigDir` is `sourceDir` (`~/.claude`) or inside it, when any `relPath` is
      absolute, contains `..`, or does not start with `projects/`, or when a resolved target is not below `<targetConfigDir>/projects/`.
    - Pre-check pass over all files: a target that exists and is a regular file with the same sha-256 as the source content
      (gunzipped for `gz`) is `reused`; one that exists with other content (or is not a regular file) → throw
      `<relPath> already exists in the target account with other content. Nothing was copied.` before any write (P8).
    - Write pass: `mkdir -p` the parent; plain → `fs.copyFile(from, to, fs.constants.COPYFILE_EXCL)`; gz → `zlib.gunzip` with
      `maxOutputLength: 1 GiB` into memory, then `fs.writeFile(to, buffer, { flag: 'wx', mode: 0o600 })`. Never overwrite,
      never delete, never touch any other path. A write error stops the pass and throws `Copying <relPath> failed: <message>. Files already copied stay in the target account.`
    - Returns `{ from: 'account' | 'archive', files: number, reused: number, bytes: number }`.
12. **B12 First launch of a continuation.** `launch` (`manager.ts:418`) becomes:
    `...(resume ? { resume: summary.id } : summary.continuedFromId ? { resume: summary.continuedFromId, forkSession: true, sessionId: summary.id } : { sessionId: summary.id })`.
    Later launches take the `resume: summary.id` branch (because `started` is gone). No other launch option changes; the target
    profile's setup comes from `setupOptions` as for any session (decision 63).
13. **B13 Persistence.** Migration 8, `src/main/db/migrations/008_session_handover.ts`, `name: 'session_handover'`: adds
    `continued_from_id TEXT` and `usage_limit TEXT` to `sessions` when absent (`PRAGMA table_info`). `upsert` writes
    `continued_from_id = s.continuedFromId ?? null` and `usage_limit = s.usageLimit ? JSON.stringify(s.usageLimit) : null`.
    `toSummary` adds `continuedFromId` when the column is not null, and `usageLimit` when the JSON parses into an object with a
    string `at` (else absent). No backfill.
14. **B14 IPC** (`src/main/ipc/sessions.ts`): `handoverPreview: (id) => sessionManager().handoverPreview(parseId(id))`;
    `continueOnAccount: async (id, profileId) => { const s = await sessionManager().continueOnAccount(parseId(id), parseId(profileId, 'profile id')); spacesService().recordStart({ projectPath: s.projectPath, profileId: s.profileId }); return s }`.
15. **B15 Wiring** (`src/main/sessions/singleton.ts`): `handover: { listProfiles: () => getProfileStore().list(), listAccounts: () => getProfileStore().listAccounts(),
    locate: (summary, account) => locateHandoverSource({ summary, sourceAccount: account, sourceAccountId: summary.accountId, archiveFiles: (id, accountId) => archiveFilesForSession(getDb(), id, accountId) }),
    copy: (source, target) => copyHandoverFiles(source, target.configDir, paths.defaultClaudeDir()) }` (`ProfileStore.list()` and
    `listAccounts()` at `src/main/profiles/store.ts:134, 69`; `getDb` from `src/main/db`).
16. **B16 Dev fake SDK** (`src/main/sessions/devFakeSdk.ts`): a prompt containing `usage limit` emits, in order, a
    `rateLimitEvent(sessionId, { status: 'rejected', rateLimitType: 'five_hour', resetsAt: <now + 2 h in seconds> })`, an assistant
    text `You've hit your limit (fake).` and `resultError(sessionId, ['Usage limit reached (fake)'])`. Add the line to the header
    comment's script list.

**22b, renderer** (all text literal):

17. **B17 Banner** (`SessionView.tsx`): when `summary.usageLimit` is set and status is not `done`, a `div.ho-banner` above the chat:
    `Out of usage on <account label>: <limitLabel>, resets <formatReset>.` (without reset: `Out of usage on <account label>: <limitLabel>.`)
    plus a button `Continue on another account…` that opens the dialog.
18. **B18 Header button** (`SessionView.tsx`): `Continue on another account…`, shown for `origin === 'claunes'`; enabled per
    `handoverButtonState(summary)` (`src/renderer/src/handover/model.ts`): disabled with title `Stop the session first` while
    `working`/`waiting`, disabled with title `Send a first message first` when `started === false`, otherwise enabled with title
    `Copy this conversation to another account and continue there` (P2: also before running out).
19. **B19 Links** (`SessionView.tsx`, header sub-line): with `continuedFromId`, ` · Continued from <button.sv-link>“<title of that summary>”</button>`
    (selects it; title `Unknown session` when not in the list); and when `successorOf(summaries, id)` (`model.ts`: the newest
    summary whose `continuedFromId === id`, by `startedAt`) exists, ` · Continued on <account label> →` as a button that selects it.
20. **B20 Dialog** (`src/renderer/src/handover/HandoverDialog.tsx`, modal like `NewSessionDialog`): on open calls
    `api.sessions.handoverPreview(id)`. Heading `Continue on another account`. Lines:
    - `The conversation (<formatBytes(transcriptBytes)>) is copied to the account you pick and continues there as a new session. This session stays as it is and is marked Done.`
    - when `source === 'archive'`: `The account no longer has the transcript; the archive copy is used.`
    - warning `div.ho-warning`: `The first message on the other account re-reads the whole conversation without the prompt cache. That uses more of its usage than a normal turn; for a long session, much more.`
    - `blockedReason` (when set) in `div.sv-error`, and the Continue button disabled.
    - radio list, one row per target: `profileRowLabel(profile, account, authByAccount[account.id])` (existing helper in
      `src/renderer/src/accounts/labels.ts`), preselected by `preselectTarget(targets, spacePin)` (`model.ts`: the space's pinned
      profile when it is a target, else the first).
    - no targets: `No other account is logged in. Log in to another account first.`
    - buttons `Cancel` and `Continue on <profile name>`; while the call runs the button reads `Copying…` and both are disabled.
    - success: close, select the new session. Error: the message (IPC prefix stripped as `SessionView.report` does) in `div.sv-error`; the dialog stays open.
21. **B21 Needs me** (`NeedsMe.tsx`, `reason()`): a usage-limited entry (B6 rule, `isUsageLimited(summary)` exported from
    `src/main/overview/needsMe.ts`) reads `out of usage · resets <formatReset>` (no reset: `out of usage`).
22. **B22 Byte format** (`formatBytes(n)` in `src/shared/usageLimit.ts`): `< 1024` → `<n> B`; `< 1048576` → one decimal `KB`;
    else one decimal `MB` (e.g. `4.2 MB`). Used by main (B9 notice) and renderer.

## Interfaces

```ts
// src/shared/contracts.ts (add-only, 22a)
/** Decision 90: the subscription refused requests (`rate_limit_event`, status 'rejected'). */
export interface UsageLimit {
  /** When Claunes saw the rejection. */
  at: IsoDate
  /** `rate_limit_info.resetsAt` (unix seconds) as ISO; null when the event had none. */
  resetsAt: IsoDate | null
  rateLimitType: string | null
  overageDisabledReason: string | null
}

export interface SessionSummary {
  // ...existing fields...
  /** Decision 90 (add-only): set while the session is out of usage; cleared by a send, a successful turn, Done or a handover. */
  usageLimit?: UsageLimit | null
  /** Decision 90 (add-only): the session this one continues on another account (its first launch forks that transcript). */
  continuedFromId?: SessionId | null
}

/** Decision 90: a profile on another logged-in account that can take a session over. */
export interface HandoverTarget {
  profileId: ProfileId
  accountId: AccountId
}

export interface HandoverPreview {
  targets: HandoverTarget[]
  source: 'account' | 'archive' | null
  transcriptBytes: number | null
  blockedReason: string | null
}

// in ClaunesApi.sessions
/** Decision 90: what a handover of `id` would copy and where it could go. Writes nothing. */
handoverPreview(id: SessionId): Promise<HandoverPreview>
/** Decision 90: copies the transcript to the profile's account, marks `id` Done and returns the new, not yet started session. */
continueOnAccount(id: SessionId, profileId: ProfileId): Promise<SessionSummary>
```

```ts
// src/shared/usageLimit.ts (22a)
export function usageLimitFrom(info: { resetsAt?: number; rateLimitType?: string; overageDisabledReason?: string }, now: Date): UsageLimit
export function limitLabel(limit: Pick<UsageLimit, 'rateLimitType' | 'overageDisabledReason'>): string
export function formatReset(resetsAtIso: IsoDate, now: Date): string
export function usageNoticeText(limit: UsageLimit, now: Date): string
export function formatBytes(n: number): string

// src/main/handover/targets.ts (22a)
export function handoverTargets(profiles: Profile[], accounts: Account[], sourceAccountId: AccountId | null | undefined): HandoverTarget[]

// src/main/handover/source.ts (22a)
export interface HandoverFile { relPath: string; from: string; gz: boolean; bytes: number }
export interface HandoverSource { kind: 'account' | 'archive'; files: HandoverFile[]; bytes: number }
export interface ArchiveFileForHandover { sourcePath: string; archivePath: string; version: number; compressed: boolean }
export function archiveFilesForSession(cdb: ClaunesDb, sessionId: SessionId, accountId: AccountId): ArchiveFileForHandover[]
export async function locateHandoverSource(args: {
  summary: Pick<SessionSummary, 'id' | 'projectPath'>
  sourceAccount: Pick<Account, 'configDir'> | undefined
  archiveFiles: (sessionId: SessionId, accountId: AccountId) => ArchiveFileForHandover[]
  sourceAccountId: AccountId | null | undefined
}): Promise<HandoverSource | undefined>

// src/main/handover/copy.ts (22a)
export interface HandoverCopyResult { from: 'account' | 'archive'; files: number; reused: number; bytes: number }
export async function copyHandoverFiles(source: HandoverSource, targetConfigDir: string, sourceDir: string): Promise<HandoverCopyResult>

// src/main/sessions/manager.ts (22a)
export interface HandoverDeps {
  listProfiles(): Profile[]
  listAccounts(): Account[]
  locate(summary: SessionSummary, sourceAccount: Account | undefined): Promise<HandoverSource | undefined>
  copy(source: HandoverSource, target: Account): Promise<HandoverCopyResult>
}
// SessionManagerDeps gains `handover?: HandoverDeps`; without it both methods throw `Continuing on another account is not available.`
export const HANDOVER_STOP_TIMEOUT_MS = 5000
handoverPreview(id: SessionId): Promise<HandoverPreview>
continueOnAccount(id: SessionId, targetProfileId: ProfileId): Promise<SessionSummary>

// src/main/overview/needsMe.ts (22a)
export function isUsageLimited(s: SessionSummary): boolean

// src/main/sessions/fakeMessages.ts (22a)
export function rateLimitEvent(sessionId: string, info: { status: 'allowed' | 'allowed_warning' | 'rejected'; resetsAt?: number; rateLimitType?: string; overageDisabledReason?: string; overageStatus?: string }): SDKMessage

// src/renderer/src/handover/model.ts (22b)
export function handoverButtonState(s: SessionSummary): { enabled: boolean; title: string }
export function successorOf(summaries: readonly SessionSummary[], id: SessionId): SessionSummary | undefined
export function preselectTarget(targets: readonly HandoverTarget[], spacePin: ProfileId | null): ProfileId | null
```

## Decisions

Follows 90 (mechanism, trigger, exception to 62/63/69, attribution not from `session-owner`), 62/63 (setup injected per session from
the target profile), 65 (`~/.claude` never a source or target account), 73 (setup comes from a live profile), 76 (`started: false`
record), 77 (`recordStart` on the new session), 78 (the Done source collapses into its space's history), 80 (no new argv content:
`--fork-session` carries no value), 20 (Needs me) and 43/86 (workflow).

Decided as recommended (decision 91): P2-P5 by waldo, P1 and P6-P11 by Claude (recommended defaults, waldo did not object):

- **P1 Needs me placement.** Usage-limited sessions after waiting ones and before unread finished ones, oldest rejection first,
  reason `out of usage · resets 14:05`. Alternative: at the end of the list. Recommended because it blocks work like a question does.
- **P2 Manual trigger.** "Continue on another account…" is available whenever the session has run and is not working, also before
  any rejection. Alternative: only after a rejection. Recommended: waldo can switch before a weekly limit bites.
- **P3 What the user picks.** A profile on another logged-in account (the profile brings the setup), listed `Profile · account ·
  plan`, preselected by the space's pin when it is a target, else the first. Alternative: pick an account and take its first profile
  by name (decision 73's rule). Recommended: setups differ per profile (MCP servers, telemetry).
- **P4 The source afterwards.** Marked Done automatically, with a notice and two-way links (`continued_from_id` on the new row; the
  successor is derived). Alternative: leave it as it was. Recommended: two live copies of one conversation invite sending to the wrong one.
- **P5 First message.** No automatic message: the new session opens empty with the notice, the user writes the next prompt (and
  sees the cost warning first). Alternative: send `Continue where you left off.` at once. Recommended: the first turn is the expensive one.
- **P6 Model and mode.** Taken from the source session; the pickers can change them before the first message (decision 76).
  Alternative: the target profile's defaults. Recommended: the conversation continues as it was.
- **P7 Archive fallback.** The archive is used only when the live `<id>.jsonl` is missing (or the source account is deleted); one
  source per handover, never mixed. Recommended: the live file is newest; the archive can lag by its debounce.
- **P8 Existing files in the target.** An identical file counts as copied (`reused`), so a retry after a failed copy and a second
  handover to the same account work; a different file refuses before anything is written. Alternative: refuse whenever any target exists.
- **P9 If probe P-A fails** (a fork cannot take a given id): stop the slice and re-spec (re-key the record at `session_init`).
  Recommended: no workaround without waldo.
- **P10 Index duplicates.** The copy in the target dir is archived and indexed under the same session id: one search hit per
  session still, but its FTS rows exist twice and the archive holds the bytes twice. Accept for now. Alternative: teach the index to
  skip handover copies (touches slice 10's `service.ts`, a skip list).
- **P11 Trigger detail.** Only the top-level `status: 'rejected'` triggers; a later successful turn (paid extra usage) clears it.
  `assistant.error === 'rate_limit'` alone does not trigger (it can be a short-lived API 429). Recommended as decision 90 states.

## Tests (Red first)

22a, `tests/handover*.test.ts` unless named otherwise; every test uses a temp `CLAUNES_HOME`, temp config dirs and the fake SDK.

- `tests/handoverUsageLimit.test.ts`: `usageLimitFrom({ resetsAt: 1762333500, rateLimitType: 'five_hour' }, now)` → `resetsAt === new Date(1762333500000).toISOString()`.
- `handoverUsageLimit`: `limitLabel` for each of the 6 types, null, and `out_of_credits` → the exact strings of B5.
- `handoverUsageLimit`: `formatReset` same day `new Date(2026,10,5,14,5)` vs now `new Date(2026,10,5,9,0)` → `at 14:05`; next day `new Date(2026,10,7,9,5)` → `on Fri 7 Nov at 09:05`.
- `handoverUsageLimit`: `formatBytes(512)` → `512 B`, `(1536)` → `1.5 KB`, `(4404019)` → `4.2 MB`.
- `tests/sessionsUsageLimit.test.ts`: start a session (fake), emit `systemInit`, `rateLimitEvent(id, { status: 'rejected', resetsAt, rateLimitType: 'five_hour' })`, `resultError` → summary `usageLimit.rateLimitType === 'five_hour'`, status `error`, one `notice` with level `warning` starting `Out of usage: 5-hour limit, resets`.
- `sessionsUsageLimit`: two rejected events in one turn → exactly one notice.
- `sessionsUsageLimit`: `rateLimitEvent` with `status: 'allowed_warning'` → `usageLimit` stays undefined/null.
- `sessionsUsageLimit`: rejected event then `resultSuccess` → `usageLimit === null`.
- `sessionsUsageLimit`: rejected, failed result, then `send` → `usageLimit === null` after the send; `markDone` on another limited session → null.
- `tests/overviewNeedsMe.test.ts` (extend): waiting A, limited B (`at` 10:00), limited C (`at` 09:00), unread idle D → order `A, C, B, D`; a limited `done` session is absent; `isUsageLimited` false for `working`.
- `handoverTargets.test.ts`: accounts S (source), T1 logged in, T2 needs_login, T3 deleted; profiles on each plus one deleted on T1 → only T1's live profiles, sorted by account label then name.
- `handoverSource.test.ts`: account source: fixture `<A>/projects/-tmp-p/<id>.jsonl`, `<id>/subagents/agent-1.jsonl`, `<id>/tool-results/t1.txt` → `kind 'account'`, 3 files, relPaths `projects/-tmp-p/<id>.jsonl`, `projects/-tmp-p/<id>/subagents/agent-1.jsonl`, `projects/-tmp-p/<id>/tool-results/t1.txt`, `bytes` = sum.
- `handoverSource`: live file missing, `archiveFiles` returns v1 plain and v2 `.gz` for the main file plus a sub-agent row → `kind 'archive'`, main uses v2 with `gz: true`, relPath from `source_path`.
- `handoverSource`: archive row whose `source_path` lacks the `projects/<slug>/<id>` shape is ignored; no main row → `undefined`.
- `handoverSource`: `archiveFilesForSession` on a temp db with migrations applied returns only rows of the given `session_id` AND `account_id`.
- `handoverCopy.test.ts`: account source into empty target → files byte-identical (sha-256), source files' sha-256 unchanged, result `{ files: 3, reused: 0 }`.
- `handoverCopy`: `.gz` archive file → target holds the gunzipped bytes, mode `0o600`.
- `handoverCopy`: target already holds an identical `<id>.jsonl` → `reused: 1`, mtime of that file unchanged.
- `handoverCopy`: target holds a different `<id>.jsonl` → throws `already exists in the target account with other content`; no other file was created (walk of target is unchanged).
- `handoverCopy`: `targetConfigDir` equal to or inside the passed `sourceDir` → throws; relPath `projects/../x` or `/abs` → throws; nothing written.
- `tests/handoverManager.test.ts`: limited session S on account A (fake run 0), `continueOnAccount(S, profileOnB)` with a fake `handover` dep → new summary `accountId B`, `started false`, `continuedFromId S`, title copied, `model`/`permissionMode` of S; S status `done`, `usageLimit null`, notice `Continued on <B label> as a new session.`; run 0 `close` was called before `copy` (call order recorded in the fake deps).
- `handoverManager`: **first send of a continuation forks**: `send(newId, 'go')` → `runs[1].options` has `resume: S`, `forkSession: true`, `sessionId: newId`; after the stream ends, a second `send` → `runs[2].options.resume === newId` and `forkSession` undefined.
- `handoverManager`: refusals with the exact B8/B9 texts: same account, target `needs_login`, S `working`, S `started: false`, locate returns undefined; in each case `copy` was not called and `list()` length is unchanged.
- `handoverManager`: target account `configDir` = `paths.defaultClaudeDir()` → the decision 65 refusal from `accountFor`; `copy` not called.
- `handoverManager`: pump does not end within the timeout (fake run that never finishes, fake timers) → throws `Claude Code did not stop within 5 seconds. Try again.`, no new record.
- `handoverManager`: rehydrate path: `continueOnAccount`, then a new `SessionManager` on the same SQLite repository, `send(newId)` → still forks (`continuedFromId` and `started` persisted).
- `tests/db.test.ts` or `handoverDb.test.ts`: migration 8 adds both columns, is idempotent; `upsert`/`get` round-trip `continuedFromId` and `usageLimit`; a row with `usage_limit = 'garbage'` reads without `usageLimit`.
- `tests/argvSecrets.test.ts` (extend): `argvExposure({ resume: 'a', forkSession: true, sessionId: 'b' })` contains `--fork-session` and does not throw.
- `tests/overviewDevFakeSdk.test.ts` (extend): prompt `usage limit` → messages include a `rate_limit_event` with `status: 'rejected'` and a `result` with `is_error: true`.

22b, pure modules only:

- `tests/handoverModel.test.ts`: `handoverButtonState` for `working`, `waiting`, `started: false`, `idle`, `done` → enabled/title per B18.
- `handoverModel`: `successorOf` picks the newest of two continuations; none → undefined.
- `handoverModel`: `preselectTarget(targets, pin)` → pin when it is a target, else first, empty list → null.

**Named mutation (22a):** in `launch`, drop `forkSession: true` from the continuation branch → `handoverManager` "first send of a
continuation forks" fails. **Named mutation (22b):** make `handoverButtonState` ignore `started === false` → its `started: false` case fails.

## Smoke

Fake SDK, scratch home, test copy (no login, so no target account is logged in; the copy itself is covered by tests and M2):

```sh
export CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1
scripts/smoke.sh 9341
```

With `scripts/eval-window.mjs 9341 '<expr>'`: create account `Test-A` (`window.claunes.accounts.create({ label: 'Test-A' })`) and
profile `Test-One` on it (`window.claunes.profiles.create({ name: 'Test-One', color: '#d97757', icon: 'T', accountId })`), start
a session in a scratch folder, send `please hit the usage limit`, wait 3 s, then read `document.body.innerText`: it holds
`Out of usage on Test-A: 5-hour limit, resets at` (banner), `out of usage · resets at` (Needs me) and `Continue on another account…`.
Click the banner button (eval `document.querySelector('.ho-banner button').click()`), read again: `No other account is logged in.
Log in to another account first.` and the cost warning sentence. Then `window.claunes.sessions.handoverPreview(<id>)` returns
`targets: []`, `blockedReason: The transcript of this session is gone from its account and the archive has no copy, so it cannot be continued elsewhere.`
(the dev fake writes no transcript). Stop the app by the pid `smoke.sh` printed; never another pid.

### Manual steps for waldo

- **M1 (before 22a codes, blocks it):** run the extended probe on two logged-in `Test-*` accounts in a scratch home
  (commands in the script header); paste the PASS/FAIL lines to the session for `SDK-FACTS.md`.
- **M2 (after 22a+22b):** in a test copy with two logged-in `Test-*` accounts: start a session on Test-A with a tool call, use
  "Continue on another account…" to Test-B, send `What did we do so far?`: the answer knows the earlier turn; Test-A's transcript
  is unchanged; the new session's header says `Continued from “…”`, the old one is Done with `Continued on Test-B →`.
- **M3 (whenever it happens):** on a real rejection, send the `rate limit event` log lines (no secrets in them) so the stream order
  can be recorded in `SDK-FACTS.md`.

## Files

**22a owns:** `src/main/handover/{targets,source,copy}.ts`, `src/shared/usageLimit.ts`,
`src/main/db/migrations/008_session_handover.ts`, `tests/handover{UsageLimit,Targets,Source,Copy,Manager,Db}.test.ts`,
`tests/sessionsUsageLimit.test.ts`, `scripts/probe-account-handover.ts`.
**22a edits:** `src/main/sessions/manager.ts` (B2-B4, B8, B9, B12, `pumpDone`, `usageNoticed`), `src/main/sessions/singleton.ts`
(B15), `src/main/sessions/fakeMessages.ts` (`rateLimitEvent`), `src/main/sessions/devFakeSdk.ts` (B16),
`src/main/overview/needsMe.ts` (B6), `src/main/setups/argv.ts` (`forkSession`), `src/main/db/repositories.ts` (two columns),
`tests/overviewNeedsMe.test.ts`, `tests/argvSecrets.test.ts`, `tests/overviewDevFakeSdk.test.ts`, `docs/SDK-FACTS.md` (append the
probe results; rewrite line 184 only with P-A's result).
**22b owns:** `src/renderer/src/handover/{HandoverDialog.tsx,model.ts,handover.css}`, `tests/handoverModel.test.ts`.
**22b edits:** `src/renderer/src/overview/SessionView.tsx` (B17-B19), `src/renderer/src/overview/NeedsMe.tsx` (B21).
`SessionView.tsx` is also edited by the queued slice 21b (`docs/slices/21-session-tabs.md`, untracked today): 22b never runs in
parallel with 21b, and whichever lands second re-reads `SessionView.tsx` and re-cites its lines. The new header button and links
sit beside the existing Done button, so they inherit its no-drag handling in the `.sv-header` drag region (`overview.css:168-187`).

Shared files, one line each: `src/shared/contracts.ts` add-only (22a, the block above); `src/main/db/migrations/index.ts` one
import and one entry (22a); `src/main/ipc/sessions.ts` two handlers (22a); `docs/slices/STATUS.md` own rows; `README.md` a line
under sessions per slice; `DECISIONS.md` the P-numbers waldo releases, appended.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the mutation is shown to fail its test and reverted; smoke passed as above;
README and the `STATUS.md` row updated; `claunes-reviewer` returns `LAND`; then land on main (decisions 43, 86). 22a additionally
needs M1's results recorded before its code starts.

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
