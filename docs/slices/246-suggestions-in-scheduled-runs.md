---
slice: 246
title: Message suggestions in scheduled runs
owns.246: tests/runsPromptSuggestion.test.ts
edits.246: src/main/sessions/manager.ts, tests/sessionsPromptSuggestion.test.ts, tests/sessionsSdk0349.test.ts, docs/user/settings.md, docs/DEVELOPMENT.md, CHANGELOG.md
---

# Slice 246: message suggestions in scheduled runs

`queued`, released by waldo 2026-12-27 (decisions 2701-2703). Depends on: nothing open (88, 150, 184b, 186b are done). Decisions followed: 1655-1667, 1703, 2075, 2099;
P1-P3 below are decisions 2701-2703; 2701 amends 1657.
Owns: `tests/runsPromptSuggestion.test.ts`.

## Goal

When waldo chats in a session that a schedule started, the message box shows the grey suggestion for the next message, as in every other Claude
session. Today it never does: a scheduled run is left out on purpose (decision 1657, "Nobody types in a run").

Out of scope, by name: Codex and Copilot sessions (1657), local model accounts (2099), the Dozer guide tools in a run (1703 stands, P2), the
composer and every other renderer file, the Settings card and its texts, a switch per schedule, any change to `src/shared` or `src/preload`.

## Verified against the code (2026-12-27, d0fe2f2f)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The option and the env var are set only with `!scheduled` | `src/main/sessions/manager.ts:2823` | This condition is the whole cause; it goes. |
| `scheduled` is `Boolean(summary.scheduleId)` in `launch`, and is also used by `scheduleFlags` and `helpOn` below it | `manager.ts:2767`; `grep -n "scheduled" src/main/sessions/manager.ts` | The constant stays; only its use on line 2823 goes. |
| A run keeps `scheduleId` for its whole life, in memory and in the database | `manager.ts:606`; `src/main/db/repositories.ts` (`schedule_id`) | Reopen, a resume and an app restart do not bring suggestions back today. After this slice they do, with no extra code. |
| Every process start of a Claude session, new or resumed, goes through `launch` | `manager.ts` `launch`, `ensureRun` | One edit covers a fresh run, a reopened one and one resumed after a restart. |
| The process of a run stays alive after a turn with news; a quiet run is closed right after its result | `manager.ts` `onTurnResult` (`quiet`), `closeRun` | The option is fixed when the process starts, so it must be on from the start of the run (P1). |
| The SDK option is part of the initialize request; there is no call to switch it on later | `docs/SDK-FACTS.md`, "Prompt suggestions"; `sdk.d.ts:2431-2453` (SDK 0.3.358) | The other choice, on only once the user types, needs a restart of the process; not chosen (P1). |
| The SDK sends none "on the first turn", after API errors, in plan mode and at the plan usage limit | `sdk.d.ts:2438-2447` | Normally the first suggestion in a run shows after the answer to the user's first message. Dozer adds no rule of its own; one that comes earlier is shown. |
| `handleMessage` drops a suggestion only when the switch is off or the session is `working` or `waiting`; nothing there looks at `scheduleId` | `manager.ts:2989` | No edit. |
| `pump` ignores every message of a run that was closed: `if (live.run !== run) continue` | `manager.ts:2932` | A suggestion that arrives after a quiet run closed is dropped. No edit; test R4 pins it. |
| The renderer has no rule for a run: `ChatPane` passes `suggestionsOn ? view.suggestion : null`, `shownSuggestion` reads text, waiting kind, status and the dropped id | `src/renderer/src/chat/ChatPane.tsx:121`, `src/renderer/src/chat/suggestion.ts` | No renderer edit. |
| A nested session of a run has no `scheduleId`, so it already gets suggestions | `manager.ts:605-606` | Nothing changes there. |
| Two tests pin the old rule: `S6 a scheduled run never asks`, `T2 a scheduled run gets neither the option nor the env var` | `tests/sessionsPromptSuggestion.test.ts`, `tests/sessionsSdk0349.test.ts` | Both are turned around. |
| The fake SDK sends a suggestion for a message with `suggest next: <text>`, only when the option is on | `src/main/sessions/devFakeSdk.ts:305-306` | The smoke uses it. |
| The guide's Settings page says `applies to Claude sessions only and is never saved`; no page says that runs are left out | `docs/user/settings.md:18`; `grep -rni suggest docs/user` | One sentence changes (P3). |
| The developer notes say `Claude sessions only (project,` / `nested, plain chat), not scheduled runs;` | `docs/DEVELOPMENT.md:517-518` | Rule 5 below. |
| No open slice owns or edits the files of this slice, except `CHANGELOG.md` (199a and 199b, both waiting on Gunter) | frontmatter of 199, 234, 238, 239, 244, 245; `slice-queue.mjs next` | No `notWith`. |

## Behaviour

1. `src/main/sessions/manager.ts`, `launch`, the `promptSuggestions` line of `options`: remove `&& !scheduled`. It becomes:

```ts
...(this.deps.promptSuggestions?.() === true && !isLocalAccount(account) ? { promptSuggestions: true, env: { ...setup.env, CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: 'true' } } : {}),
```

2. The comment above it that starts `// Slice 150 (rule 5):` becomes:
   `// Slice 150 (rule 5): a prompt suggestion after each turn, in a scheduled run too (slice 246). Absent when off, never false; initialize request, not argv.`
   The comment line of slice 184b stays.
3. So every Claude session asks for suggestions from its start: project, nested, plain chat, operator conversation and scheduled run, under the
   one switch in Settings (1656). A run gets the env var too, as the others do (2075).
4. Nothing else changes: `const scheduled` stays (it is used below it), the filter of slice 150 rule 8, the renderer and the Settings card stay as they are.
5. `docs/DEVELOPMENT.md`, section `## Message suggestions (slice 150)`: `Claude sessions only (project, nested, plain chat), not scheduled runs;` (it runs over two
   lines) becomes `Claude sessions only (project, nested, plain chat, scheduled runs);`. The rest of the section stays.

## Interfaces

None. No contract, IPC, database or option key is added.

## Decisions

Followed: 1655-1667 (suggestions), 1703 (no guide tools in a run), 2075 (the env var), 2099 (never on a local account). waldo's answers, 2026-12-27:

- **P1** (decision 2701) Which sessions (amends 1657): a scheduled Claude run gets suggestions like any other Claude session, from its start and under the same Settings
  checkbox. Accepted cost: a small extra call on later turns, also in runs nobody opens. Not chosen: only once the user typed, because that restarts
  the run's process (a slower first message, and background tasks of the run end).
- **P2** (decision 2702) Scope: suggestions only. The guide tools stay out of scheduled runs.
- **P3** (decision 2703) Texts: the changelog line and the one sentence in `settings.md` below.

## Tests (Red first)

New `tests/runsPromptSuggestion.test.ts`: `createHarness` of `tests/fakes/sessionsHarness.ts`, `promptSuggestion` and `resultSuccess` of
`tests/fakes/fakeSdk.ts`, a `schedule()` literal as in `tests/runsNestManager.test.ts:38-55`, runs started with
`h.manager.startScheduledRun(schedule(), null, new Date(2026, 11, 27, 8, 0))`, then `await flush()`. `on` is `{ promptSuggestions: () => true }`.

- R1 a fresh run, `on`: `runs[0].options.promptSuggestions` is `true`, its env has `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION` `'true'` and still `CLAUDE_CONFIG_DIR` `/tmp/dozer-test/accounts/a1/claude`.
- R2 a fresh run with `{ promptSuggestions: () => false }`: no key `promptSuggestions` in the options and no env var.
- R3 a run with news, then a chat, `on`: `setRunReport(id, true, 'Found it')`, emit `resultSuccess`, flush, `send(id, 'what is it?')`, emit `resultSuccess`, flush, emit `promptSuggestion(id, 'Fix it', 'u1')`, flush; `h.runs` has length 1 and the last of `manager.events(id)` matches `{ type: 'prompt_suggestion', text: 'Fix it' }`.
- R4 a quiet run, `on`: `setRunReport(id, false, null)`, emit `resultSuccess` and right after it, with no flush between, `promptSuggestion(id, 'Too late', 'u1')`, flush; the status is `done` and `manager.events(id)` has no `prompt_suggestion`.
- R5 a reopened run, `on`: close it as in R4 (without the suggestion), `reopenRun(id)`, `send(id, 'look again')`, flush; `h.runs[1].options.resume` is the id and `promptSuggestions` is `true`.
- R6 a run on a local account, `on`: account `makeAccount({ id: 'l1', provider: 'local', local: { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'tok-local-1', contextWindow: 65536 } })` and a profile on it; no key `promptSuggestions` and no env var (2099).

Changed:

- `tests/sessionsPromptSuggestion.test.ts` S6 becomes `S6 a scheduled run asks too (slice 246)`: same setup and call, `promptSuggestions` is `true`.
- `tests/sessionsSdk0349.test.ts` T2 becomes `T2 a scheduled run gets the option and the env var (slice 246)`: same setup and call, the option is `true` and the env var `'true'`.

Red before the change: R1, R3 only in its option (add `expect(h.runs[0]!.options.promptSuggestions).toBe(true)` to it), R5, S6, T2. R2, R4 and R6 are guards and are green before and after.

**Mutation:** put `&& !scheduled` back on the `promptSuggestions` line; R1, S6 and T2 must fail.

## Smoke

```
S=$(mktemp -d); mkdir -p "$S/alpha"
DOZER_HOME=$S/home DOZER_FAKE_SDK=1 DOZER_FAKE_STEP_MS=20 SMOKE_KEEP=1 scripts/smoke.sh 9446   # scratch --user-data-dir, DOZER_TEST_COPY=1, hidden window
```

From inside Dozer (`DOZER_SESSION=1`) build a copy first with `scripts/build-app-copy.sh --adhoc` and add `SMOKE_APP=<the bundle it prints>` to the
launch line; never touch the running app. Set `DOZER_HOME` on the launch command itself; restart with `SMOKE_RESTART=<pid>`. Drive it with
`node scripts/eval-window.mjs 9446 "<js>"` on `window.dozer`. Account `Test-Acc`, profile `Test-A`, a session in `$S/alpha`.

1. In that session send `schedule Watch|*/30 * * * *|report news|Found it` and allow the card.
2. `window.dozer.schedules.list()` gives the id; `window.dozer.schedules.runNow('<id>')` gives `{ ok: true, sessionId }`. When it answers
   `Account needs login`, do as the smoke of slice 168 step 1 says, only in your own `builds/<stamp>` copy.
3. When the run is idle, `sessions.events('<run>')` has no `prompt_suggestion` (the fake sends one only for `suggest next:`).
4. `sessions.send('<run>', 'suggest next: Run the tests')`; after 1.5 s its events hold one `prompt_suggestion` with the text `Run the tests`.
5. Click the run under `Watch` in **Scheduled** (unfold `alpha` first): `.composer-ghost .cg-text` is `Run the tests` and `.cg-key` is `Tab`.
6. `settings.update({ promptSuggestions: false })`: the grey text is gone in the open run at once.
7. Stop only the printed pid.

**Manual steps for waldo** (after the release, not blocking): open a scheduled run with news on a Claude account and send it a message; after the answer
the grey suggestion shows in the empty box.

## User guide and changelog

`docs/user/settings.md`, the item **Message suggestions**: `applies to Claude sessions only and is never saved.` becomes
`applies to Claude sessions only, scheduled runs included, and is never saved.`

`CHANGELOG.md`, under `## Unreleased`:

```
- Message suggestions now also show when you chat in a scheduled run.
```

## Files

Owned: `tests/runsPromptSuggestion.test.ts` (new). Edits: `src/main/sessions/manager.ts` (one condition and one comment line in `launch`),
`tests/sessionsPromptSuggestion.test.ts` (S6), `tests/sessionsSdk0349.test.ts` (T2), `docs/user/settings.md` (one sentence), `docs/DEVELOPMENT.md` (one sentence), `CHANGELOG.md` (one line),
`docs/slices/STATUS.md` (its row).

## Done when

README rules, the `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
