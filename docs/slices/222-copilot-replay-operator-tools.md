---
slice: 222
title: Copilot replay hides operator tool arguments
depends: 214
owns.222: src/main/operators/providers/toolNames.ts, tests/copilotHistoryOperatorTools.test.ts
edits.222: src/main/sessions/copilot/history.ts
---

# Slice 222: Copilot replay hides operator tool arguments

`queued`. Depends on: 214 (done). Split from slice 221 so the two run in parallel (P3); no file in common with 221 (its changelog line is written by 221, P2).
Decisions: 2446, 2450; P1-P3 below. Owns: see the frontmatter.

## Goal

A reviewer found that a reopened or archived Copilot operator conversation shows the full arguments of operator tool calls (a note's text, an instruction
text, a prompt), while the live conversation shows only the tool's name. Afterwards the replay reads exactly as live. Out of scope: Codex (it already hides
them, see the table), the tool results, any other Copilot event.

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Live, a Copilot operator tool call shows only `{ tool }` (`start_in_space`: also title and space) as `DozerLink`, because the runner passes `extraNames` | `src/main/sessions/copilot/translate.ts:30-31`, `:78-81`; `src/main/sessions/copilot/runner.ts:624` | The live path is right. |
| A reopened Copilot session and the Archive replay call `historyEvents`, which calls `translateCopilotEvent` without `extraNames`, so the raw arguments show | `src/main/sessions/copilot/history.ts:54-55`; `runner.ts:901`; `src/main/archive/copilotReplay.ts:120` | One change in `history.ts` fixes both callers. |
| `schedule_prompt` and `update_schedule` are matched by the schedule branch before `extraNames` | `translate.ts:58-66` | They keep showing name or id, as live. |
| The twenty operator tool names on Codex and Copilot | `src/main/operators/providers/tools.ts:30-83` (`grep -o "name: '[a-z_]*'"`): save_note, rename_note, read_note, list_notes, remove_note, add_log, list_inbox, read_inbox_item, file_inbox_item, get_operator, list_my_spaces, start_in_space, schedule_prompt, list_schedules, update_schedule, rename_operator, set_instructions, add_space, remove_space, set_always_allow | The literal list of `toolNames.ts`. A separate file keeps `history.ts` free of the memory and reach imports of `tools.ts`. |
| Live passes only the names of the session's own operator (memory tools left out when memory is off) | `tools.ts:118-137` | Replay uses all twenty: a session without an operator never has those tools, so nothing else is hidden. |
| Codex turns every `dynamicToolCall` into `DozerLink` with only tool, link and title, live and in history | `src/main/sessions/codex/translate.ts:175-185` | Codex needs no change. |

## Behaviour

1. `src/main/operators/providers/toolNames.ts`: `export const OPERATOR_TOOL_NAMES: readonly string[]` with the twenty names of the table, in that order. It imports nothing.
2. `src/main/sessions/copilot/history.ts`, `historyEvents`: the `default` branch calls
   `translateCopilotEvent(event, { model: ctx.model, now: () => at, extraNames: OPERATOR_TOOL_NAMES })`. Nothing else changes. This applies to every replayed
   Copilot session (reopen at `runner.ts:901` and Archive at `copilotReplay.ts:120`), also when the operator was removed since (P1).
3. A replayed operator tool call then reads exactly as live: name `DozerLink`, input `{ tool }`, or for `start_in_space` `{ tool, title, space }` cut to 300
   characters each. `schedule_prompt` and `update_schedule` keep the schedule branch (name, id).

## Interfaces

```ts
// src/main/operators/providers/toolNames.ts
export const OPERATOR_TOOL_NAMES: readonly string[]
```

No change to `src/shared/contracts.ts`.

## Decisions

P1-P3 = decisions 2562-2564 (waldo, 2026-12-23).

Followed: 2446 (same tools by the same names on Codex and Copilot), 2450 (Copilot reads memory files without a card; untouched).

- P1: A replayed Copilot conversation (reopen and Archive) hides operator tool arguments exactly as live, by the fixed list of the twenty names. (waldo, 2026-12-23)
- P2: The changelog line below, separate from slice 221's line but written by slice 221, so the two slices share no file and run in parallel. (waldo, 2026-12-23)
- P3: Its own slice, split from 221, so the two run in parallel. (waldo, 2026-12-23)

## Tests (Red first)

- `tests/copilotHistoryOperatorTools.test.ts`: `OPERATOR_TOOL_NAMES` equals `operatorToolTable.map((r) => r.name)` (import from `src/main/operators/providers/tools.ts`).
- same file: `historyEvents([{ type: 'tool.execution_start', data: { toolCallId: 't1', toolName: 'save_note', arguments: { title: 'Plan', text: 'secret body' } } }], { model: null })` gives one `assistant_message` whose block is `{ type: 'tool_use', id: 't1', name: 'DozerLink', input: { tool: 'save_note' } }`, and `JSON.stringify` of the result does not contain `secret body`.
- same file: `set_instructions` with `arguments: { instructions: 'long text' }` gives `input: { tool: 'set_instructions' }`.
- same file: `start_in_space` with `{ space: 'repo', title: 'Fix', prompt: 'do the thing' }` gives `input: { tool: 'start_in_space', title: 'Fix', space: 'repo' }`, no `do the thing`.
- same file: a non-operator tool `toolName: 'view', arguments: { path: '/x' }` still gives `name: 'view', input: { path: '/x' }`.
- same file: `historyEvents(..., { model: null, maxEvents: Infinity })` (the Archive call shape) hides `save_note` arguments the same way.
- **Mutation:** drop `extraNames: OPERATOR_TOOL_NAMES` from `history.ts`: the `save_note` test fails (the input holds `title` and `text`).

## Smoke

```
DOZER_HOME=$(mktemp -d) DOZER_FAKE_SDK=1 DOZER_FAKE_COPILOT=1 SMOKE_KEEP=1 scripts/smoke.sh 9333
```

Check the yellow TEST COPY banner. Add a `Test-Copilot` account (fake login) and a profile on it, make an operator on that profile, send
`call-tool save_note {"title":"T","text":"body"}` in its conversation (`src/main/copilot/devFakeCopilot.ts:123`), restart with `SMOKE_RESTART=<pid>` on the same
home, reopen the conversation: the tool card shows `save_note` and not `body`. Stop only the smoke's own pid.

## User guide and changelog

No guide page changes. The line `- A reopened or archived Copilot operator conversation hides note texts and prompts in its tool calls again.` goes under `## Unreleased`
in `CHANGELOG.md`, written by slice 221 (P2); this slice does not edit `CHANGELOG.md`. Its reviewer checks that the line is there once both have landed.

## Files

Owns `src/main/operators/providers/toolNames.ts`, `tests/copilotHistoryOperatorTools.test.ts`; edits `src/main/sessions/copilot/history.ts` (one import, one
argument). Shared files: one row in `docs/slices/STATUS.md`, one in `docs/slices/README.md`.

## Done when

README rules, the `STATUS.md` row `done`, `npm test`, `npm run typecheck` and the smoke pass, the review by `dozer-reviewer` returns LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
