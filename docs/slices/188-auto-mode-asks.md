---
slice: 188
title: Auto mode without its safety check asks
depends: 186c
notWith: 186d
owns.188: scripts/probe-auto-unchecked.ts, tests/sessionsAutoUnchecked.test.ts
edits.188: src/main/sessions/manager.ts, src/main/setups/argv.ts, docs/user/local-models.md, CHANGELOG.md, docs/SDK-FACTS.md
---

# Slice 188: Auto mode without its safety check asks

`queued`, released by waldo 2026-12-17. Depends on: 186c (done). Never beside 186d (same lines of `manager.ts`, `local-models.md`).
Decisions: 13, 21, 80, 85, 114, 2068; 2127-2131 (P1-P5 below, P<n> = decision 2126+n). Owns: see the frontmatter.

## Goal

In permission mode **Auto**, an action that Claude Code cannot safety-check becomes a normal permission card instead of a refusal that ends the turn with an error. Today this hits every Local model account: the check does not run on such a server, so Auto refuses every script.

Out of scope: the mode menu and its hints, schedule validation, the Windows terminal of a local session, the built-in browser in local chats, Codex and Copilot sessions, and the text or buttons of the permission card.

## Verified against the code (2026-12-17, commit ce7cd6d)

"Scratch probe" is a throwaway probe the spec session ran on the bundled `claude` 2.1.349 (SDK 0.3.349) with `localEndpointEnv(...)`, `scripts/probe-model-mock.ts` on 127.0.0.1, a scratch HOME and config dir, and the stub `security`. Step 1 of this slice turns it into a committed probe.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| waldo saw it live: in Auto, `Bash` on `qwen3.8:27b-mlx` was refused and the turn failed with `[auto_mode_unchecked]`; in Ask the same call gave a normal card | M2 of slice 186, 2026-12-17 | The bug to fix |
| The SDK option `askWhenAutoModeCannotCheck` sends such a call to `canUseTool` with `autoModeUnchecked: true` instead of refusing it. "Set it only if a person answers". Calls stay refused when the check fails or times out, and under auto mode deny rules | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:2020-2027`, `:322-326` | One option solves it |
| Without the option, command `sh proof.sh` in `auto`: no `canUseTool` call, the script did not run, tool result starts with `Auto mode is unavailable: its safety check does not run for this session, so Bash was not run.`, result `success` with `is_error: true` and `permission_denials[0].auto_mode_unchecked = 'no_check_in_session'` | Scratch probe, case 1 | The mock reproduces M2 exactly |
| With the option and an allow: `canUseTool('Bash')` with `autoModeUnchecked: true`, `decisionReason` `Auto mode can't check actions in this session, so this one needs your approval`, `defaultToNo: true`, `suppressAlwaysAllowRule: true`, no suggestions; the script ran; `is_error: false` | Scratch probe, case 2 | The card explains itself |
| With the option and a deny: the script did not run; `is_error: false`; the denial carries no `auto_mode_unchecked` | Scratch probe, case 3 | A deny no longer fails the turn |
| A mode switched to `auto` after the start (`setPermissionMode`) behaves the same when the option was set at the start | Scratch probe, case 6 | Set it whatever the start mode is |
| In `default` the option changes nothing: a normal card without `autoModeUnchecked` | Scratch probe, case 5 | Safe to set always |
| In `auto` with the option, `echo PROOF` (read only) and `touch proof.txt && echo PROOF` (a write in the project folder) ran without a card | Scratch probe, case 7 and an earlier run | Auto still asks less than Ask |
| Every Claude Code session, chat and scheduled run is launched from one `options` object; `forwardSubagentText: true` is set there without a condition | `src/main/sessions/manager.ts:2515-2559`, `:2520` | The one place to add the option |
| `canUseTool` always ends at a person (`broker.ask`) or at an explicit allow: Claunes' own link, guide and Assistant tools, and tools the user granted | `src/main/sessions/manager.ts:2532-2551` | The SDK's condition "only if a person answers" holds |
| `manager.ts:1251`, `src/main/usage/usageRun.ts:106` and `src/main/overview/titles.ts:106` also start the SDK | `grep -rn "sdk.start(" src/main` | Not changed: they have no card for a user |
| The option travels in the initialize request, not as an argument | `sdk.mjs`: `askWhenAutoModeCannotCheck:this.initConfig?.askWhenAutoModeCannotCheck`; `sdk.d.ts:5298-5301` | It belongs in `NON_ARGV_KEYS` |
| `argvExposure()` throws for an option nobody classified | `src/main/setups/argv.ts:50-64`, `:73-76` | `argv.ts` must change together with `manager.ts` |
| The card shows `decisionReason` as a note; `Allow for this session` shows only with `offersSession`, which needs a session suggestion or a connector tool | `src/renderer/src/chat/PermissionCard.tsx:72`, `:83`; `src/main/sessions/permissions.ts:75` | `Bash` shows `Allow once` and `Deny` only; no renderer change |
| A connector tool granted for the session or the account is allowed before the broker, in every mode | `src/main/sessions/manager.ts:2546-2549` | P3 needs no code |
| A scheduled run already waits on a card in mode `default`; a slot during the wait is skipped as `Previous run still busy` | `docs/slices/88-scheduled-prompts.md:174`, `docs/user/schedules.md` | P2 needs no code |
| SDK-FACTS says "Claunes sets neither" and "observed nowhere yet" | `docs/SDK-FACTS.md:881`, `:884` | Both lines get a correction |

Not verified: a Claude account whose check is unavailable. Nobody has seen one; there the slice rests on the SDK's own text. With a check that runs, the SDK text gives the option no effect.

## Behaviour

### Step 1: the probe

1. Create `scripts/probe-auto-unchecked.ts`, built like `scripts/probe-bash-permissions.ts`: the same refusals (HOME and `CLAUDE_CONFIG_DIR` set on the command to `<scratch>/home` and `<scratch>/account`, the stub `security` first on PATH, not on Windows), the same `hardenedEnv`, and `checkFixtureRoot`, `makeFixture`, `check`, `exitCode`, `printStub`, `scrub` of `probe-panel-common.ts`. Differences: the env is `{ ...hardenedEnv, ...localEndpointEnv({ baseUrl: mock.url, model: 'qwen3.8:27b-mlx', token: 'ollama', contextWindow: 65536 }) }` without `ANTHROPIC_API_KEY`, and `model: 'qwen3.8:27b-mlx'`.
2. Each case writes `proof.sh` (`echo x > proof.txt; echo PROOF`) in the scratch working folder, removes `proof.txt`, and starts a fresh mock with command `sh proof.sh`. "Ran" = `proof.txt` exists afterwards.

| Case | Mode | Option | Answer | Expected |
|---|---|---|---|---|
| A | `auto` | absent | allow | no `canUseTool` call; not ran; `is_error: true`; `auto_mode_unchecked` = `no_check_in_session` |
| B | `auto` | `true` | allow | one `Bash` call with `autoModeUnchecked: true` and no suggestions; ran; `is_error: false` |
| C | `auto` | `true` | deny | one call; not ran; `is_error: false` |
| D | `default`, then `setPermissionMode('auto')` before the first message | `true` | allow | as B |
| E | `default` | `true` | allow | one call without `autoModeUnchecked`; ran; `is_error: false` |
| F | `auto`, command `echo PROOF` | `true` | allow | no call; the mock's tool result holds `PROOF`; `is_error: false` |

3. `--mutate-b` runs case B without the option: the checks of B must then fail and the probe exits 1.
4. If A to E do not all hold, stop and report the slice as blocked. If only F differs, record what happened and go on.
5. `docs/SDK-FACTS.md`: add the section `## Auto mode without its safety check (slice 188)` at the end, with the date, the versions, the table of observed results and the command. In line 881 replace `Claunes sets neither` with `Claunes sets the first since slice 183b and the second since slice 188`. In line 884 replace `observed nowhere yet` with `observed on a Local model account, 2026-12-17; since slice 188 such an action asks on a card instead`.

### Step 2: the option

6. In `src/main/sessions/manager.ts`, in the `options` object of the session launch, directly after `forwardSubagentText`, add `askWhenAutoModeCannotCheck: true`. No condition: not on the account, the mode, the kind of session or the schedule (P1, P2).
7. In `src/main/setups/argv.ts` add `'askWhenAutoModeCannotCheck'` to `NON_ARGV_KEYS`, directly after `'promptSuggestions'`, with the comment `// slice 188: sent in the initialize request (initConfig), never as an argument`.
8. Nothing else in `canUseTool` changes. A connector tool with a session or account grant stays allowed without a card, also when `autoModeUnchecked` is true (P3). Nothing reads `autoModeUnchecked`.

## Interfaces

```ts
// src/main/sessions/manager.ts, in the launch options
askWhenAutoModeCannotCheck: true, // slice 188: what Auto cannot check becomes a card; initialize request, not argv

// scripts/probe-auto-unchecked.ts
// HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/auto-unchecked.mjs "$S" [--mutate-b]
```

No change to `src/shared/contracts.ts`.

## Decisions

- **P1** Scope: the option is set for every Claude Code session, not only for Local model accounts. On a Claude account nothing changes while its check runs; if the check is ever unavailable there, the user gets a card instead of a failed turn. Amends 2068 on that point.
- **P2** Schedules: a scheduled run in Auto waits on the card like a run in `default` does, and shows in **Needs me**. Auto is not refused or hidden for schedules.
- **P3** Grants: a connector tool the user allowed for the session or always on the account runs without a card in Auto too, also when the check cannot run. Both buttons stay on such a card, as in Ask.
- **P4** Explanation: a line under Limits in the guide page on local models and a changelog line. No change to the mode menu.
- **P5** Cut: one part, with the committed probe as its first step.

## Tests (Red first)

New file `tests/sessionsAutoUnchecked.test.ts`, with `createHarness`, `makeAccount`, `makeProfile` and `flush` from `tests/fakes/sessionsHarness.ts`. `REASON` = `Auto mode can't check actions in this session, so this one needs your approval`. An unchecked call is a direct `run.options.canUseTool(tool, input, { signal, toolUseID, autoModeUnchecked: true, decisionReason: REASON })`, in the pattern of `ask()` in `tests/toolGrantsManager.test.ts:19-26`.

- T1: start a session with `permissionMode: 'auto'`; `run.options.askWhenAutoModeCannotCheck` is `true`.
- T2: start a session with `permissionMode: 'default'`; the option is `true` (the mode can change later).
- T3: a stored session that is resumed (pattern `tests/sessionsForwardText.test.ts:34-42`); the option is `true`.
- T4: `manager.startScheduledRun(schedule, null, slot)` with a `ScheduleRecord` in mode `auto` (pattern `tests/linkedSessionsManager.test.ts:246`, `:375`); the option is `true` and `run.options.permissionMode` is `auto`.
- T5: `argvExposure(run.options)` of T1 does not throw, and no argument contains `auto-mode` or `automode` (compared in lower case).
- T6: an unchecked `Bash` call; one waiting request with `decisionReason` = `REASON` and no `offersSession` or `alwaysOn`; answer `allow_once`; the call resolves to exactly `{ behavior: 'allow', updatedInput: input }`.
- T7: an unchecked `Bash` call answered with `{ kind: 'deny' }`; it resolves to `{ behavior: 'deny', message: 'Denied by the user' }`.
- T8: an unchecked call of `mcp__x__search` answered with `allow_session`; a second unchecked call of the same tool resolves to allow and there is still one request.

T1 to T4 are red before step 2. T5 is red with only `manager.ts` changed. T6 to T8 guard P3 and the card and may pass from the start; say so in the report.

**Mutation:** remove the `askWhenAutoModeCannotCheck` line from `manager.ts`; T1 must fail.

## Smoke

The fake SDK has no safety check, so the real proof is the probe. The smoke shows that a session in Auto still starts and answers a card.

1. `node_modules/.bin/rolldown scripts/probe-auto-unchecked.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/auto-unchecked.mjs`, then `S=$(mktemp -d /tmp/claunes-auto.XXXXXX); HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/auto-unchecked.mjs "$S"`: every line PASS, exit 0. Again with `--mutate-b` and a new `S`: B fails, exit 1.
2. Launch a test copy per the `claunes-slice` skill: `scripts/smoke.sh` with a scratch `CLAUNES_HOME` set on the command itself, the fake SDK and a `Test-*` profile. Restart with `SMOKE_RESTART=<pid>`.
3. Start a session, pick **Auto** in the mode menu, send `permission`: a card for `Bash` appears; press **Allow once**; the reply is `Listed 3 entries (fake output, nothing was run).`

Manual steps for waldo, after the landing, in a new app copy: on the account `qwen3.8:27b-mlx @ waldomacmini2`, in **Auto**, ask for a command that runs a script. A card appears with the text of `REASON`; **Allow once** runs it and the turn ends without an error.

## User guide and changelog

`docs/user/local-models.md`, under Limits, after the line about generated titles:

`- **Auto** has no safety check on a local server. What Claude Code cannot allow by itself, such as running a script, asks you on a card. A scheduled run in Auto waits for that card in **Needs me**.`

`CHANGELOG.md`, under `## Unreleased`, after the Local model line:

`- In Auto mode, an action that cannot be safety-checked, such as running a script on a Local model account, now asks you on a card instead of being refused.`

## Files

- Owns: `scripts/probe-auto-unchecked.ts`, `tests/sessionsAutoUnchecked.test.ts`.
- Edits: `src/main/sessions/manager.ts` (one line), `src/main/setups/argv.ts` (one line), `docs/user/local-models.md` (one line), `CHANGELOG.md` (one line), `docs/SDK-FACTS.md` (rule 5).
- Shared: the `188` row of `docs/slices/STATUS.md` and of `docs/slices/README.md`.

## Done when

The README rules hold, the probe passes, T1 to T8 pass and the mutation was seen to fail, `npm test`, `npm run typecheck` and `npm run build` pass, the smoke was done, the `STATUS.md` row is updated, `claunes-reviewer` says LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
