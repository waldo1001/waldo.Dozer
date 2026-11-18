---
slice: 88
title: Scheduled prompts
parts: 88a, 88b, 88c
depends: 62
owns.88a: src/main/schedules/{cron,validate,format,store,scheduler}.ts, src/main/db/migrations/013_schedules.ts, tests/schedules{Cron,Validate,Format,Store,Scheduler}.test.ts
edits.88a: src/main/db/migrations/index.ts, src/main/db/repositories.ts
owns.88b: src/main/schedules/{tools,runHeader,instance}.ts, src/main/ipc/schedules.ts, tests/schedules{Tools,Manager,Gate,Instance,Exclusion}.test.ts
edits.88b: src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/devFakeSdk.ts, src/main/sessionLinks/server.ts, src/main/sessionLinks/instance.ts, src/main/spaces/buildSpaces.ts, src/main/overview/notifications.ts, src/shared/sessionState.ts, src/renderer/src/workspace/layout.ts, src/main/index.ts, tests/argvSecrets.test.ts
owns.88c: src/renderer/src/schedules/**, tests/schedules{Model,Section,Screen,NeedsMe,Reopen}.test.ts
edits.88c: src/renderer/src/overview/Slots.tsx, src/renderer/src/overview/NeedsMe.tsx, src/renderer/src/shell/sidebarSections.ts, src/renderer/src/App.tsx, src/renderer/src/spaces/HistoryRoute.tsx
---

# Slice 88: Scheduled prompts

`queued`, released by waldo 2026-11-18. Depends on: 62 (nested sessions, done; this slice extends its `claunes-links` server and card pattern). Decisions: 13, 20, 21, 22, 23, 25, 48, 62, 76, 78, 80, 90, 92, 348, 366-389, 581-604; 993-1027 (P1-P35 below; P<n> is decision 992 + n). Owns: see the frontmatter.

## Goal

Tell a Claude session on a project "run this every day at 8": it proposes a schedule, you allow it on a card, and from then on, while Claunes runs, every slot starts a **new** session on that profile and folder with the fixed prompt. Each run can read the previous run, and reports whether it found news. A run with nothing new closes by itself. Runs never show in Spaces or the tab strip. They live in their own sidebar section, "Scheduled", below Spaces, where you open them, chat about them, pause, run now or delete a schedule.

Out of scope: schedules for Codex or Copilot sessions and from plain chats (P9, P18); schedules created from a form without a source session (P1); running while the app is closed or keeping the Mac awake for a slot (P15); a Mute action (P10); cron names (`MON`, `JAN`) and macros (`@daily`) (P20); nested sessions started by a run (P22); changing a schedule's profile or folder (P30).

## Verified against the code (2026-11-18, commit 4bc53f2)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `start(request)` calls private `startSession(request, nested?: NestedStart)`; `NestedStart` is `{ title, parentSessionId, model, from }` and not part of `NewSessionRequest` | `src/main/sessions/manager.ts:264-269`, `:389`, `:394` | A run starts through `startSession` with a second internal option `ScheduledStart` (B5.1) |
| `startSession` refuses the chat folder; picks account (stored, `request.accountId`, `profile.accountId`); mode `request.permissionMode ?? profile.defaultPermissionMode ?? 'default'`; title `nested ? nested.title : ...`; `titleSource` `manual` when nested; `unread:false`, `needsMeSince:null`; model nested or `request.model ?? profile.defaultModel` | `manager.ts:402`, `:407`, `:417`, `:430-437` | The run passes mode and model in the request and its fixed title through `ScheduledStart` with `titleSource: 'manual'` (P16) |
| `assertOffered` throws for `bypassPermissions` | `manager.ts:320-324` | Run modes are `default`, `acceptEdits`, `auto`, `dontAsk` only (P21) |
| `PERMISSION_MODES` is `['default','acceptEdits','plan','auto','dontAsk','bypassPermissions']` | `src/shared/contracts.ts:19` | `ScheduleRunMode` is a subset type |
| `beginTurn` clears unread, appends the user message and calls `recordLinks(live, text)` only without `from` | `manager.ts:2037-2055`, `:2051` | A run's first message carries `claunes://session/<previous>`; `recordLinks` grants the read on its own (P2), no new grant code |
| `recordLinks` grants only targets with `origin === 'claunes'` | `src/main/sessionLinks/instance.ts:49-58` | Runs are `claunes` sessions, so the grant holds |
| `onTurnResult` success sets `unread = true`, `needsMeSince = now` | `manager.ts:1957-1987`, `:1979-1980` | A quiet run skips that and closes (B6.3) |
| `markDone` applies `mark_done` (throws while busy), clears unread and `needsMeSince`, publishes | `manager.ts:691-701` | The quiet close runs after the turn result, when the run is idle |
| `publish` upserts, emits `session:summary` | `manager.ts:2745-2760` | Every change of `runNews`/`runSummary` goes out through it |
| Link server: `linkServer(service, readerId, {nest, chrome?})`, `start_session` added only with `nest`; handlers kept in a WeakMap, `linkHandlersOf` | `src/main/sessionLinks/server.ts:9-14`, `:45-82` | Three new tools join through an optional `schedule` option (B4) |
| Gate: `nest = links !== undefined && !chat && !summary.parentSessionId`; `allowedTools` gets `LINK_TOOLS` plus `NEST_TOOL`; `canUseTool` allows those without a card, else `broker.ask` | `manager.ts:1779`, `:1801-1805` | The schedule tools are allowed the same way; their own handlers raise the card (B4.4) |
| `startNested` raises the card with `broker.ask(parentId, NEST_TOOL, {title, prompt}, {signal, decisionReason})` and refuses with `'The user did not allow this nested session.'` | `manager.ts:1509-1530` | Same pattern and wording style for the schedule cards |
| `SERVER_TIMEOUT_MS = 660_000` is the cap of one tool call | `server.ts:14` | A card not answered in 11 minutes ends as not allowed |
| The permission card shows `decisionReason` as a note and offers Allow once and Deny; no pickers | `src/renderer/src/chat/PermissionCard.tsx:49-80` | Mode and model travel as tool input and show as text (P25) |
| Handover: `copyGrants` then `reparentChildren(source.id, continuation.id)` | `manager.ts:1382`, `:1386`, `:1663` | One added call re-points schedule sources (P35) |
| `SessionSummary` fields; `SESSION_COLUMNS`; upsert | `contracts.ts:196-236`; `src/main/db/repositories.ts:46-47`, `:109-141` | Three add-only fields and columns (B1.3) |
| Migrations end at 012, guarded with `PRAGMA table_info`; registered in `ALL_MIGRATIONS` | `src/main/db/migrations/012_copilot_session.ts`, `migrations/index.ts:25-29`; `grep -rn "013_" docs/slices` finds nothing | This slice adds 013 |
| `buildSpaces` groups all sessions with a `projectPath` (chats skipped) | `src/main/spaces/buildSpaces.ts:73-80` | Runs are skipped there too (B7.1) |
| `isTab` = origin `claunes`, not `done`, `projectPath !== ''`; `routeTarget` opens a non-tab session as `single` | `src/renderer/src/workspace/layout.ts:36-38`, `:256-266`; `WorkspaceRoute.tsx:15-46` | Excluding runs from `isTab` opens them full width (B7.2) |
| `recordStart` (space's last profile) is called only from the `sessions.start` IPC | `src/main/ipc/sessions.ts:32`, `:86` | A run started by the scheduler does not touch the space |
| Notifications: `planNotification` (waiting sound; finished silent with body `'Finished'`; not for the viewed session) | `src/main/overview/notifications.ts:47-67` | A news run's banner body becomes its summary (B6.5) |
| Needs me lists `origin === 'claunes'` sessions waiting or idle+unread; `NeedsMe.tsx` already shows non-session rows (dead logins) | `src/main/overview/needsMe.ts:32-37`; `src/renderer/src/overview/NeedsMe.tsx:27-55` | Runs appear by themselves; schedule failures get their own rows (B9.4) |
| `TreeSlot` renders `ChatsSection` then `SpacesSection` | `src/renderer/src/overview/Slots.tsx:23-30` | `ScheduledSection` goes after `SpacesSection` (P27) |
| Sidebar sections: `SidebarSectionId = 'profiles' \| 'accounts' \| 'chats' \| 'spaces'` | `src/renderer/src/shell/sidebarSections.ts:3-4` | Adds `'scheduled'` |
| Detail routes dispatched in `App.tsx` `Detail()`; open route kind `{kind:string}` allowed | `src/renderer/src/App.tsx:18-35`; `src/renderer/src/shell/store.ts:7-12` | New route `{ kind: 'schedule', scheduleId }` |
| Done sessions open read-only in `HistoryRoute` | `src/renderer/src/spaces/HistoryRoute.tsx:27-30`; `openSessionLink.tsx:35` | The Reopen button goes there (P32) |
| Transition table: `send` allowed from `done`; no `done -> idle` event | `src/shared/sessionState.ts:24-36` | Adds `reopen: { done: 'idle' }` (B6.7) |
| `AuthService.getLastStatus(accountId)` returns `AccountStatus` with `state: AuthState` (`'needs_login'` among them) | `src/main/auth/service.ts:59`; `contracts.ts:22`, `:166-167` | The "Account needs login" check reads it; no CLI call |
| IPC groups in `API_GROUPS`; one `register*` line per group; events via `emitEvent(...)` | `src/shared/ipc.ts:4`; `src/main/ipc/index.ts`; `src/main/updates/instance.ts:70` | New group `schedules`, event `schedules:changed` |
| No cron library in `package.json`; no `powerMonitor` use in `src/main` | `grep -n cron package.json`; `grep -rn powerMonitor src/main` | Own parser (P20); `powerMonitor.on('resume')` is new in `schedules/instance.ts` |
| Fake SDK runs link handlers from prompt regexes (`nest a\|b` calls `handlers.start`) | `src/main/sessions/devFakeSdk.ts:383-439` | Three new triggers drive the tools in tests and the smoke (B10) |
| `FALLBACK_MODELS` values like `claude-sonnet-5-5` | `src/shared/models.ts:6-10` | Model input is a free id checked by shape only (B3.6) |
| Keep-awake holds while any `claunes` session is working | `src/main/keepAwake/hold.ts:33-39` | A working run holds; nothing holds for a coming slot (P15) |

## Behaviour

### B1. Data (88a)

1. Migration `013_schedules.ts` (`migration013`, version 13, name `schedules`) creates, `IF NOT EXISTS`:
   - `schedules(id TEXT PRIMARY KEY, name TEXT NOT NULL, prompt TEXT NOT NULL, cron TEXT NOT NULL, permission_mode TEXT NOT NULL, model TEXT, profile_id TEXT NOT NULL, project_path TEXT NOT NULL, source_session_id TEXT, paused INTEGER NOT NULL DEFAULT 0, deleted_at TEXT, last_slot_at TEXT, attention TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`
   - `schedule_runs(id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL, slot_at TEXT NOT NULL, kind TEXT NOT NULL, outcome TEXT NOT NULL, reason TEXT, session_id TEXT, created_at TEXT NOT NULL)` plus `CREATE INDEX IF NOT EXISTS schedule_runs_by_schedule ON schedule_runs(schedule_id, created_at)`.
   - On `sessions`, guarded by `PRAGMA table_info` as 012 does: `schedule_id TEXT`, `run_news INTEGER`, `run_summary TEXT`. Nothing is backfilled.
2. `repositories.ts`: the three columns join `SESSION_COLUMNS` and the upsert; `scheduleId` maps to `schedule_id` (null/undefined both store NULL), `runNews` to `run_news` (1, 0, NULL), `runSummary` to `run_summary`.
3. `SessionSummary` gains `scheduleId?: string | null`, `runNews?: boolean | null`, `runSummary?: string | null` (add-only).
4. No hard deletes: a deleted schedule gets `deleted_at`; its rows and runs stay.

### B2. Cron (`src/main/schedules/cron.ts`, 88a)

1. `parseCron(expr)`: exactly 5 whitespace-separated fields, minute 0-59, hour 0-23, day of month 1-31, month 1-12, day of week 0-7 (7 is Sunday, folded to 0). Each field is a comma list of `*`, `n`, `a-b`, `*/s`, `a-b/s` (s 1..field max). Error texts (returned, never thrown):
   - `expected 5 fields, got <n>`
   - `<field> <value> is out of range <min>-<max>` (field names `minute`, `hour`, `day of month`, `month`, `day of week`)
   - `names like <TOKEN> are not supported` for any token with a letter (also `@daily`: `names like @daily are not supported`)
   - `<field> has an invalid part "<part>"` for anything else (empty part, `a-b` with a > b, step 0).
2. Day rule (Vixie cron): when both day of month and day of week are restricted (not `*`), a day matches when either matches; otherwise the restricted one decides.
3. `nextAfter(spec, after: Date): Date | null`: the first local wall-clock minute strictly after `after` that matches. It walks days (at most 8 years = 2922 days, then `null`), then hours, then minutes. A local time that does not exist (spring forward) is skipped: `new Date(y, m, d, h, min)` whose `getHours() !== h` does not match. A repeated hour (fall back) fires once: the constructor gives the earlier instant, and the later one is never strictly after it.
4. `minGapMinutes(spec): number`: the day grid G = sorted `hour * 60 + minute` for every allowed hour and minute; result = min of consecutive differences in G and of `1440 - G.last + G.first`; a G of one element gives `1440`. DST is ignored.
5. `describeCron(expr): string`, exact texts (minute and hour zero-padded to 2):
   - `M * * * *` -> `Every hour at :MM`
   - `M */N * * *` -> `Every N hours at :MM`
   - `M H * * *` -> `Daily at HH:MM`
   - `M H * * 1-5` -> `Weekdays at HH:MM`
   - `M H * * D` (single day) -> `Every <Sunday|Monday|...> at HH:MM`
   - `*/N * * * *` -> `Every N minutes`
   - anything else -> `Cron <expr>` (the expression as given, trimmed, single spaces).

### B3. Validation (`src/main/schedules/validate.ts`, 88a), shared by the tools and the screen

`validateSchedule(input, { activeCount, isUpdate })` returns `{ ok: true, value }` or `{ ok: false, error }`; the first failing rule wins, in this order:

1. Name trimmed, 1 to 60 characters: else `The name must be 1 to 60 characters.`
2. Prompt trimmed, 1 to 20,000 characters: else `The prompt must be 1 to 20,000 characters.`
3. Cron parses: else `The timing is not a valid cron expression: <parser error>.`
4. `nextAfter(spec, now)` is not null: else `This timing never runs.`
5. `minGapMinutes(spec) >= 30`: else `Schedules run at most every 30 minutes; this timing runs every <n> minutes.`
6. Mode in `default`, `acceptEdits`, `auto`, `dontAsk`: else `The mode must be one of default, acceptEdits, auto, dontAsk.`
7. Model `null` or matching `/^[A-Za-z0-9._\-\[\]]{1,100}$/`: else `The model is not valid.`
8. Create only: `activeCount < 20` (schedules not deleted, paused ones count): else `There are already 20 schedules. Delete one first.`

An update validates the merged record (stored values plus the patch).

### B4. Tools on the `claunes-links` server (88b)

1. Names: `mcp__claunes-links__schedule_prompt` (`SCHEDULE_TOOL`), `mcp__claunes-links__update_schedule` (`UPDATE_SCHEDULE_TOOL`), `mcp__claunes-links__report_run` (`REPORT_RUN_TOOL`), exported from `src/main/schedules/tools.ts`.
2. Who gets which (in `manager.ts` next to the `nest` gate, Claude launches only; Codex and Copilot sessions never reach this path):
   - `run = Boolean(summary.scheduleId)`
   - `create = links !== undefined && !chat && !run` (project sessions, nested children included; P18)
   - `update = links !== undefined && !chat`
   - `report = links !== undefined && run`
   - `nest` additionally requires `!run` (P22).
3. `linkServer(service, readerId, opts)` takes `opts.schedule?: { create: boolean; update: boolean; report: boolean }` and appends the matching tools from `scheduleTools(readerId, flags, handlers)` in `tools.ts`; `serverFor` in `sessionLinks/instance.ts` passes `deps.scheduleHandlers`. `LinkHandlers` gains optional `schedule`, `update`, `report` so `linkHandlersOf` returns them to the fake SDK.
4. `allowedTools` gets the names of the offered tools; `canUseTool` allows them without a card, as for `NEST_TOOL`. The create and update handlers raise their own card through `manager.askCard(sessionId, toolName, input, { signal, decisionReason })` (a thin public wrapper of `this.broker.ask`).
5. The server's instructions append, when `create` is on: ` Use schedule_prompt when the user asks to run a prompt on a schedule; each run is a new session.`; when `report` is on: ` This is a scheduled run: call report_run before you finish.`
6. Tool descriptions:
   - schedule_prompt: `Create a schedule: while Claunes runs, each slot of the cron timing (5 fields, local time, at most every 30 minutes) starts a new session on this profile, in this folder, with the prompt. Mode (default, acceptEdits, auto, dontAsk) and model default to this session's. The user approves it first.`
   - update_schedule: `Change a schedule this session created, or the schedule of this run: name, prompt, cron or paused. id is optional in a run. The user approves it first.`
   - report_run: `Report the outcome of this scheduled run: news false when nothing changed since the previous run (the run then closes by itself), otherwise news true with a one-line summary.`

### B5. schedule_prompt (88b)

1. Input `{ name: string, prompt: string, cron: string, mode?: string, model?: string }`. Missing mode: the source session's current `permissionMode`, `default` when that is `plan` or `bypassPermissions`. Missing model: the source session's current `model` (null = Default).
2. Validation B3; a failure returns `isError` with the error text, no card.
3. Card: tool name `SCHEDULE_TOOL`, input `{ name, cron, prompt, mode, model }`, `decisionReason`:
   `Creates the schedule "<name>": <describeCron> (next run <formatSlot(next)>), in <mode> mode on <model or "the default model">. Each run is a new session on this profile, in this folder, while Claunes is running.`
4. Not allowed: `isError`, `The user did not allow this schedule.`; with a deny message: that sentence plus ` Note: <message>`.
5. Allowed: re-validate (count may have changed), insert with a new UUID, `profile_id` and `project_path` of the source session, `source_session_id` = the reader id, `last_slot_at` null; emit `schedules:changed`; return `Scheduled "<name>" (id <id>): <describeCron>. Next run <formatSlot(next)>. Each run starts a new session in the Scheduled section.`

### B5b. update_schedule (88b)

1. Input `{ id?: string, name?: string, prompt?: string, cron?: string, paused?: boolean }`. In a run, missing id = the run's own schedule. Outside a run, missing id: `Give the id of the schedule to change.`
2. Allowed only when the schedule is not deleted and (its `source_session_id` is the reader, or the reader's `scheduleId` is that schedule): else `You can only change a schedule this session created, or the schedule of this run.`
3. No field given: `Nothing to change.` Mode and model are never changed here (P14).
4. Card: tool `UPDATE_SCHEDULE_TOOL`, `decisionReason` `Changes the schedule "<name>": ` + the changed fields joined by `; `: `name "<old>" to "<new>"`, `timing <old describe> to <new describe>`, `prompt changed (see Details)`, `paused` / `resumed`.
5. Not allowed: `The user did not allow this change.` (plus ` Note: <message>`).
6. Applied: a changed cron or a resume sets `last_slot_at` to now (no catch-up for past slots); pause sets `paused = 1`. Return `Updated "<name>". Next run <formatSlot(next)>.` or `Paused "<name>".`

### B5c. report_run (88b)

1. Input `{ news: boolean, summary?: string }`; summary trimmed, at most 200 characters (longer is cut at 200), required when `news` is true: else `Give a one-line summary when there is news.`
2. Counts only during the run's first turn (P34): `LiveSession.reportOpen` is true from the scheduled first message until that turn's result. Otherwise: `report_run only counts in the scheduled turn of a run.`
3. Sets `summary.runNews` and `summary.runSummary` (null when not given), publishes, returns `Reported.` The last call in the turn wins.

### B6. Runs in the session manager (88b)

1. `startScheduledRun(schedule: ScheduleRecord, previousRunId: SessionId | null, slotAt: Date): Promise<SessionSummary>` calls `startSession({ profileId, projectPath, permissionMode, model, firstMessage }, undefined, { scheduleId, title })`; the summary gets `scheduleId`, `title` `<name> · <formatSlot(slotAt)>` and `titleSource: 'manual'` (no title generation, P16), `runNews: null`, `runSummary: null`; `reportOpen = true`.
2. First message = `runHeader(...)` (`src/main/schedules/runHeader.ts`) + `\n\n` + prompt, header exactly three lines:
   - `[Claunes] Scheduled run of "<name>" (<describeCron>), <formatSlot(slotAt)>`
   - `Previous run: claunes://session/<id>` or `This is the first run.`
   - `When you are done, call report_run: news false when nothing changed since the previous run, otherwise news true with a one-line summary.`
3. `onTurnResult` of the first turn: `reportOpen = false`. When the turn succeeded and `runNews === false`: no `unread`, no `needsMeSince`, then the status goes `idle` and `mark_done` (endedAt now) in the same publish. Otherwise as today (unread, Needs me).
4. A run that waits for a permission behaves like any session (banner with sound, Needs me).
5. `formatSlot(date)` (`src/main/schedules/format.ts`, 88a): local time, `D Mon YYYY HH:MM` with English month abbreviations, no leading zero on the day, 24-hour clock: `18 Nov 2026 10:07`.
6. Handover (P35): after `reparentChildren`, `this.deps.schedules?.repointSource(source.id, continuation.summary.id)` sets `source_session_id` of every schedule that pointed at the source.
7. `reopenRun(id)`: only for a session with `scheduleId` and status `done` (else throws `Only a closed scheduled run can be reopened.`); applies new event `reopen` (`sessionState.ts`: `reopen: { done: 'idle' }`), `endedAt = null`, `unread = false`, publishes. The session id stays, so the next run's link stays valid.

### B7. Runs never mingle (88b)

1. `buildSpaces`: a session with `scheduleId` is skipped like a chat (not in active, not in Done history, does not create or sort a space).
2. `isTab` in `workspace/layout.ts` also requires `!summary.scheduleId`; a run therefore opens full width through `routeTarget`'s `single`.
3. Runs stay in Needs me, notifications, Cmd+K, the quit guard, keep-awake and the archive as any Claunes session.

### B8. Scheduler (`src/main/schedules/scheduler.ts` 88a; wiring `instance.ts` 88b)

1. `createScheduler(deps)`; `start()` sets `holdUntil = now + 120_000` and a 60,000 ms interval calling `evaluate()`. `onWake()` (from `powerMonitor` `resume`, wired in `instance.ts`) sets `holdUntil = now + 120_000`. `stop()` clears timers (on `will-quit`).
2. `evaluate()`: nothing while `now < holdUntil`. For each schedule not paused, not deleted and not already queued: `first = nextAfter(spec, last_slot_at ?? created_at)`; skip when `first > now`. Else the latest slot `<= now` is found by repeating `nextAfter` (at most 10,000 steps). Kind is `catch_up` when more than one slot was passed or the latest is more than 120,000 ms old, else `scheduled`. One entry per schedule, however many slots were missed (P4).
3. Queued entries start oldest `first` first; the first at once, each next one 30,000 ms after the previous (P31).
4. Starting an entry: set `last_slot_at` to the latest slot, then in order:
   - the newest run session of the schedule (`schedule_runs` with `outcome = 'started'`, newest `created_at`) is `working` or `waiting`: row `skipped_busy`, reason `Previous run still busy`; attention unchanged.
   - `deps.check(schedule)` returns a reason: row `failed` with it; `attention` = reason. Reasons, in order: `Profile deleted` (profile missing or `deletedAt` set), `Account needs login` (`auth.getLastStatus(accountId)?.state === 'needs_login'`), `Folder not found` (not a directory).
   - `deps.startRun(...)` throws: row `failed`, reason `Could not start: <message, first 200 characters>`; attention set.
   - success: row `started` with the session id; `attention = null`.
   Every row change emits `schedules:changed`.
5. `runNow(id)` (P10): refused while the newest run is busy with `{ ok: false, reason: 'The previous run is still busy.' }` and no row; otherwise the same checks and start, kind `manual`, `slot_at` now, `last_slot_at` untouched. Works on a paused schedule too.
6. Pause sets `paused = 1`; Resume sets `paused = 0` and `last_slot_at = now`. Delete sets `deleted_at`; open runs keep running and stay (P23).

### B9. The window (88c)

1. **Scheduled section** (`ScheduledSection.tsx`), after `SpacesSection` in `TreeSlot`, foldable with id `scheduled`, label `Scheduled`. Hidden when no schedule is visible. A schedule is visible when not deleted, or deleted with an open run. The sidebar filter applies (P33): a profile filter keeps schedules of that profile, an account filter keeps schedules whose profile is on that account.
2. Schedule row: name, then ` (deleted)` for a deleted one; a muted `Paused` pill when paused; a `!` pill with the attention reason as tooltip when `attention` is set. Click opens `{ kind: 'schedule', scheduleId }`. Under it: its open runs (`status !== 'done'`), newest `startedAt` first, as session rows (status badge, bold when unread, title `<name> · <date>`); a click selects the session. Closed runs are not listed (P11).
3. **Schedule screen** (`ScheduleScreen.tsx`), route `schedule`; opening it calls `schedules.markSeen(id)` (clears attention). Fields: Name, Prompt (textarea), Timing (cron input, its `describeCron` text below it, then `Next run <date>` or `Paused`), Mode (select: default, acceptEdits, auto, dontAsk), Model (select: `Default` plus the profile's model list from `api.sessions.models(profileId)`). Read-only: `<profile name> · <folder>` and `Created from` with the source session's link when there is one. Buttons: `Save` (enabled when a field changed; errors of B3 shown under the form), `Pause` or `Resume`, `Run now` (a refusal shows its reason under the buttons), `Delete`.
4. Delete asks: `Delete the schedule "<name>"? Its runs stay in the Archive.` with `Delete` and `Cancel`. A deleted schedule's screen shows `This schedule was deleted.`, fields read-only, no buttons, the runs list stays.
5. **Last runs** list on the screen (P13): the newest 20 `schedule_runs`, each `<formatSlot(slot_at)>`, a label and the summary. Labels: started and `runNews === true` -> `News`; `runNews === false` -> `No change`; no report and the session open -> `Open`; no report and closed -> `Closed`; `skipped_busy` -> `Skipped: previous run still busy`; `failed` -> `Failed: <reason>`. Kind `catch_up` adds ` (catch-up)`, `manual` adds ` (run now)`. A row with a session opens it (history route when done). Empty: `No runs yet.`
6. **Needs me** (`NeedsMe.tsx`): a run's sub line is `Scheduled · <runSummary>` when it has a summary, else `Scheduled · <reason>`. One row per schedule with `attention`, above the sessions and below the login rows: badge `⏰`, title `<name> could not run`, sub `<attention>`; a click opens the schedule screen.
7. **Reopen** (P32): `HistoryRoute` shows a `Reopen` button for a session with `scheduleId`; it calls `schedules.reopenRun(id)` and then selects `{ kind: 'session', sessionId: id }`.
8. Notifications (88b, `planNotification`): the finished banner of a session with `runSummary` has that summary as its body instead of `Finished`. A quiet run gives no banner (it goes `working` to `done`).

### B10. Fake SDK triggers (88b, `devFakeSdk.ts`)

- `/\bschedule ([^|\n]{1,60})\|([^|\n]+)\|([^\n]+)/i` -> `schedule_prompt { name: $1, cron: $2, prompt: $3 }`
- `/\breschedule ([^\n]+)/i` -> `update_schedule { cron: $1 }`
- `/\breport (news|quiet)(?:\|([^\n]+))?/i` -> `report_run { news: $1 === 'news', summary: $2 }`

Each yields the tool use, awaits the handler from `linkHandlersOf`, yields the tool result, as `nest` does. They are checked in the order `reschedule`, `schedule`, `report`, and a turn runs only the first that matches, so a `schedule` message whose prompt holds `report ...` creates the schedule and reports nothing. A trigger whose handler is absent (not offered to that session) yields the text `No such tool here.`.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export type ScheduleId = string
export type ScheduleRunMode = 'default' | 'acceptEdits' | 'auto' | 'dontAsk'
export type ScheduleRunKind = 'scheduled' | 'catch_up' | 'manual'
export type ScheduleRunOutcome = 'started' | 'skipped_busy' | 'failed'
export interface ScheduleView {
  id: ScheduleId; name: string; prompt: string; cron: string; timing: string
  permissionMode: ScheduleRunMode; model: string | null
  profileId: ProfileId; projectPath: string; sourceSessionId: SessionId | null
  paused: boolean; deleted: boolean; nextRunAt: IsoDate | null; attention: string | null
  createdAt: IsoDate; updatedAt: IsoDate
}
export interface ScheduleRunRow {
  id: string; slotAt: IsoDate; kind: ScheduleRunKind; outcome: ScheduleRunOutcome; reason: string | null
  sessionId: SessionId | null; news: boolean | null; summary: string | null; sessionDone: boolean
}
export interface ScheduleDetail { schedule: ScheduleView; runs: ScheduleRunRow[] }
export interface SchedulePatch { name?: string; prompt?: string; cron?: string; permissionMode?: ScheduleRunMode; model?: string | null }
// SessionSummary: scheduleId?: string | null; runNews?: boolean | null; runSummary?: string | null
// ClaunesApi:
schedules: {
  list(): Promise<ScheduleView[]>
  get(id: ScheduleId): Promise<ScheduleDetail>
  update(id: ScheduleId, patch: SchedulePatch): Promise<{ ok: true; schedule: ScheduleView } | { ok: false; error: string }>
  setPaused(id: ScheduleId, paused: boolean): Promise<ScheduleView>
  runNow(id: ScheduleId): Promise<{ ok: true; sessionId: SessionId } | { ok: false; reason: string }>
  remove(id: ScheduleId): Promise<void>
  markSeen(id: ScheduleId): Promise<void>
  reopenRun(sessionId: SessionId): Promise<void>
}
// ClaunesEvents: 'schedules:changed': ScheduleView[]
// src/shared/ipc.ts: 'schedules' appended to API_GROUPS; src/main/ipc/index.ts: registerSchedules() last.
```

```ts
// src/main/schedules/cron.ts (88a)
export interface CronSpec { minutes: number[]; hours: number[]; days: number[]; months: number[]; weekdays: number[]; dayRestricted: boolean; weekdayRestricted: boolean }
export function parseCron(expr: string): { ok: true; spec: CronSpec } | { ok: false; error: string }
export function nextAfter(spec: CronSpec, after: Date): Date | null
export function minGapMinutes(spec: CronSpec): number
export function describeCron(expr: string): string
// src/main/schedules/format.ts
export function formatSlot(date: Date): string
// src/main/schedules/validate.ts
export interface ScheduleInput { name: string; prompt: string; cron: string; permissionMode: string; model: string | null }
export function validateSchedule(input: ScheduleInput, ctx: { activeCount: number; isUpdate: boolean; now: Date }): { ok: true; value: ScheduleInput } | { ok: false; error: string }
// src/main/schedules/store.ts
export interface ScheduleRecord { id: string; name: string; prompt: string; cron: string; permissionMode: ScheduleRunMode; model: string | null; profileId: string; projectPath: string; sourceSessionId: string | null; paused: boolean; deletedAt: string | null; lastSlotAt: string | null; attention: string | null; createdAt: string; updatedAt: string }
export interface ScheduleStore {
  list(): ScheduleRecord[]; get(id: string): ScheduleRecord | null; insert(r: ScheduleRecord): void
  patch(id: string, p: Partial<Omit<ScheduleRecord, 'id' | 'createdAt'>>): ScheduleRecord
  activeCount(): number; addRun(row: { id: string; scheduleId: string; slotAt: string; kind: ScheduleRunKind; outcome: ScheduleRunOutcome; reason: string | null; sessionId: string | null; createdAt: string }): void
  runs(scheduleId: string, limit: number): Array<{ id: string; slotAt: string; kind: ScheduleRunKind; outcome: ScheduleRunOutcome; reason: string | null; sessionId: string | null }>
  latestStartedRun(scheduleId: string): string | null
  repointSource(fromId: string, toId: string): void
}
export function createScheduleStore(db: Database): ScheduleStore
// src/main/schedules/scheduler.ts
export interface SchedulerDeps {
  store: ScheduleStore; now(): Date
  setInterval(fn: () => void, ms: number): unknown; clearInterval(h: unknown): void
  setTimeout(fn: () => void, ms: number): unknown; clearTimeout(h: unknown): void
  isBusy(sessionId: string): boolean
  check(s: ScheduleRecord): string | null
  startRun(s: ScheduleRecord, previousRunId: string | null, slotAt: Date): Promise<string>
  onChanged(): void
}
export interface Scheduler { start(): void; stop(): void; onWake(): void; evaluate(): void; runNow(id: string): Promise<{ ok: true; sessionId: string } | { ok: false; reason: string }> }
export function createScheduler(deps: SchedulerDeps): Scheduler
```

```ts
// src/main/schedules/tools.ts (88b)
export const SCHEDULE_TOOL = 'mcp__claunes-links__schedule_prompt'
export const UPDATE_SCHEDULE_TOOL = 'mcp__claunes-links__update_schedule'
export const REPORT_RUN_TOOL = 'mcp__claunes-links__report_run'
export interface ScheduleHandlers {
  schedule(readerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  update(readerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  report(readerId: string, input: unknown): Promise<LinkResult>
}
export function scheduleTools(readerId: string, flags: { create: boolean; update: boolean; report: boolean }, handlers: ScheduleHandlers): SdkMcpToolDefinition[]
export function scheduleToolNames(flags: { create: boolean; update: boolean; report: boolean }): string[]
// src/main/schedules/runHeader.ts
export function runHeader(a: { name: string; cron: string; slotAt: Date; previousRunId: string | null }): string
// SessionManager (88b): startScheduledRun(...), reopenRun(id), askCard(sessionId, toolName, input, opts), setRunReport(id, news, summary)
```

## Decisions

Follows 13 (per-profile defaults as fallback), 20 and 23 (Needs me, banners), 21 (permissions per session), 22 (quit), 25 (titles; P16 narrows it for runs), 62 (profiles on accounts), 78 (Done opens read-only; P32 adds Reopen for runs), 80 (in-process `sdk` server, nothing on argv), 90 (handover), 92 (sidebar filter), 348 (keep-awake), 366-389 (links and grants), 581-604 (nested sessions and their card).

Choices waldo made in the spec session (2026-11-18); P<n> is decision 992 + n:

- **P1** Creation: a `schedule_prompt` tool in a session, approved on a card; managed in a schedule screen. No create form.
- **P2** Context: the prompt plus a link to the previous run of the same schedule, readable.
- **P3** Placement: an own sidebar section; runs never in Spaces, tabs or a space's Done history.
- **P4** Missed slots (app closed, Mac asleep): one catch-up run, not one per slot.
- **P5** Timing: 5-field cron in local time, at most every 30 minutes.
- **P6** Mode: chosen per schedule (see P25 for how), changeable in the screen; bypass never (assertOffered).
- **P7** Quiet runs: `report_run(news, summary)`; news false closes the run, not unread, no banner.
- **P8** Overlap: a slot while the previous run is working or waiting is skipped and recorded.
- **P9** Providers: Claude sessions only.
- **P10** Row actions: Pause/Resume, Run now, Delete. No Mute.
- **P11** Sidebar runs: open runs only; closed runs via the screen and the Archive.
- **P12** News reaches you like a finished turn: silent banner (body = summary) and Needs me.
- **P13** Screen: settings plus the newest 20 runs.
- **P14** Editing: `update_schedule` (name, prompt, cron, pause) from the source session and its runs, with a card; mode and model only in the screen.
- **P15** "Open" = the app runs, window closed or not; the scheduler never keeps the Mac awake.
- **P16** Run title fixed: `<name> · <18 Nov 2026 10:07>`, no generated title.
- **P17** Model: chosen per schedule like the mode.
- **P18** Creators: Claude project sessions, nested children included; not plain chats, not runs.
- **P19** Cannot start: record `Failed: <reason>`, warning on the row, one Needs me row per schedule until a run starts or the screen is opened; next slot tries again.
- **P20** Own cron parser, no dependency.
- **P21** Run modes: default, acceptEdits, auto, dontAsk (no plan).
- **P22** Runs get no `start_session`.
- **P23** Delete: open runs stay under `<name> (deleted)` until closed.
- **P24** Three parts: 88a data, cron and scheduler; 88b tools and manager; 88c the window.
- **P25** Mode and model are tool input (default: the source session's), shown as text on the card; no pickers on the card.
- **P26** The run header has three lines, including the report rule.
- **P27** Section name `Scheduled`, below Spaces.
- **P28** Limits: 20 schedules (paused count), name 60, prompt 20,000 characters.
- **P29** The section is hidden when no schedule is visible.
- **P30** The screen edits name, prompt, cron, mode and model; not profile or folder.
- **P31** Catch-up: the first 2 minutes after launch or wake nothing starts; then due runs start 30 seconds apart, oldest first.
- **P32** A closed run gets a `Reopen` button that sets it back to idle.
- **P33** The sidebar's profile/account filter narrows Scheduled like Spaces.
- **P34** `report_run` counts only in the run's first turn.
- **P35** A handover re-points the schedule's source to the continuation.

## Tests (Red first)

88a:
- `tests/schedulesCron.test.ts`: `parseCron('7 */2 * * *')` -> minutes [7], hours [0,2,...,22].
- `tests/schedulesCron.test.ts`: `parseCron('* * *')` -> error `expected 5 fields, got 3`.
- `tests/schedulesCron.test.ts`: `parseCron('75 * * * *')` -> `minute 75 is out of range 0-59`.
- `tests/schedulesCron.test.ts`: `parseCron('0 8 * * MON')` -> `names like MON are not supported`; `@daily` -> `names like @daily are not supported`.
- `tests/schedulesCron.test.ts`: `parseCron('0 8 * * 7')` weekdays = [0].
- `tests/schedulesCron.test.ts`: `nextAfter('0 8 * * *', 2026-11-18T08:00 local)` -> 2026-11-19T08:00 (strictly after).
- `tests/schedulesCron.test.ts`: `nextAfter('0 8 13 * 5', ...)` matches the 13th or a Friday (Vixie rule).
- `tests/schedulesCron.test.ts`: with `TZ=Europe/Brussels`, `30 2 * * *` after 2027-03-27T03:00 skips 2027-03-28 (no 02:30) and returns 2027-03-29T02:30.
- `tests/schedulesCron.test.ts`: with `TZ=Europe/Brussels`, `30 2 * * *` fires once on 2026-10-25.
- `tests/schedulesCron.test.ts`: `nextAfter('0 0 31 2 *', now)` -> null.
- `tests/schedulesCron.test.ts`: `minGapMinutes` of `0,10 * * * *` = 10, of `7 */2 * * *` = 120, of `0 23 * * *` = 1440, of `0 0,23 * * *` = 60.
- `tests/schedulesCron.test.ts`: `describeCron` gives each of the seven texts of B2.5.
- `tests/schedulesFormat.test.ts`: `formatSlot(new Date(2026, 10, 8, 9, 5))` -> `8 Nov 2026 09:05`.
- `tests/schedulesValidate.test.ts`: one test per rule of B3 with its exact text, and the order (an empty name and a bad cron give the name error).
- `tests/schedulesValidate.test.ts`: `*/15 * * * *` -> `Schedules run at most every 30 minutes; this timing runs every 15 minutes.`
- `tests/schedulesValidate.test.ts`: update with `activeCount` 20 passes rule 8.
- `tests/schedulesStore.test.ts`: temp DB with all migrations: tables and the three `sessions` columns exist; running 013 twice is harmless.
- `tests/schedulesStore.test.ts`: insert, `patch`, `activeCount` counts paused and not deleted; `runs(id, 20)` newest first and capped; `latestStartedRun` ignores skipped and failed; `repointSource` moves only matching rows.
- `tests/schedulesStore.test.ts`: a session upserted with `scheduleId`, `runNews: false`, `runSummary` reads back equal.
- `tests/schedulesScheduler.test.ts`: fake clock; `start()` then a due slot at +60 s: nothing starts before +120 s; at the first tick after it, one `startRun`.
- `tests/schedulesScheduler.test.ts`: `last_slot_at` 3 slots in the past -> exactly one `startRun`, row kind `catch_up`, `last_slot_at` = latest slot.
- `tests/schedulesScheduler.test.ts`: a slot due 30 s ago -> kind `scheduled`.
- `tests/schedulesScheduler.test.ts`: three due schedules -> starts at +0, +30 s, +60 s, oldest first.
- `tests/schedulesScheduler.test.ts`: newest run busy -> row `skipped_busy`, reason `Previous run still busy`, no `startRun`.
- `tests/schedulesScheduler.test.ts`: `check` returns `Account needs login` -> row `failed`, `attention` set; next successful start clears it.
- `tests/schedulesScheduler.test.ts`: `startRun` throws `boom` -> `Could not start: boom`.
- `tests/schedulesScheduler.test.ts`: paused and deleted schedules never start; `onWake()` holds 120 s again.
- `tests/schedulesScheduler.test.ts`: `runNow` on a busy schedule -> `{ ok: false, reason: 'The previous run is still busy.' }`, no row; on an idle paused one -> kind `manual`, `last_slot_at` unchanged.

88b:
- `tests/schedulesGate.test.ts`: fake SDK launch options: a project session's `allowedTools` holds `SCHEDULE_TOOL` and `UPDATE_SCHEDULE_TOOL`, not `REPORT_RUN_TOOL`; a run holds `UPDATE_SCHEDULE_TOOL` and `REPORT_RUN_TOOL`, not `SCHEDULE_TOOL` or `NEST_TOOL`; a chat holds none; a nested child holds `SCHEDULE_TOOL`.
- `tests/schedulesGate.test.ts`: `canUseTool('mcp__claunes-links__schedule_prompt', ...)` resolves allow without a broker card.
- `tests/schedulesTools.test.ts`: `schedule` with an invalid cron returns `isError` with the B3 text and raises no card.
- `tests/schedulesTools.test.ts`: `schedule` without mode from a source in `plan` uses `default`; the card's `decisionReason` equals the B5.3 text for a fixed clock.
- `tests/schedulesTools.test.ts`: denied card -> `The user did not allow this schedule.`, no row; with message `later` -> `... Note: later`.
- `tests/schedulesTools.test.ts`: allowed -> row with the source's profile, folder and `source_session_id`; result text of B5.5; `schedules:changed` emitted.
- `tests/schedulesTools.test.ts`: `update` from an unrelated session -> the B5b.2 text; from a run without id -> its own schedule; cron change sets `last_slot_at` to now.
- `tests/schedulesTools.test.ts`: `report` with `news: true` and no summary -> the B5c.1 text; a summary of 250 characters is stored as 200.
- `tests/schedulesManager.test.ts`: `startScheduledRun` -> summary with `scheduleId`, title `Watch · 18 Nov 2026 10:07`, `titleSource` `manual`, first user message starting with the three header lines and the previous link; the previous run becomes readable (grant row exists).
- `tests/schedulesManager.test.ts`: first turn with `report quiet` -> status `done`, `unread` false, `needsMeSince` null, no `finished` notification planned.
- `tests/schedulesManager.test.ts`: first turn with `report news|Edge build moved` -> idle, unread, `runSummary` `Edge build moved`; `planNotification` body `Edge build moved`.
- `tests/schedulesManager.test.ts`: `report_run` in the second turn -> `report_run only counts in the scheduled turn of a run.` and the run stays open.
- `tests/schedulesManager.test.ts`: `reopenRun` on a done run -> idle, `endedAt` null; on a normal session -> throws `Only a closed scheduled run can be reopened.`
- `tests/schedulesManager.test.ts`: handover of a source session re-points `source_session_id` to the continuation.
- `tests/schedulesExclusion.test.ts`: `buildSpaces` with a run session in `/p` -> the run is in no space's active or done list; `isTab(run)` is false; `routeTarget` for it is `single`.
- `tests/schedulesInstance.test.ts`: `check()` returns `Profile deleted`, `Account needs login` (stub `getLastStatus` with `needs_login`) and `Folder not found` for a missing temp path, in that order.
- `tests/argvSecrets.test.ts` (edit): a run's launch with the schedule tools still puts no `mcp-config` or `settings` JSON on argv.

88c:
- `tests/schedulesModel.test.ts`: `scheduledOf` hides deleted schedules without open runs, keeps a deleted one with an open run and marks it deleted; lists open runs newest first; a profile filter and an account filter narrow as B9.1.
- `tests/schedulesModel.test.ts`: `runLabel` gives each label of B9.5, with ` (catch-up)` and ` (run now)`.
- `tests/schedulesSection.test.ts`: no visible schedule renders nothing; one schedule renders the `Scheduled` head, the `Paused` pill and the `!` pill with the reason as title.
- `tests/schedulesScreen.test.ts`: opening calls `markSeen`; `Save` disabled until a change; a B3 error from `update` shows under the form; `Run now` refusal shows `The previous run is still busy.`; Delete shows the B9.4 confirm text; a deleted schedule shows `This schedule was deleted.` and no buttons; empty runs show `No runs yet.`
- `tests/schedulesNeedsMe.test.ts`: a run with `runSummary` shows `Scheduled · <summary>`; a schedule with attention shows `<name> could not run` and opens its screen on click.
- `tests/schedulesReopen.test.ts`: `HistoryRoute` of a done run shows `Reopen`; a click calls `reopenRun` and selects the session; a done normal session shows no `Reopen`.

**Mutation (88a):** in `scheduler.ts` `evaluate()`, start one run per passed slot instead of one per schedule; `schedulesScheduler.test.ts` "3 slots in the past -> exactly one startRun" must fail.
**Mutation (88b):** in `onTurnResult`, ignore `runNews === false`; `schedulesManager.test.ts` "first turn with report quiet -> status done" must fail.
**Mutation (88c):** drop the `!summary.scheduleId` filter from `scheduledOf`'s open-runs list so closed runs show; `schedulesModel.test.ts` "lists open runs" must fail.

## Smoke

After 88c (88a and 88b have no window change beyond the gate; their smoke is the plain `scripts/smoke.sh` launch and the test suite):

```
S=$(mktemp -d)
CLAUNES_HOME=$S/home CLAUNES_FAKE_SDK=1 CLAUNES_TEST_COPY=1 scripts/smoke.sh   # --user-data-dir in $S, TEST COPY banner
```

1. Create profile `Test-Sched` (fake SDK account), start a session in `$S/proj` (a scratch folder), send `schedule Test watch|*/30 * * * *|say hi report quiet`. A card shows `Creates the schedule "Test watch": Every 30 minutes (next run ...)`. Allow. The chat shows `Scheduled "Test watch" (id ...)`. A `Scheduled` section appears below Spaces with `Test watch`.
2. Open the row: the screen shows the fields, `Next run ...` and `No runs yet.`. Click `Run now`: a run `Test watch · <date>` appears under the schedule, not as a tab of `$S/proj` and not in its Spaces entry. The fake run reports quiet: it leaves the sidebar, and the screen lists it as `No change (run now)`.
3. In the session send `schedule Two|*/30 * * * *|report news|Found it`, allow, `Run now` on `Two`: the run stays under `Two`, bold; Needs me shows `Scheduled · Found it`.
4. Open the closed `Test watch` run from the screen: read-only with `Reopen`; click it: the run is back under `Test watch`.
5. `Pause` `Test watch`: `Paused` pill; `Delete` `Two`: confirm text as B9.4; `Two (deleted)` stays while its run is open; mark that run Done: the row goes.
6. `schedule Fast|*/10 * * * *|x` gets `Schedules run at most every 30 minutes; this timing runs every 10 minutes.` and no card.
7. Restart with `SMOKE_RESTART=<pid>` and the same `CLAUNES_HOME`: schedules, pause state and runs are back; no run starts in the first 2 minutes.

Stop only the smoke's own pid. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.

**Manual steps for waldo (M1, after 88c):** on his real build, ask the AL Runner watch session (or a copy of its prompt in that folder) to schedule itself every 2 hours; check a quiet run closes, a news run notifies, and a run after reopening the laptop is one catch-up run.

## Files

- 88a owns: `src/main/schedules/{cron,validate,format,store,scheduler}.ts`, `src/main/db/migrations/013_schedules.ts`, `tests/schedules{Cron,Validate,Format,Store,Scheduler}.test.ts`. Edits: `migrations/index.ts` (one import, one array entry), `db/repositories.ts` (three columns), `src/shared/contracts.ts` (add-only types and `SessionSummary` fields).
- 88b owns: `src/main/schedules/{tools,runHeader,instance}.ts`, `src/main/ipc/schedules.ts`, `tests/schedules{Tools,Manager,Gate,Instance,Exclusion}.test.ts`. Edits: `sessions/manager.ts` (gate, `ScheduledStart`, `startScheduledRun`, `reopenRun`, `askCard`, `setRunReport`, `onTurnResult` quiet branch, handover line), `sessions/devFakeSdk.ts` (three triggers), `sessionLinks/server.ts` (`opts.schedule`, instructions), `sessionLinks/instance.ts` (`serverFor` passes handlers), `spaces/buildSpaces.ts` (skip runs), `overview/notifications.ts` (summary body), `shared/sessionState.ts` (`reopen`), `renderer/src/workspace/layout.ts` (`isTab`), `main/index.ts` (start the scheduler after `startOverview`, `stop` on `will-quit`), `tests/argvSecrets.test.ts`; shared: `contracts.ts` (`schedules` API, event), `shared/ipc.ts` (group), `ipc/index.ts` (one line).
- 88c owns: `src/renderer/src/schedules/**` (`ScheduledSection.tsx`, `ScheduleScreen.tsx`, `useSchedules.ts`, `model.ts`, `schedules.css`), `tests/schedules{Model,Section,Screen,NeedsMe,Reopen}.test.ts`. Edits: `overview/Slots.tsx` (one element after `SpacesSection`), `overview/NeedsMe.tsx` (run sub line, attention rows), `shell/sidebarSections.ts` (`'scheduled'`), `App.tsx` (one route line), `spaces/HistoryRoute.tsx` (Reopen button).

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass per part; the part's smoke passed; README (a "Scheduled prompts" paragraph after 88c) and the part's `STATUS.md` row updated; `claunes-reviewer` returned LAND; landed on main with `Slice 88a:` / `88b:` / `88c:` in the title.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (In-process `sdk` tools, cards from handlers and the 660 s cap are recorded for slices 48 and 62; `powerMonitor` `resume` is standard Electron API used only to set a hold, covered by the fake-clock test.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
