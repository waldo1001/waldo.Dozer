---
slice: 213
title: Schedules on Codex and Copilot
parts: 213a, 213b
depends: 209
owns.213a: src/main/schedules/providerTools.ts, src/main/db/migrations/*_schedule_provider_mode.ts, scripts/probe-codex-tool-call.ts, tests/schedulesProviderModes.test.ts, tests/schedulesProviderTools.test.ts, tests/schedulesCodexRun.test.ts, tests/schedulesCopilotRun.test.ts, tests/schedulesProviderStore.test.ts
edits.213a: src/shared/contracts.ts, src/main/schedules/store.ts, src/main/schedules/tools.ts, src/main/schedules/validate.ts, src/main/schedules/instance.ts, src/main/ipc/schedules.ts, src/main/db/migrations/index.ts, src/main/sessions/manager.ts, src/main/sessions/codex/linkTools.ts, src/main/sessions/copilot/approvals.ts, src/main/sessions/copilot/translate.ts, src/main/codex/devFakeCodex.ts, src/main/copilot/devFakeCopilot.ts, docs/CODEX-FACTS.md, tests/schedulesTools.test.ts
owns.213b: tests/schedulesProviderScreen.test.ts
edits.213b: src/renderer/src/schedules/screenState.ts, src/renderer/src/schedules/ScheduleScreen.tsx, src/renderer/src/schedules/panelModel.ts, src/renderer/src/overview/SessionView.tsx, tests/schedulesScreen.test.ts, docs/user/schedules.md, docs/user/codex.md, docs/user/copilot.md, CHANGELOG.md
---

# Slice 213: Schedules on Codex and Copilot

`queued`. Depends on: 209 (the Schedules tab: this slice changes its `newScheduleState`). Decisions: 80, 581, 624, 675-695, 774-788, 993-1027 (998,
1001, 1006, 1010, 1013, 1017, 1026), 1913, 1971, 2334-2343 (2338), 2369, and P1-P14 below (decisions 2430-2443: P1 = 2430, P14 = 2443). Owns: see the frontmatter.

Fifth of seven specs for Operators (waldo, 2026-12-22): "Schedules on every runtime" reopens decision 1001. waldo's instruction for this spec:
"take your recommendations, finish all specs so I can start a dev-loop". Every P below marked (R) is the spec session's recommendation, taken
on that instruction.

## Goal

A Codex session and a Copilot session can make a schedule, exactly as a Claude session can: `schedule_prompt` behind a card, `update_schedule`,
and in a run `report_run`. Each run is a new Codex or Copilot session on the schedule's profile and folder, in a mode of that provider.

Out of scope: the Dozer Assistant and an operator scheduling into a space whose profile is Codex or Copilot (their targets stay Claude and Local
model profiles, `src/main/assistant/targets.ts:16-21`), a Codex or Copilot effort per schedule (the profile's default holds), plan mode for a
run, and any change to how a run waits for a card.

## Verified against the code (2026-12-22, 75d0968)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Nothing in the scheduler, the checker or `startScheduledRun` checks the provider | `grep -n "isCodex\|isCopilot\|provider" src/main/schedules/*.ts` (no hit); `src/main/sessions/manager.ts:591-604` | Runs already start on any profile; only the tools and the mode are missing. |
| `startSession` forces `permissionMode: 'default'` on Codex and Copilot and takes `codexMode` and `copilotMode` from the request, else the profile's default, else `workspace` and `ask` | `manager.ts:536`, `:569-570` | `startScheduledRun` must pass the schedule's provider mode. |
| `scheduleId`, `runNews`, `runSummary` and `reportOpen` are set for every provider; a Codex and a Copilot turn end in `onTurnResult`, where a quiet run closes | `manager.ts:566`, `:574`, `:2794-2816`, `:3646`; `src/main/sessions/codex/runner.ts:571-597`; `src/main/sessions/copilot/runner.ts:530-556` | `report_run` closes a Codex or Copilot run with no further change. |
| The three schedule tools are built only into the Claude link server, by `scheduleFlags = { create: !chat && !scheduled, update: !chat, report: scheduled }` | `manager.ts:2540-2541`, `:2563`; `src/main/sessionLinks/server.ts:97-99`, `:139` | The same flags decide for Codex and Copilot. |
| The schedule handlers do not depend on the SDK: `createScheduleHandlers(deps)` returns `{ schedule, update, report }` taking `(readerId, input, signal?)` | `src/main/schedules/tools.ts:16-20`, `:178-252` | They are reused as they are. |
| `schedule()` defaults the mode to the reader's `permissionMode` and the model to the reader's | `tools.ts:187-191` | For a Codex or Copilot reader the provider mode is taken instead (B2). |
| Codex gets Dozer tools as `dynamicTools` on `thread/start`: `linkToolSpecs({ nest, message })`, answered by `answerLinkCall`; an unknown name answers `Dozer has no tool <tool>.`; `thread/resume` carries no tools | `src/main/sessions/codex/linkTools.ts:10`, `:72-87`, `:112-165`; `runner.ts:397-432` | Specs and routing are extended; a reopened Codex session has no tools, as today. |
| A dynamic tool call coming back from Codex was never seen live | `docs/CODEX-FACTS.md:471-480` | Probe first (B1). |
| Copilot gets the same specs as SDK `tools` with `skipPermission: true`, on create and on resume; a `custom-tool` permission request is allowed only for names in `LINK_TOOL_NAMES` or the image tool; `translate.ts` keys on `LINK_TOOL_NAMES` too | `src/main/sessions/copilot/linkTools.ts:36-47`; `copilot/approvals.ts:115-118`; `copilot/translate.ts:56`; `docs/COPILOT-FACTS.md:744` | The three names join both checks. |
| Both providers call their tools through `codexLinks(live).call(tool, args, signal)`, a switch with `default: Dozer has no tool` | `manager.ts:3471-3507`, `:3466`, `:3596` | Three new cases. |
| The link sentence is `linkInstruction({ nest, message })`; the Claude server adds one sentence for `schedule_prompt` and one for `report_run` | `codex/linkTools.ts:90-92`; `sessionLinks/server.ts:29` | The same sentences, by the flags. |
| `CODEX_MODES = ['workspace','readOnly','plan']`, `COPILOT_MODES = ['ask','acceptEdits','plan','autopilot']`; their labels are in `codexModes.ts` and `copilotModes.ts` | `src/shared/contracts.ts:146-151`; `src/renderer/src/chat/codex/codexModes.ts`; `src/renderer/src/chat/copilot/copilotModes.ts` | Run modes and their labels. |
| A schedule stores `permission_mode TEXT NOT NULL` as `ScheduleRunMode` (four Claude modes); the screen's picker is `RUN_MODES` | `contracts.ts:352-353`; `src/main/schedules/store.ts:5-21`; `src/renderer/src/schedules/screenState.ts:13`; `ScheduleScreen.tsx:101-106` | A second column for the provider mode; the picker follows the profile's provider. |
| A card raised by a handler goes through `manager.askCard` to the broker, for any session | `manager.ts:607-609` | The schedule card works on Codex and Copilot sessions. |
| 209 disables `New schedule` in a Codex or Copilot session with `Schedules are made from a Claude session.` | `docs/slices/209-schedules-tab.md` B4, P5 (decision 2338) | That reason goes (P9). |
| Probes for Codex are built on `scripts/probe-codex-common.ts` with a scratch `CODEX_HOME` | `ls scripts/probe-codex*` | The probe of B1. |

## Behaviour

### B1 Probe first (213a)

`scripts/probe-codex-tool-call.ts`, built on `scripts/probe-codex-common.ts` (scratch `CODEX_HOME` accepted by `buildCodexEnv()`, a `Test-*`
account, refuses a real home and a run inside a session, exit 2 with `needs --live on a logged-in Test-* Codex account` without `--live`). It
starts a thread with `dynamicTools: [{ type: 'function', name: 'fx_report', description: 'Report a result.', inputSchema: { type: 'object',
properties: { news: { type: 'boolean' } }, required: ['news'], additionalProperties: false } }]` and the prompt `Call the tool fx_report with
news false, then say done.` It prints `T1 PASS` when an `item/tool/call` for `fx_report` arrives within 120 s and Dozer's answer `{ contentItems:
[{ type: 'inputText', text: 'ok' }], success: true }` is followed by `turn/completed`, else `T1 FAIL`, and exits 0 or 1. waldo runs it once; the
coder writes the result into `docs/CODEX-FACTS.md`. On FAIL the part stops with BLOCK.

**Done (waldo, 2026-12-23): `T1 PASS`.** As built, the check is the module `scripts/probe-codex-tool-call.ts` behind the mode `--live-tools` of
`scripts/probe-codex.ts` (which owns the scratch home, the sign-in and the sign-out). It is on main and its result is in `docs/CODEX-FACTS.md`
("Dynamic tools, live"); the coder of 213a neither writes nor runs it.

### B2 Provider mode of a schedule (213a)

1. Migration `*_schedule_provider_mode.ts` (the next free number): `ALTER TABLE schedules ADD COLUMN provider_mode TEXT`, idempotent as
   `020_session_linked_from.ts`. `ScheduleRecord.providerMode: string | null`; `ScheduleView.providerMode?: string | null`.
2. `src/main/schedules/providerTools.ts`: `CODEX_RUN_MODES = ['workspace', 'readOnly']`, `COPILOT_RUN_MODES = ['ask', 'acceptEdits',
   'autopilot']` (no plan, as decision 1013). `providerModeOf(provider, wanted, sourceMode)`: `wanted` when it is in the provider's list; `wanted`
   given but not in it: the error `The mode must be one of workspace, readOnly.` or `The mode must be one of ask, acceptEdits, autopilot.`;
   no `wanted`: `sourceMode` when it is in the list, else `workspace` or `ask`.
3. `createScheduleHandlers.schedule`: when the reader's account is a Codex or Copilot account (new dep `providerOf(sessionId): 'claude' | 'codex'
   | 'copilot' | 'local'`), `permissionMode` is `'default'`, `providerMode` is `providerModeOf(provider, input.mode, reader.codexMode or
   reader.copilotMode)`, the tool's `model` input and the reader's model are used as today, and the card's reason names the provider mode
   instead of the Claude mode. A Claude or Local reader is unchanged and stores `providerMode: null`.
4. `startScheduledRun` (`manager.ts:591-604`) adds `codexMode: schedule.providerMode` when the profile's account is Codex and `copilotMode:
   schedule.providerMode` when it is Copilot, each only when the value is in the provider's list (else the profile's default holds).
5. `schedules.update` (the screen) accepts `providerMode` in `SchedulePatch` for a schedule whose profile is Codex or Copilot, by the lists of
   step 2 and their error texts; for any other schedule the key is refused with `This schedule has no provider mode.` `update_schedule` (the tool)
   does not change modes (decision 1006).

### B3 The three tools on Codex and Copilot (213a)

1. `providerTools.ts`: `SCHEDULE_TOOL_NAMES = ['schedule_prompt', 'update_schedule', 'report_run'] as const` and `scheduleToolSpecs(flags, provider):
   DynamicToolSpec[]`, in that order, only the flagged ones, each `{ type: 'function', name, description, inputSchema }` with
   `additionalProperties: false`:
   - `schedule_prompt`: `tools.ts`'s `SCHEDULE_DESCRIPTION` with its mode sentence replaced by `Mode (<the provider's list, comma separated>)
     and model default to this session's.`; properties `name`, `prompt`, `cron` (required), `mode`, `model` (strings).
   - `update_schedule`: `UPDATE_DESCRIPTION`; properties `id`, `name`, `prompt`, `cron` (strings), `paused` (boolean); none required.
   - `report_run`: `REPORT_DESCRIPTION`; `news` (boolean, required), `summary` (string).
   `scheduleInstruction(flags)`: the two sentences of `sessionLinks/server.ts:29` for `create` and for `report`, by the flags, else `''`.
2. `codex/linkTools.ts`: `CodexLinks` gets `schedule?: ScheduleFlags`. `linkToolSpecs` appends `scheduleToolSpecs(links.schedule)`;
   `linkInstruction` appends `scheduleInstruction`; `answerLinkCall` lets a `SCHEDULE_TOOL_NAMES` name through only when its flag is set (else
   `Dozer has no tool <tool>.`) and passes it to `links.call`. Copilot follows, since `copilotLinkTools` maps the same specs.
3. `manager.ts` `codexLinks(live)`: `schedule` is `{ create: !chat && !scheduled, update: !chat, report: scheduled }` when the schedule handlers
   exist (`this.deps.sessionLinks?.schedule`), as `manager.ts:2540`; three new cases call `handlers.schedule(readerId, args, signal)`,
   `handlers.update(...)` and `handlers.report(readerId, args)` and return their `LinkResult`.
4. Copilot: `copilot/approvals.ts:115-118` and `copilot/translate.ts:56` accept `SCHEDULE_TOOL_NAMES` beside `LINK_TOOL_NAMES`.
5. The cards are raised by the handlers under `SCHEDULE_TOOL` and `UPDATE_SCHEDULE_TOOL` (`tools.ts:13-14`), as on Claude.
6. A Codex session reopened after its process ended is not offered Dozer's tools (thread/resume carries no dynamicTools); a tool call it still makes is answered as in a new session, with the same cards. A schedule is best made from a new session. (Corrected by slice 218: decision 2437 as amended by 2538.)
7. Dev fakes: `devFakeCodex.ts` and `devFakeCopilot.ts` get `call-schedule <name>|<cron>|<prompt>` and `call-report <true|false>|<summary>`,
   beside `call-start`.

### B4 The window (213b)

1. `panelModel.ts` `newScheduleState`: a Codex or Copilot session is enabled like a Claude one; only a scheduled run stays disabled with `A
   scheduled run cannot make a schedule.` The parameters `codex` and `copilot` stay in the signature and are ignored.
2. `ScheduleScreen.tsx`, `screenState.ts`: `runModesFor(provider)` returns `RUN_MODES` for Claude and Local, `CODEX_RUN_MODES` for Codex and
   `COPILOT_RUN_MODES` for Copilot; the picker shows the labels of `codexModes.ts` and `copilotModes.ts` and saves `providerMode` through
   `api.schedules.update`. The provider is that of the schedule's profile's account; a deleted profile shows the picker disabled, as today.
3. The facts line of the mode reads the provider mode's label for such a schedule.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
// in ScheduleView:   providerMode?: string | null
// in SchedulePatch:  providerMode?: string

// src/main/schedules/providerTools.ts
export const SCHEDULE_TOOL_NAMES = ['schedule_prompt', 'update_schedule', 'report_run'] as const
export const CODEX_RUN_MODES = ['workspace', 'readOnly'] as const
export const COPILOT_RUN_MODES = ['ask', 'acceptEdits', 'autopilot'] as const
export function providerModeOf(provider: 'codex' | 'copilot', wanted: string, sourceMode: string | null | undefined): { ok: true; mode: string } | { ok: false; error: string }
export function scheduleToolSpecs(flags: ScheduleFlags | undefined, provider: 'codex' | 'copilot'): DynamicToolSpec[]
export function scheduleInstruction(flags: ScheduleFlags | undefined): string

// src/main/sessions/codex/linkTools.ts
// in CodexLinks:  schedule?: ScheduleFlags;  provider?: 'codex' | 'copilot'

// src/main/schedules/tools.ts
// in ScheduleToolDeps:  providerOf?(sessionId: string): 'claude' | 'codex' | 'copilot' | 'local'

// src/renderer/src/schedules/screenState.ts
export function runModesFor(provider: 'claude' | 'local' | 'codex' | 'copilot'): readonly { value: string; label: string }[]
```

## Decisions

- **P1** Schedules work on every runtime; decision 1001 is replaced (waldo, plan of 2026-12-22).
- **P2** (R) A Codex and a Copilot project session get the same three tools under the same rule as a Claude one: create in a session that is
  not a chat and not a run, update in every project session, report in a run. Replaces decision 1010's "Claude project sessions".
- **P3** (R) Run modes: Codex `workspace` and `readOnly`; Copilot `ask`, `acceptEdits` and `autopilot`. No plan.
- **P4** (R) The mode defaults to the source session's when it is a run mode, else `workspace` or `ask`.
- **P5** (R) The provider mode is stored beside the Claude mode in a new column; nothing existing changes.
- **P6** (R) A run that waits for a card waits, as on Claude; later slots are skipped as busy.
- **P7** (R) The probe of a Codex tool call comes first; waldo runs it once on a `Test-*` Codex account. FAIL blocks the part.
- **P8** (R) A reopened Codex session has no Dozer tools; a schedule is then made from a new session.
- **P9** (R) `New schedule` in the Schedules tab works in a Codex and a Copilot session. Replaces the first reason of decision 2338.
- **P10** (R) The Assistant's and an operator's schedule targets stay Claude and Local model profiles.
- **P11** (R) No effort per schedule; the model as on Claude.
- **P12** (R) Two parts: 213a main, 213b window, guide and changelog.
- **P13** (R) The literal texts of B2 and B4.
- **P14** (R) The guide's Schedules page loses "Claude only" and names the modes; the changelog line below.

## Tests (Red first)

213a:
- `schedulesProviderModes`: `providerModeOf('codex', '', 'readOnly')` is `readOnly`; `('codex', '', 'plan')` is `workspace`; `('copilot', '', null)` is `ask`.
- `schedulesProviderModes`: `providerModeOf('codex', 'auto', null)` fails with `The mode must be one of workspace, readOnly.`; `('copilot', 'plan', null)` with `The mode must be one of ask, acceptEdits, autopilot.`
- `schedulesProviderTools`: `scheduleToolSpecs({ create: true, update: true, report: false }, 'codex')` has the names `schedule_prompt`, `update_schedule`; with `report` only, `report_run`; `undefined` gives `[]`.
- `schedulesProviderTools`: `answerLinkCall` with `report_run` and `schedule.report` false answers `Dozer has no tool report_run.`
- `schedulesProviderTools`: `copilotPolicy` allows a `custom-tool` request named `report_run` in mode `ask`.
- `schedulesCodexRun`: a Codex project session's `thread/start` has `dynamicTools` with `schedule_prompt` and `update_schedule` and no `report_run`; its `developerInstructions` contain the schedule sentence.
- `schedulesCodexRun`: `toolCall('schedule_prompt', { name, prompt, cron })` raises a card under `SCHEDULE_TOOL`; Allow inserts a schedule with `permissionMode: 'default'` and `providerMode: 'workspace'`.
- `schedulesCodexRun`: `startScheduledRun` of a schedule with `providerMode: 'readOnly'` starts a session whose summary has `codexMode: 'readOnly'`, and its `thread/start` has `report_run` and no `schedule_prompt`.
- `schedulesCodexRun`: `toolCall('report_run', { news: false })` in the run's first turn, then the turn completes: the run is Done and not unread.
- `schedulesCopilotRun`: a Copilot run's config has the tool `report_run`; `callTool('report_run', { news: true, summary: 'x' })` and `idle()`: the run stays open, unread, with `runSummary: 'x'`.
- `schedulesCopilotRun`: `startScheduledRun` with `providerMode: 'autopilot'` gives a summary with `copilotMode: 'autopilot'`.
- `schedulesProviderStore`: the migration run twice leaves one column `provider_mode`; `schedules.update(id, { providerMode: 'plan' })` on a Codex schedule returns the error of B2.2; on a Claude schedule `This schedule has no provider mode.`
- `schedulesTools`: a Claude reader still stores `providerMode: null` and its own mode.

213b:
- `schedulesProviderScreen`: `runModesFor('codex')` has two entries with the labels of `codexModes.ts`; `runModesFor('claude')` equals `RUN_MODES`.
- `schedulesProviderScreen`: `newScheduleState({ codex: true, copilot: false, scheduledRun: false })` is enabled; with `scheduledRun: true` the reason is `A scheduled run cannot make a schedule.`
- `schedulesProviderScreen`: the screen of a Copilot schedule saves `{ providerMode: 'autopilot' }`.

Mutation (213a): make `startScheduledRun` drop `codexMode`; `schedulesCodexRun` "starts a session whose summary has `codexMode: 'readOnly'`" fails.
Mutation (213b): make `runModesFor('codex')` return `RUN_MODES`; the first `schedulesProviderScreen` test fails.

## Smoke

A test copy with a scratch `DOZER_HOME`, `--user-data-dir` and scratch `CODEX_HOME` and `COPILOT_HOME`, `DOZER_TEST_COPY=1`, `DOZER_FAKE_CODEX=1`
and the Copilot dev fake, `Test-*` profiles (`scripts/smoke.sh`).

1. In a `Test-Codex` session send `call-schedule Daily|0 9 * * *|call-report false|`: a card; Allow. `Daily` shows in Scheduled and in the Schedules tab.
   The schedule's prompt is itself `call-report false|`, because `report_run` counts only in the run's first, scheduled turn
   (`SessionManager.setRunReport`, `reportOpen`; corrected by slice 217). On the Copilot fake this message also calls `report_run` once in the
   creating session, which refuses it with `report_run only counts in the scheduled turn of a run.`: expected.
2. Its screen offers two modes; pick `Ask before every change`; `Run now` starts a run whose header shows that mode.
3. The run's first turn calls `report_run` with no news: the run closes by itself.
4. The same three steps in a `Test-Copilot` session, with `Autopilot`.
5. The `New schedule` button of the Schedules tab is enabled in both sessions.

## User guide and changelog

- `docs/user/schedules.md`: remove the limit to Claude sessions; a paragraph `On Codex and Copilot` naming the modes and that a reopened Codex
  session makes no schedule.
- `docs/user/codex.md`, `docs/user/copilot.md`: one line each under what works: schedules.
- `CHANGELOG.md`: `Schedules now work in Codex and Copilot sessions too: ask a session to run something on a schedule, and each run is a new
  session of that kind.`

## Files

- 213a owns `src/main/schedules/providerTools.ts`, the migration, the probe and five test files. Edits: `schedules/{store,tools,validate,
  instance}.ts`, `ipc/schedules.ts`, `migrations/index.ts`, `manager.ts` (`startScheduledRun`, `codexLinks`), `codex/linkTools.ts`,
  `copilot/{approvals,translate}.ts`, the two dev fakes, `docs/CODEX-FACTS.md`, `tests/schedulesTools.test.ts`. Shared: `contracts.ts`.
- 213b owns `tests/schedulesProviderScreen.test.ts`. Edits: `screenState.ts`, `ScheduleScreen.tsx`, `panelModel.ts`, `SessionView.tsx` (only if
  it passes the reason), `tests/schedulesScreen.test.ts`, three guide pages, `CHANGELOG.md`.
- Shared by both: `docs/slices/STATUS.md`, `docs/slices/README.md`, `docs/DEVELOPMENT.md`.

## Done when

README rules, the `STATUS.md` rows `done`, the review by `dozer-reviewer` returned LAND for each part, then land. 213a lands only after the
probe result is in `docs/CODEX-FACTS.md`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
