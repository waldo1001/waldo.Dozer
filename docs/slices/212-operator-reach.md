---
slice: 212
title: Operator reach
parts: 212a, 212b
depends: 209, 210, 211
owns.212a: src/main/operators/reach/**, src/shared/operatorReach.ts, src/main/db/migrations/*_schedule_operator.ts, tests/reachShared.test.ts, tests/reachSpaces.test.ts, tests/reachStart.test.ts, tests/reachSchedules.test.ts, tests/reachSettings.test.ts, tests/reachLaunch.test.ts, tests/reachCaps.test.ts
edits.212a: src/shared/contracts.ts, src/shared/operators.ts, src/main/operators/service.ts, src/main/operators/store.ts, src/main/ipc/operators.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/permissions.ts, src/main/sessions/validate.ts, src/main/sessions/toolGrants.ts, src/main/sessions/devFakeSdk.ts, src/main/schedules/store.ts, src/main/schedules/tools.ts, src/main/schedules/instance.ts, src/main/db/migrations/index.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, tests/operatorsService.test.ts
owns.212b: src/renderer/src/operators/reach/**, tests/reachModel.test.ts, tests/reachSpacesList.test.ts, tests/reachCard.test.ts, tests/reachLimitsCard.test.ts, tests/reachSchedulesViews.test.ts
edits.212b: src/renderer/src/operators/OperatorScreen.tsx, src/renderer/src/operators/OperatorsSection.tsx, src/renderer/src/operators/operators.css, src/renderer/src/chat/PermissionCard.tsx, src/renderer/src/shell/SettingsScreen.tsx, src/renderer/src/overview/SessionView.tsx, src/renderer/src/schedules/SchedulesTab.tsx, src/renderer/src/schedules/ScheduledSection.tsx, src/renderer/src/schedules/ScheduleScreen.tsx, tests/operatorsScreen.test.ts, docs/user/operators.md, docs/user/schedules.md, docs/user/settings.md, CHANGELOG.md
---

# Slice 212: Operator reach

`queued`. Depends on: 209 (Schedules tab), 210 (Operators core), 211 (Operator memory: both edit `manager.ts`, `OperatorScreen.tsx` and the
system prompt append). Decisions: 21, 78, 80, 993-1027 (1022), 1267, 1699-1738, 1913, 1968-1985, 2334-2343, 2344-2373 (2353, 2357, 2360, 2369),
2375-2399, and P1-P30 below (decisions 2400-2429: P1 = 2400, P30 = 2429). Owns: see the frontmatter.

Fourth of seven specs for Operators (waldo, 2026-12-22). waldo's instruction for this spec and the three after it: "Stop grilling me - I notice I
always take your recommendations - so for all remaining questions - take your recommendations, finish all specs so I can start a dev-loop". Every
P below that is not from the plan of 2026-12-22 is the spec session's recommendation, taken on that instruction.

## Goal

An operator can get work done outside its own folder. It has an optional list of **spaces**; in a space on that list it may start a session (on the
space's profile) and make schedules, each behind a card, and the card for a session offers **Always allow for this space**. A schedule made by
an operator belongs to that operator and to its space, and shows in both. The user changes an operator by chatting with it: name, instructions,
spaces and schedules; what gives it more reach shows a card, what takes reach away happens at once. Two limits per operator (open sessions it
started, schedules) are settings.

Out of scope: operators on Codex and Copilot profiles (a later spec), operators of another Mac (a later spec), giving an existing schedule to an
operator, changing an operator's profile, icon, colour or memory switch by chat, an operator reading sessions it did not start (the read card of
`dozer-links` stays as it is), and any change to the built-in operator Dozer (decision 2345).

## Verified against the code (2026-12-22, 75d0968)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A conversation is a project session in the operator's folder; it gets the `dozer-links` tools of any project session | `docs/slices/210-operators-core.md` B3.5, P10; `src/main/sessions/manager.ts:2528-2541` | Today it can start a linked session in any space and schedule only in its own folder. This slice replaces both for operator sessions (P3). |
| `start_session` with a `space` is `startLinked`: checks, cap `NESTED_MAX_OPEN` (5) per starter, a card with `offersSession`, re-resolve, `startSession(..., { title, linkedFromSessionId })`, `grantRead` | `manager.ts:1919-2008`; `src/shared/nestedSessions.ts:14` | `startFromOperator` is written the same way. |
| The raw answer of a card raised by a handler is read from `this.codexAnswers.get(requestId)` with `requestId = this.broker.pending(id).at(-1)?.id` | `manager.ts:1965-1975` | The same lines read `allow_space`. |
| A start allowed without a card appends `permission_request` with `autoAllowed` and `permission_resolved` | `manager.ts:1949-1963` | The same for a space that is always allowed. |
| The Assistant's server is the model: `createSdkMcpServer`, handlers per launch with the caller id fixed, `timeout` 660,000 ms, a `WeakMap` for the fake SDK | `src/main/assistant/server.ts:11`, `:38-83` | `reach/server.ts` follows it. |
| The Assistant's `schedule` action validates, asks, validates again, inserts with `profileId` and `projectPath` of the target; `listSchedules` formats rows; `update` calls `updateSchedule(deps, id, input, signal, rule)` | `src/main/assistant/actions.ts:60-123` | `reach/actions.ts` follows it. |
| `updateSchedule` always asks a card; its rule is `{ toolName, allowed, notAllowed }` | `src/main/schedules/tools.ts:106-176` | One optional rule field for a pause without a card (B5.4). |
| `resolveTarget(deps, { space, profile? })` takes a space path from the user's spaces that are not hidden and the space's profile (default, else last used) on a usable account; Codex and Copilot accounts are not usable | `src/main/assistant/targets.ts:14-30`, `:40-52` | A start and a schedule in a space use it without `profile`. |
| `validateSchedule` refuses a new schedule when `ctx.activeCount >= MAX_SCHEDULES` (20); `store.activeCount()` counts every schedule not deleted | `src/main/schedules/validate.ts:13`, `:36`; `src/main/schedules/store.ts:154` | Operator schedules get their own count and limit (P12). |
| A schedule record has `profileId`, `projectPath`, `sourceSessionId`; no owner | `store.ts:5-21`; `src/shared/contracts.ts:357-374` | New column `operator_id`, new field `operatorId`. |
| The newest migration is `021_dozer.ts`; a column is added idempotently with a `PRAGMA table_info` check | `ls src/main/db/migrations`; `020_session_linked_from.ts:7-14` | `022_schedule_operator.ts`. If 022 is taken when the part starts, take the next free number and rename the file. |
| Schedule tools of `dozer-links` are offered by `scheduleFlags = { create: !chat && !scheduled, update: !chat, report: scheduled }` | `manager.ts:2540` | For an operator's folder `create` and `update` are false (P3). |
| In-process servers go into `sdkServers`, their tool names into `allowedTools`, and are let through by name in `canUseTool` | `manager.ts:2559-2566`, `:2586-2592` | The reach server is wired the same way, beside 211's `dozer-memory`. |
| A card raised through the broker offers "Allow for this session" when `isGrantableTool(toolName)`; Dozer's own servers are excluded by prefix | `src/main/sessions/permissions.ts:78`; `src/main/sessions/toolGrants.ts:6-11` | `'mcp__dozer-operator__'` joins `OWN_SERVER_PREFIXES`. |
| A card's buttons come from `PermissionRequest` flags (`offersSession`, `alwaysOn`, `offersEverything`); answers are `PermissionAnswer` kinds, parsed in `parseAnswer`, mapped in `toResult` | `contracts.ts:520-552`; `src/main/sessions/validate.ts:131-137`; `permissions.ts:25-36`; `src/renderer/src/chat/PermissionCard.tsx:15-25`, `:82-99` | New flag `alwaysSpace`, new answer `allow_space`, new `autoAllowed: 'space'`. |
| `AppSettings` keys are parsed one by one; an unknown key throws; defaults in `DEFAULT_APP_SETTINGS`, read and written key by key | `src/main/appSettings/validate.ts:27-78`; `src/main/appSettings/store.ts:14`, `:59`, `:79` | Two new keys. |
| 211 builds the append as `operatorAppend(op) + '\n\n' + memoryAppend(...)` and tests that exact value | `docs/slices/211-operator-memory.md` Tests (`memoryLaunch`) | The reach text is added after it (B6). |
| 209's `SchedulesTabView` takes `entries`, `newSchedule`, callbacks; its empty texts are fixed; `SessionView` builds the entries with `spaceEntries` | `docs/slices/209-schedules-tab.md` B5, Interfaces | Three optional props (B9). |
| 210's operator service returns `{ ok, operator }` or `{ ok: false, error }`, emits `operators:changed`; `remove` changes nothing on disk; `'operators:*'` is `LOCAL` | `docs/slices/210-operators-core.md` B2, Interfaces | New calls follow it and need no new class. |
| `SessionSummary` has `linkedFromSessionId` and `scheduleId`; statuses are `working, waiting, idle, error, interrupted, done` | `contracts.ts:228`, `:303-305` | The count of B4.3 and the badge of B10. |

## Behaviour

### B1 The spaces of an operator (212a, `src/main/operators/service.ts`, `store.ts`)

1. `Operator` gets `spaces?: OperatorSpace[]` (`{ path, alwaysAllow, addedAt }`), stored in `operators.json`; a record without it reads as `[]`.
   `spacesOf(op)` in `src/shared/operatorReach.ts` returns the list or `[]`. `pathKey(path)` strips trailing separators; two paths are the same
   space when their `pathKey` is equal.
2. Three new calls, each `OperatorResult`, each emitting `operators:changed` on success. A missing or removed operator: `This operator was removed.`
   - `addSpace(id, path)`: the path must be the `path` of one of the user's spaces that is not hidden (the spaces service's list, `pathKey`
     compared), else `That folder is not one of your spaces.`; already on the list `<name> already has this space.`; a list of 20
     (`OPERATOR_SPACES_MAX`) `An operator can have 20 spaces at most.` Adds `{ path: <the space's path>, alwaysAllow: false, addedAt: now }` at the end.
   - `removeSpace(id, path)`: not on the list `<name> does not have this space.`; else removes the entry. Its schedules there stay and keep
     running (P9).
   - `setAlwaysAllow(id, path, on)`: not on the list `<name> does not have this space.`; else sets the flag.
3. A space on the list that is hidden or gone later stays on the list; a start or a schedule there fails with `resolveTarget`'s own text.
4. `remove(id)` of 210 also pauses every schedule that is not deleted and whose `operatorId` is this operator (`pauseSchedules` dep, one
   `schedules:changed`). `restore` resumes nothing (P11).

### B2 The server `dozer-operator` (212a, `src/main/operators/reach/server.ts`, `actions.ts`, `instance.ts`)

1. For every session that is not a chat and whose folder belongs to an operator (`operatorOfPath`): conversations, nested sessions and scheduled
   runs in the folder. Manager dep `operatorReach?: { serverFor(sessionId: SessionId, projectPath: string): McpSdkServerConfigWithInstance |
   undefined; append(projectPath: string): string | undefined; owns(projectPath: string): boolean }`. The server goes into `sdkServers` under
   `OPERATOR_SERVER`, its eleven tool names into `allowedTools`, and `canUseTool` lets those names through before the broker; each handler raises
   its own card. It does not depend on `links` (a profile with Dozer tools off still gets it).
2. Built as `assistantServer` is: `timeout: 660_000`, the session id fixed when the server is built, `reachHandlersOf(config)` for the fake SDK.
   Instructions: `These tools are your own settings and your reach in Dozer. The app shows the user a card before anything that gives you more
   reach. Take a space path from list_my_spaces or list_spaces, never invent one.`
3. Every handler first finds the operator of the caller's folder; none or removed: `This operator was removed.` (error).
4. Tools, in this order (descriptions literal):
   - `get_operator` (read-only): `Your own settings: name, profile, instructions, spaces, schedules and limits.` Answers six lines:
     `Name: <name>`, `Profile: <profile name> (<account label>)` or `Profile: (deleted)`, `Instructions: <n> characters`, `Spaces: <n>`,
     `Schedules: <n> of <max>`, `Open sessions you started: <n> of <max>`.
   - `list_my_spaces` (read-only): `The spaces you may work in.` One row per space, in list order: `<i>. <name> | <path> | profile: <profile
     name> (<account label>)` or `profile: none`, then ` | always allowed` or ` | asks each time`. `<name>` is the last path segment. No spaces:
     `You have no spaces. You work only in your own folder. add_space asks the user for one.`
   - `start_in_space({ space, title, prompt })`: `Start a session in one of your spaces, on that space's profile, with a title and the task as a
     prompt. The user approves it unless the space is always allowed. Returns its link.` See B3.
   - `schedule_prompt({ space?, name, prompt, cron, mode? })`: `Create a schedule of yours: each slot of the cron timing (5 fields, local time, at
     most every 30 minutes) starts a new session with the prompt, in one of your spaces or, without space, in your own folder. Mode (default,
     acceptEdits, auto, dontAsk) defaults to default. The user approves it first.` See B5.
   - `list_schedules` (read-only): `Your schedules: name, id, timing, next run or paused, and where each runs.`
   - `update_schedule({ id, name?, prompt?, cron?, paused? })`: `Change a schedule of yours. Pausing happens at once; any other change the user
     approves first.`
   - `rename_operator({ name })`: `Change your own name.` Applies 210 B2.1; answers `You are now called <name>.` No card (P7).
   - `set_instructions({ text })`: `Replace your instructions. The user approves it first. New conversations use them.` Applies 210 B2.4, then a
     card with input `{ instructions: text }` and the reason `Replaces the instructions of <name> (<old n> characters) with a text of <new n>
     characters. New conversations use them.` Deny: `The user did not allow this change.` plus `noteOf`. Allow: `Instructions saved. New
     conversations use them.`
   - `add_space({ space })`: `Ask the user to add one of their spaces to yours.` The checks of B1.2 first (their texts as errors), then a card with
     input `{ space: <path> }` and the reason `Adds the space <space name> (<path>) to <name>. <name> can then ask to start sessions and make
     schedules there.` Deny: `The user did not allow this space.` plus `noteOf`. Allow: B1.2 again, then `Added <space name>. Starting a session
     there still asks the user each time.`
   - `remove_space({ space })`: `Take a space off your list.` No card; answers `Removed <space name> from your spaces.`
   - `set_always_allow({ space, on })`: `Switch whether sessions you start in a space need the user's approval each time. Switching it on asks
     the user.` `on: false` at once: `Sessions in <space name> ask the user again.` `on: true`: a card with input `{ space: <path> }` and the
     reason `Lets <name> start sessions in <space name> (<path>) without asking, until you switch it off on the operator's screen.` Deny: `The
     user did not allow this.` plus `noteOf`. Allow: `Sessions in <space name> start without asking.`
5. Card tool names are `mcp__dozer-operator__<tool>`. `'mcp__dozer-operator__'` is added to `OWN_SERVER_PREFIXES` in `toolGrants.ts`, so no card
   of this server offers "Allow for this session" or a lasting account grant.
6. In an operator's folder the `dozer-links` tools change (`manager.ts`, P3): `scheduleFlags.create` and `.update` are `false` (`report` stays for a
   run), and `startLinked` returns the error `An operator starts sessions in a space with start_in_space.` when the starter's folder belongs to
   an operator. Nested sessions (`start_session` without `space`), `list_spaces`, `list_profiles`, reading and sending stay as they are.

### B3 Starting a session in a space (212a, `manager.ts`, `startFromOperator`)

`startFromOperator(starterId, operatorId, input: { space: string; title: string; prompt: string }, signal?)`, written as `startLinked`
(`manager.ts:1919-2008`); every refusal is a result.

1. The starter exists, is not a chat and its folder belongs to that operator, else `This operator was removed.`
2. Title and prompt: `startLinked`'s two checks and texts.
3. The space is on the operator's list (`pathKey`), else `<space> is not one of your spaces. Call list_my_spaces; add_space asks the user for a
   new one.`
4. `resolveTarget(targets, { space })`; its error as is. The session runs on the space's profile, never on the operator's (plan decision 8).
5. Limit: `openStartedByOperator(operator).length >= settings.operatorMaxOpen` gives `<name> already has <max> open sessions it started. Ask the
   user to mark one Done first.` Checked before the card and again after it. `openStartedByOperator` is every session (repository and live, as
   `openLinked`) with `origin === 'dozer'`, `status !== 'done'` and a `linkedFromSessionId` whose session's folder belongs to the operator. A
   run counts like a conversation (this replaces decision 1981's "a run's linked sessions count nowhere" for operators only).
6. Card input `{ title, space: <path>, profile: <profile name>, prompt }`; reason `Starts the session "<title>" for <name> on the profile
   <profile name> (<account label>), in <path>, in default mode. It runs on that subscription, and <name> may read it afterwards.`
   - `alwaysAllow` of that space is true: no card; the two events of `manager.ts:1949-1963` with `autoAllowed: 'space'`.
   - Else `broker.ask(starterId, 'mcp__dozer-operator__start_in_space', cardInput, { signal, decisionReason, alwaysSpace: <space name> })`. The
     card shows `Allow once`, `Always allow for this space` and Deny. The raw answer `allow_space` (read as `manager.ts:1965-1975`) calls
     `setAlwaysAllow(operatorId, path, true)` when the space is still on the list, and counts as allow. Any answer but allow: `The user did not
     allow this session.` The grant holds across accounts (P5; this replaces "another account always asks" of slice 100 for operators only).
7. After the card: the limit, the list (step 3) and `resolveTarget` again, with `startLinked`'s profile-changed check and text.
8. `startSession({ profileId, projectPath, permissionMode: 'default', firstMessage: nestedHeader({ direction: 'peer', sessionId: starterId,
   title: <starter title> }) + '\n' + prompt }, undefined, undefined, { title, linkedFromSessionId: starterId })`, then `grantRead(starterId,
   child.id)`. Answer: `Started "<title>": <link>, in <space name>. It runs on its own; read it with read_session, or wait for it with
   wait_for_session if you need its result.` A throw: `Could not start the session: <message>`.
9. A card of an unattended run waits as any tool card of the run does: the server timeout of 660,000 ms ends the call as an error, and the run
   shows as waiting meanwhile (B10).

### B4 Permission card and answer (212a, shared and main)

1. `PermissionRequest.alwaysSpace?: string`, `autoAllowed?: 'session' | 'account' | 'space'`, `PermissionAnswer | { kind: 'allow_space' }`
   (`contracts.ts`, add-only).
2. `permissions.ts`: the broker's `ask` options get `alwaysSpace?: string`, copied onto the request when it is a non-empty string; `toResult`
   maps `allow_space` exactly as `allow_once`.
3. `validate.ts` `parseAnswer` accepts `allow_space`. An `allow_space` answer on a request without `alwaysSpace` counts as `allow_once`.

### B5 Schedules of an operator (212a, `reach/actions.ts`, `src/main/schedules/store.ts`, `tools.ts`, `instance.ts`)

1. Migration `022_schedule_operator.ts`: `ALTER TABLE schedules ADD COLUMN operator_id TEXT`, idempotent as migration 020. `ScheduleRecord.
   operatorId: string | null`, `ScheduleView.operatorId?: OperatorId | null`; `insert`, `get`, `list`, `patch` and the view carry it.
2. `store.activeCount()` counts schedules with `deleted_at IS NULL AND operator_id IS NULL`; new `store.activeCountOf(operatorId)` counts
   `deleted_at IS NULL AND operator_id = ?` (P12).
3. `schedule_prompt`: without `space` the target is the operator's own folder on the operator's profile (deleted or not usable: `Profile not
   found.`); with `space`, B3 steps 3 and 4. `validateSchedule` runs with `activeCount: 0`, and the limit is checked beside it, before and
   after the card: `store.activeCountOf(id) >= settings.operatorMaxSchedules` gives `<name> already has <max> schedules. Delete one first.` The
   card is raised every time, also for an always allowed space (P6). Reason: `Creates the schedule "<name of the schedule>" for <name>:
   <describeCron> (next run <when>), in <mode> mode on the profile's model. Each run is a new session on the profile <profile name> (<account
   label>), in <path>, while Dozer is running.`; for the own folder `in its own folder` replaces `in <path>`. Deny: `The user did not allow this
   schedule.` plus `noteOf`. Insert as `actions.ts:86-102` with `operatorId` and `sourceSessionId: <caller>`, `model: null`. Answer: the
   Assistant's `Scheduled "<name>" (id <id>): ...` text.
4. `update_schedule`: `updateSchedule` with the rule `{ toolName: 'mcp__dozer-operator__update_schedule', allowed: (s) => s.deletedAt === null &&
   s.operatorId === <operator id>, notAllowed: 'No schedule of yours has that id. Call list_schedules.', pauseWithoutCard: true }`. New optional
   rule field `pauseWithoutCard`: when true and the only change is `paused` from false to true, no card is asked (P8).
5. `list_schedules`: the operator's schedules not deleted, by name then id, each `<i>. <name> | id <id> | <describeCron> | next run <when>` or
   `paused`, then ` | <space name>` or ` | own folder`. None: `You have no schedules.`
6. A run of an operator's schedule in a space is a plain session of that space on the space's profile: no operator prompt, no operator tools
   (P10). A run in the operator's own folder is an operator session (210 B3.3).
7. `scheduleOperatorOf(schedule, operators)` in `src/shared/operatorReach.ts`: the operator with `removedAt === null` and `id ===
   schedule.operatorId`, else `operatorOfPath(operators, schedule.projectPath)`, else `undefined`. Views use it; limits use `operatorId` only.

### B6 What a conversation is told (212a, `src/shared/operatorReach.ts`, `manager.ts`)

1. `reachAppend(spaces: readonly OperatorSpace[])` returns, joined with `\n`:
   ```
   # Your reach
   You work in your own folder. You do not change files in the user's spaces yourself: to get work done in a space, start a session there with start_in_space and read its result with read_session.
   When the user asks, change your own name, instructions, spaces and schedules with the dozer-operator tools. The user approves what gives you more reach.
   Your spaces at the start of this conversation:
   - <name> (<path>)
   ```
   with `, always allowed` after the closing bracket of such a space; with no spaces the last two lines are replaced by `You have no spaces yet.
   add_space asks the user for one.`
2. The launch's append is what 211 builds, then `'\n\n'`, then `reachAppend(spacesOf(operator))`. A conversation keeps the text it started with
   (decision 2356); `list_my_spaces` is the current truth.
3. Dozer does not stop an operator session from touching files outside its folder beyond the normal permission cards of its mode (P13).

### B7 Limits in Settings (212a main, 212b window)

1. `AppSettings.operatorMaxOpen` (default 5) and `operatorMaxSchedules` (default 20). `parseSettingsChanges`: a whole number from 1 to 20, else
   `operatorMaxOpen must be a whole number from 1 to 20`; from 1 to 50, else `operatorMaxSchedules must be a whole number from 1 to 50`. Store:
   a stored value outside the range reads as the default.
2. 212b, `src/renderer/src/operators/reach/OperatorLimitsCard.tsx`, in `SettingsScreen.tsx` directly above 210's `Removed operators`: a card
   `Operators` with two number inputs, `Open sessions an operator may have started` (1 to 20) and `Schedules per operator` (1 to 50), saved on
   blur with `api.settings.update`; an error in `form-error`; the note `Each operator has these limits. Lowering one stops nothing that already
   runs.`

### B8 The operator's screen (212b, `src/renderer/src/operators/reach/`)

1. Settings tab, under `Instructions`: a block `Spaces` (`SpacesList.tsx`). Empty: `No spaces. <name> works only in its own folder.` One row per
   space: the name (last path segment, `title` the path), the pill `not available` when no space that is not hidden has that path, a checkbox
   `Always allow` (`aria-label="Always allow sessions in <space name>"`) and a button `Remove`. Under the rows a select `Add a space` with the
   user's spaces that are not hidden and not on the list, by name, and a button `Add` (disabled without a choice). Each control calls its
   `api.operators` call at once, outside `Save`; an error shows in `form-error` under the block.
2. A third tab `Schedules` (after `Settings` and `Memory`): 209's `SchedulesTabView` with the entries of `operatorScheduleEntries` (B9.1), `sub`
   as B9.2, `newSchedule = { enabled: false, reason: 'Ask <name> in a conversation to make a schedule.' }` and the empty texts `<name> has no
   schedules yet.` and `Ask it in a conversation to run something at set times.`
3. 210's Remove question becomes `Remove <name>? Its conversations and files are kept and its schedules are paused; you can bring it back in
   Settings.`

### B9 Schedules in both views (212b)

1. `src/renderer/src/operators/reach/model.ts`: `operatorScheduleEntries(entries, operator, operators)` keeps the entries whose
   `scheduleOperatorOf(entry.schedule, operators)` is that operator, in the given order.
2. `SchedulesTabView` gets three optional props: `sub?: (schedule: ScheduleView) => string | null` (a `<div className="schp-line">` directly under
   the name line when not null), `emptyTexts?: readonly [string, string]`, and nothing else changes when they are absent. `placeLine(schedule,
   operator)` is `In its own folder` when `pathKey(schedule.projectPath) === pathKey(operator.homePath)`, else `In <last path segment>`.
   `byLine(schedule, operators)` is `By <operator name>` when `scheduleOperatorOf` finds one, else `null`.
3. `SessionView`: in a conversation (the session's folder belongs to an operator) the Schedules tab shows `operatorScheduleEntries` with `sub =
   placeLine`, and its count and dot use those entries; `New schedule` works as in 209. In any other session the tab is 209's, with `sub =
   byLine`.
4. `ScheduledSection.tsx`: a schedule row gets `<span className="sch-pill">by <operator name></span>` when its `operatorId` names an operator
   that is not removed. `ScheduleScreen.tsx`: a facts line `Operator: <name>` in the same case.

### B10 The operator's badge (212b, `reach/model.ts`, `OperatorsSection.tsx`)

`reachAttention(operator, operators, schedules, summaries): { waiting: number; unread: boolean }`: over the sessions that are not Done and are
either a run of one of the operator's schedules (`scheduleOperatorOf`) outside its folder or a session whose `linkedFromSessionId` names a
session in its folder, `waiting` counts `status === 'waiting'` and `unread` is true when one has `unread === true`; `unread` is also true when
one of its schedules has a non-empty `attention`. `OperatorsSection` adds `waiting` to the entry's count and ORs `unread` into its dot (210 P17).

### B11 Fake SDK (212a, `devFakeSdk.ts`)

One pattern table as for memory, first match wins; the reply is the tool's answer: `operator me` (`get_operator`), `operator spaces`
(`list_my_spaces`), `operator add <path>` (`add_space`), `operator drop <path>` (`remove_space`), `operator always <path>`
(`set_always_allow` on), `operator start <path>|<title>|<prompt>` (`start_in_space`), `operator schedule <name>|<cron>|<prompt>`
(`schedule_prompt`, own folder), `operator rename <name>` (`rename_operator`).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface OperatorSpace { path: string; alwaysAllow: boolean; addedAt: IsoDate }
// in Operator:            spaces?: OperatorSpace[]
// in ScheduleView:        operatorId?: OperatorId | null
// in PermissionRequest:   alwaysSpace?: string;  autoAllowed?: 'session' | 'account' | 'space'
// in PermissionAnswer:    | { kind: 'allow_space' }
// in AppSettings:         operatorMaxOpen: number; operatorMaxSchedules: number
// in DozerApi['operators']:
    addSpace(id: OperatorId, path: string): Promise<OperatorResult>
    removeSpace(id: OperatorId, path: string): Promise<OperatorResult>
    setAlwaysAllow(id: OperatorId, path: string, on: boolean): Promise<OperatorResult>

// src/shared/operatorReach.ts
export const OPERATOR_SERVER = 'dozer-operator'
export const OPERATOR_TOOLS: string[]            // the eleven names of B2.4 as mcp__dozer-operator__<tool>, in that order
export const OPERATOR_SPACES_MAX = 20
export const OPERATOR_MAX_OPEN = { default: 5, min: 1, max: 20 } as const
export const OPERATOR_MAX_SCHEDULES = { default: 20, min: 1, max: 50 } as const
export function pathKey(path: string): string
export function spaceNameOf(path: string): string
export function spacesOf(op: Pick<Operator, 'spaces'>): OperatorSpace[]
export function scheduleOperatorOf<T extends Pick<Operator, 'id' | 'homePath' | 'removedAt'>>(schedule: Pick<ScheduleView, 'operatorId' | 'projectPath'>, operators: readonly T[]): T | undefined
export function reachAppend(spaces: readonly OperatorSpace[]): string

// src/main/operators/reach/
export interface ReachHandlers { /* one method per tool of B2.4: (input: unknown, signal?: AbortSignal) => Promise<LinkResult> */ }
export function reachServer(actions: ReachActions, sessionId: string): McpSdkServerConfigWithInstance   // server.ts
export function reachHandlersOf(config: unknown): ReachHandlers | undefined
export function createReachActions(deps: ReachActionDeps): ReachActions                                   // actions.ts
export interface ReachActionDeps {
  operators: { ofSession(sessionId: string): Operator | undefined; service: DozerApi['operators'] }
  targets: TargetDeps; store: ScheduleStore; now(): Date
  summaryOf(id: string): SessionSummary | undefined
  ask: ScheduleToolDeps['ask']; onSchedulesChanged(): void
  settings(): Pick<AppSettings, 'operatorMaxOpen' | 'operatorMaxSchedules'>
  openStarted(operatorId: string): number
  startFromOperator(starterId: string, operatorId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
}

// src/main/sessions/manager.ts
startFromOperator(starterId: SessionId, operatorId: OperatorId, input: { space: string; title: string; prompt: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }>
openStartedByOperator(operatorId: OperatorId): SessionSummary[]

// src/main/schedules/store.ts:  activeCountOf(operatorId: string): number
// src/main/schedules/tools.ts:  UpdateRule.pauseWithoutCard?: boolean

// src/renderer/src/operators/reach/model.ts
export function operatorScheduleEntries(entries: readonly ScheduledEntry[], operator: Operator, operators: readonly Operator[]): ScheduledEntry[]
export function placeLine(schedule: ScheduleView, operator: Operator): string
export function byLine(schedule: ScheduleView, operators: readonly Operator[]): string | null
export function reachAttention(operator: Operator, operators: readonly Operator[], schedules: readonly ScheduleView[], summaries: readonly SessionSummary[]): { waiting: number; unread: boolean }
```

## Decisions

From the plan of 2026-12-22 (waldo's own answers) and, where marked (R), the spec session's recommendation taken on waldo's instruction quoted above.

- **P1** An operator has an optional list of spaces; the list is its allow list. Without a list it works only in its own folder.
- **P2** In a listed space the operator starts sessions on that space's profile; it never changes a space's files itself.
- **P3** (R) The operator's reach is one server of its own, `dozer-operator`. In an operator's folder the `dozer-links` schedule tools and the
  start of a linked session are switched off, so there is one way in. Amends decision 2353.
- **P4** The card of a session offers Allow once, Always allow for this space, Deny. A card of an unattended run waits 11 minutes.
- **P5** (R) Always allow for a space also holds when that space's profile is on another account; the card names the subscription.
- **P6** (R) Always allow covers starting sessions only. A new schedule asks every time.
- **P7** Everything about an operator can be changed by chat: name, instructions, spaces, schedules. (R) Renaming needs no card; replacing the
  instructions does.
- **P8** What widens reach shows a card (add a space, switch always allow on, a schedule, a session); what narrows happens at once (remove a
  space, switch always allow off, pause a schedule).
- **P9** (R) Removing a space leaves the operator's schedules there in place and running.
- **P10** A schedule has a space and optionally an operator. (R) A run in a space is a plain session of that space; a run in the operator's own
  folder is an operator session.
- **P11** Removing an operator pauses its schedules; (R) restoring resumes none.
- **P12** Limits of 5 open started sessions and 20 schedules per operator, both changeable in Settings; (R) ranges 1 to 20 and 1 to 50, counted
  per operator over all its conversations and runs, and the app's own limit of 20 schedules counts only schedules of no operator.
- **P13** (R) Staying out of a space's files is an instruction to the operator, not a lock.
- **P14** The operator shows all its schedules across spaces; a space shows its schedules with `By <operator>`.
- **P15** In an operator conversation the Schedules tab shows the operator's schedules.
- **P16** (R) Runs are reached through a `Schedules` tab on the operator's screen and count in the operator's badge; the sidebar gets no extra rows.
- **P17** (R) The operator's screen edits spaces and always allow directly, without `Save` and without a card.
- **P18** (R) At most 20 spaces per operator.
- **P19** (R) Not by chat: profile, icon, colour, the memory switch, Files and Terminal.
- **P20** (R) An existing schedule cannot be given to an operator; a schedule in an operator's own folder shows as that operator's.
- **P21** (R) Sessions an operator starts run in default mode; a schedule's mode defaults to default.
- **P22** (R) Tool names: `get_operator`, `list_my_spaces`, `start_in_space`, `schedule_prompt`, `list_schedules`, `update_schedule`,
  `rename_operator`, `set_instructions`, `add_space`, `remove_space`, `set_always_allow`.
- **P23** (R) The literal texts of B1 to B10.
- **P24** (R) The operator's prompt gets the block `# Your reach` after its memory.
- **P25** (R) Two parts: 212a main, 212b window, guide and changelog.
- **P26** (R) The built-in Dozer keeps its own tools, cards and limits.
- **P27** (R) A space that is hidden or gone stays on the list, marked `not available`.
- **P28** (R) Reading sessions the operator did not start stays behind today's read card.
- **P29** (R) The guide gets a section `Spaces and schedules` in the Operators page; the changelog line below.
- **P30** (R) No probe: nothing here builds on SDK behaviour that slices 152d, 175 and 211 do not already use.

## Tests (Red first)

212a:
- `reachShared`: `pathKey('/a/b//')` is `/a/b`; `spaceNameOf('/a/b/')` is `b`; `spacesOf({})` is `[]`.
- `reachShared`: `scheduleOperatorOf` returns the operator of `operatorId`; with `operatorId` of a removed operator and a folder of another, the other; with neither, `undefined`.
- `reachShared`: `reachAppend([])` ends with `You have no spaces yet. add_space asks the user for one.`; with two spaces, one always allowed, the last two lines are `- a (/x/a)` and `- b (/x/b), always allowed`.
- `reachSpaces`: `addSpace` with a path that is no space returns `That folder is not one of your spaces.`; a hidden space the same.
- `reachSpaces`: `addSpace` twice returns `<name> already has this space.` the second time; the 21st returns `An operator can have 20 spaces at most.`
- `reachSpaces`: `removeSpace` of an unlisted path returns `<name> does not have this space.`; `setAlwaysAllow` sets the flag and emits `operators:changed`.
- `reachSpaces`: `remove(id)` pauses the operator's two schedules and leaves a schedule of no operator running; `restore` leaves them paused.
- `reachStart`: a start in an unlisted space returns the text of B3.3 and raises no card.
- `reachStart`: a start in a listed space raises a card with `alwaysSpace` equal to the space's name; `allow_once` starts a session with `linkedFromSessionId` and the space's profile, and the space stays `alwaysAllow: false`.
- `reachStart`: the answer `allow_space` starts the session and sets `alwaysAllow: true`; the next start raises no card and appends a request with `autoAllowed: 'space'`.
- `reachStart`: Deny returns `The user did not allow this session.` and starts nothing.
- `reachStart`: with `operatorMaxOpen: 1` and one open started session, the start returns `<name> already has 1 open sessions it started. Ask the user to mark one Done first.`; after that session is Done it starts.
- `reachStart`: the space is removed from the list while the card waits: the start returns the text of B3.3.
- `reachStart`: `startLinked` from a session in an operator's folder returns `An operator starts sessions in a space with start_in_space.`
- `reachSchedules`: `schedule_prompt` without `space` inserts a schedule with `operatorId`, the operator's profile and its folder; with a listed space, the space's profile and path.
- `reachSchedules`: an always allowed space still raises the schedule card.
- `reachSchedules`: with `operatorMaxSchedules: 1` and one schedule the tool returns `<name> already has 1 schedules. Delete one first.`; twenty schedules of no operator do not block an operator's first.
- `reachSchedules`: `store.activeCount()` ignores a schedule with `operator_id`; `activeCountOf` counts it.
- `reachSchedules`: `update_schedule` with only `paused: true` raises no card and pauses; with `paused: false` it raises one; another operator's id returns `No schedule of yours has that id. Call list_schedules.`
- `reachSchedules`: migration 022 run twice leaves one column `operator_id`.
- `reachSettings`: `rename_operator` renames without a card; a taken name returns 210's text.
- `reachSettings`: `set_instructions` raises a card; Deny keeps the old text; Allow stores the new one.
- `reachSettings`: `add_space` raises a card and adds only on Allow; `remove_space` and `set_always_allow` off raise none.
- `reachSettings`: `get_operator` answers the six lines of B2.4.
- `reachLaunch`: a session in an operator's folder has the server `dozer-operator`, its eleven names in `allowedTools`, no `mcp__dozer-links__schedule_prompt`, and an append that ends with `reachAppend(...)`; a session of a plain space has none of it.
- `reachLaunch`: `isGrantableTool('mcp__dozer-operator__add_space')` is false.
- `reachCaps`: `parseSettingsChanges({ operatorMaxOpen: 0 })` throws `operatorMaxOpen must be a whole number from 1 to 20`; `{ operatorMaxSchedules: 51 }` throws its text; a stored `99` reads as the default.
- `reachCaps`: `parseAnswer({ kind: 'allow_space' })` is accepted; `toResult` maps it as `allow_once`.

212b:
- `reachModel`: `operatorScheduleEntries` keeps a schedule with the operator's id and one in its folder, and drops another operator's.
- `reachModel`: `placeLine` gives `In its own folder` and `In <name>`; `byLine` gives `By <name>` or `null`.
- `reachModel`: `reachAttention` counts a waiting run in a space and a waiting started session, ignores a Done one, and is `unread` for a schedule with `attention`.
- `reachSpacesList`: empty shows `No spaces. <name> works only in its own folder.`; a row of a missing space shows `not available`; `Add` is disabled without a choice; the checkbox calls `setAlwaysAllow`.
- `reachCard`: a request with `alwaysSpace` shows `Always allow for this space` and answers `allow_space`; without it the button is absent; `autoAllowed: 'space'` reads `Allowed for this space`.
- `reachLimitsCard`: blur of `Schedules per operator` with `30` calls `api.settings.update({ operatorMaxSchedules: 30 })`; a thrown error shows in `form-error`.
- `reachSchedulesViews`: `SchedulesTabView` with `sub` renders the line under the name; with `emptyTexts` it shows them; without both it renders as before.

Mutation (212a): drop the list check of B3.3 after the card (step 7); `reachStart` "the space is removed from the list while the card waits" fails.
Mutation (212b): make `operatorScheduleEntries` ignore the folder; `reachModel` "keeps a schedule ... in its folder" fails.

## Smoke

A test copy with a scratch `DOZER_HOME` and `--user-data-dir`, `DOZER_TEST_COPY=1`, the fake SDK and two `Test-*` profiles (`scripts/smoke.sh`).

1. Make a space `Test-Space` (a scratch folder with one session) and an operator `Test-Op`. On its screen add `Test-Space`; the row shows.
2. In a conversation send `operator start <path>|Check|Say hi`: a card with `Always allow for this space`. Choose it: a session `Check` appears
   under `Test-Space`, and the screen's checkbox is ticked.
3. Send it again: no card, the line `Allowed for this space`.
4. Send `operator schedule Daily|0 9 * * *|Say hi`: a card; Allow. The screen's `Schedules` tab shows `Daily` with `In its own folder`.
5. Send `operator drop <path>`, then `operator start <path>|X|Y`: the answer says it is not one of its spaces.
6. Settings: set `Open sessions an operator may have started` to 1; the value is kept after a restart (`SMOKE_RESTART=<pid>`).
7. Remove `Test-Op`: `Daily` shows `Paused` in Scheduled.

## User guide and changelog

- `docs/user/operators.md`, new section `## Spaces and schedules`: what the spaces list is, that a session there asks first and what `Always
  allow for this space` does and where to switch it off, that schedules made by an operator show under the operator and in the space, what can
  be asked by chat and which changes show a card, and that removing an operator pauses its schedules.
- `docs/user/schedules.md`: one paragraph: a schedule can belong to an operator; it then reads `By <operator>`.
- `docs/user/settings.md`: the card `Operators` with its two limits.
- `CHANGELOG.md`: `Operators reach into spaces: give an operator a list of spaces and it can start sessions and schedules there, each behind a
  card, with "Always allow for this space". Ask an operator in its conversation to change its name, instructions, spaces and schedules.`

## Files

- 212a owns `src/main/operators/reach/**` (`server.ts`, `actions.ts`, `instance.ts`), `src/shared/operatorReach.ts`, the migration and its seven
  test files. Edits: `src/shared/operators.ts` (re-exports only), `src/main/operators/{service,store}.ts` and `src/main/ipc/operators.ts` (three
  calls, `spaces`, the pause on remove), `manager.ts` (the dep, the server, `allowedTools`, `canUseTool`, the append, `scheduleFlags`,
  `startLinked`'s refusal, `startFromOperator`, `openStartedByOperator`), `singleton.ts`, `permissions.ts`, `validate.ts`, `toolGrants.ts`,
  `devFakeSdk.ts`, `schedules/{store,tools,instance}.ts`, `migrations/index.ts`, `appSettings/{store,validate}.ts`,
  `tests/operatorsService.test.ts`. Shared: `contracts.ts` (add-only).
- 212b owns `src/renderer/src/operators/reach/**` (`model.ts`, `SpacesList.tsx`, `OperatorLimitsCard.tsx`) and its five test files. Edits:
  `OperatorScreen.tsx`, `OperatorsSection.tsx`, `operators.css`, `PermissionCard.tsx`, `SettingsScreen.tsx`, `SessionView.tsx`,
  `SchedulesTab.tsx`, `ScheduledSection.tsx`, `ScheduleScreen.tsx`, `tests/operatorsScreen.test.ts`, the three guide pages, `CHANGELOG.md`.
- Shared by both: `docs/slices/STATUS.md`, `docs/slices/README.md`, `docs/DEVELOPMENT.md`.

## Done when

README rules, the `STATUS.md` rows `done`, the review by `dozer-reviewer` returned LAND for each part, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
