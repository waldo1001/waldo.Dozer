---
slice: 207
title: Model families that follow new versions
parts: 207a, 207b, 207c
owns.207a: .github/workflows/agents-bump.yml, tests/agentsBumpWorkflow.test.ts
edits.207a: docs/ci-runner.md
owns.207b: scripts/probe-models.ts
edits.207b: docs/SDK-FACTS.md
owns.207c: src/shared/models.ts, src/renderer/src/chat/pickers/models.ts, tests/pickersModels.test.ts
edits.207c: src/shared/contracts.ts, tests/pickersModels.manager.test.ts, tests/chatManager.test.ts, docs/user/sessions.md, docs/user/profiles.md, CHANGELOG.md
---

# Slice 207: Model families that follow new versions

`queued`. Depends on: nothing for 207a; 207b needs `scripts/probe-models.ts` of slice 206a on main (rule 4). Decisions: 13, 80, 114, 444, 2299-2308
(slice 206), slice 86 P4 (superseded by P8 here), 2309-2319. Owns: see the frontmatter.

## Goal

waldo wants to pick a model family as a default, not a version: "Opus" should mean the newest Opus, and Dozer should get a new model without waiting a week.
Claude Code already resolves the aliases `opus`, `sonnet`, `haiku` and `fable` to the newest version it knows, but Dozer's menu labels an alias row as a version
("Opus 5.5"), and its fallback list stores full ids (`claude-opus-5-5`), which pin a version. This slice:
- 207a: runs the agents bump bot every weekday instead of every Monday;
- 207b: lets waldo read the model rows of a signed-in Test-* account with the no-login probe of slice 206a (M1), so 207c builds on observed rows;
- 207c: labels alias rows as `Opus (latest, now 5.6)`, marks fixed versions `(fixed)`, and makes the fallback list aliases.
Out of scope: rewriting stored defaults or session models (P3), Codex, Copilot and Local model lists (unchanged), the effort menu, the Haiku/Fable cost.

## Verified against the code (2026-12-22, commit f978e56)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The menu is one component, `ModelPicker`, used by the session header, the chat header and the profile form | `src/renderer/src/chat/pickers/ModelPicker.tsx:21-45`; `src/renderer/src/overview/SessionView.tsx:250-253`; `src/renderer/src/profiles/ProfileForm.tsx:387` | One change in `modelOptions`/`selectedModelValue` covers every menu |
| `modelOptions` puts Default first (hint "Claude Code's own default model"), then each row with its `displayName`, then an unknown current value as `<value> (current)` | `src/renderer/src/chat/pickers/models.ts:26-32` | 207c changes labels, order and the hint |
| `findRow` matches the stored value, else a row whose `resolvedModel` equals it (a stored `claude-opus-5-5` shows as the `opus` row) | `src/renderer/src/chat/pickers/models.ts:11-14` | With follow rows, that would show a pinned id as "latest"; 207c drops the `resolvedModel` match for follow rows (rule 12) |
| Claude lists come only from `modelListFromSdk` (SDK rows) or `fallbackModelList()`; Codex, Copilot and Local lists are built elsewhere | `src/shared/models.ts:13-38`; `src/main/sessions/manager.ts:400-403,1141-1171`; `src/main/sessions/codex/models.ts:29`; `src/main/sessions/copilot/models.ts:87` | The marks are set in `src/shared/models.ts` only, so other providers never get them |
| The fallback list is `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, with no `resolvedModel` | `src/shared/models.ts:6-10`; `tests/pickersModels.test.ts:9` | 207c: `opus`, `sonnet`, `haiku` (P5) |
| `ModelChoice` and `ModelList` are in `contracts.ts`, add-only | `src/shared/contracts.ts:418-440`; `CLAUDE.md` (shared types add-only) | Two optional fields are added (Interfaces) |
| Logged out, the rows are `default`, `opus`, `fable`, `sonnet`, `haiku`, each with `resolvedModel`; signed in, "read from the cached catalog and the CLI's row builder, not from a live query": the newest of a family has its alias as `value`, older ones their full id, named "Opus 5.5" | `docs/SDK-FACTS.md:344-351` | Not observed signed in: 207b/M1 observe it, 207c stops if the rows break rule 10 |
| Profile defaults and session models are stored as the picked string; nothing rewrites them | `src/main/sessions/manager.ts:559`; `src/renderer/src/profiles/ProfileForm.tsx:391-394` | Stored full ids stay (P3); the menu shows them as fixed |
| The bump bot runs on cron `0 5 * * 1` (slice 86 P4), pinned by a test; `detect` skips a provider whose version already has a PR | `.github/workflows/agents-bump.yml:12-14,48-54`; `tests/agentsBumpWorkflow.test.ts:27`; `docs/ci-runner.md:96,116` | 207a: `0 5 * * 1-5`; a daily run opens no duplicate PR |
| Slice 206a creates `scripts/probe-models.ts` with a scratch `HOME` and `CLAUDE_CONFIG_DIR` that it wipes (`rmSync` of the scratch root, as `probe-argv-secrets.ts`) | `docs/slices/206-claude-sdk-0355.md`, rule 4; `scripts/probe-argv-secrets.ts:38-42` | 207b adds a mode that never wipes or writes the given dir |

## Behaviour

**207a: the bump cadence** (no dependency)

1. `.github/workflows/agents-bump.yml`: `- cron: '0 5 * * 1'` becomes `- cron: '0 5 * * 1-5'`. The comment above it becomes
   `# Monday to Friday 05:00 UTC: 06:00 Brussels in winter, 07:00 in summer (slice 207, P8; was Monday only, slice 86 P4).`
   Line 3 of the header: `once a week` becomes `every weekday`. Nothing else in the workflow changes.
2. `tests/agentsBumpWorkflow.test.ts`: the test title becomes `runs on a weekday schedule (Monday to Friday 05:00 UTC) and can be dispatched with a dry_run input`
   and the assertion `expect(bump).toContain("- cron: '0 5 * * 1-5'")`.
3. `docs/ci-runner.md:96`: `every Monday at 05:00 UTC` becomes `every weekday (Monday to Friday) at 05:00 UTC`; `:116`: `every Monday` becomes `every day`.

**207b: the signed-in mode of the model probe** (after 207a)

4. First check: `git show origin/main:scripts/probe-models.ts` must succeed. If it does not, stop as `blocked (207b: waits for 206a)` without a change.
5. `scripts/probe-models.ts` gets a flag `--config-dir <dir>`. With it:
   - the probe uses `<dir>` as `CLAUDE_CONFIG_DIR`, passed as `path.resolve(<dir>)` (absolute, symlinks not followed: the keychain item is named from sha256 of that string), and never removes,
     creates or writes anything in it (no `rmSync`, `mkdirSync` or `writeFileSync` on a path inside it); its own scratch folder (the positional argument) still holds `cwd` and `TMPDIR`
     and is still wiped as before. The CLI runs with the REAL `HOME` (`os.userInfo().homedir`) plus `USER` and `LOGNAME` of the process, as a Dozer session does (P12; amended 2026-12-22,
     after the review): under a scratch `HOME` the CLI finds no default keychain (`docs/SDK-FACTS.md`, "Account extensions"), so the signed-in account's item would not be found and M1 would
     print `signed-in: no`. `CLAUDE_CONFIG_DIR` still points at `<dir>`, so the real `~/.claude` is never used. Without the flag `HOME` stays in the scratch folder;
   - it refuses (message `refusing <dir>: it is or overlaps <real path>`, exit 2) when `<dir>` resolves to, is inside, or contains `~/.claude`, `~/.dozer`, `~/.claunes` or `~/.clauth`
     (real home, `os.homedir()`), and when `<dir>` does not exist;
   - the stub `security` is left out (P11): the CLI runs the real `security` and reads that account's own keychain item, as a session of that account does. Only with `--config-dir`; without it the
     stub stays and is required as in 206a. The probe never calls `security` itself and never prints anything but the rows (no token, no keychain output). The header says so.
   - output and exit codes as in 206a rule 4, plus one last line `signed-in: <yes|no>`: `yes` when any row's `value` starts with `claude-` or any `displayName` has a digit (a catalog row), else `no`.
   Without the flag the probe behaves exactly as in 206a.
6. The file header gets the M1 steps (rule 7) word for word.
7. **M1, by waldo** (after 207b lands, before 207c can start):
   1. `scripts/build-app-copy.sh --adhoc`; start it with `scripts/smoke.sh` and a scratch `DOZER_HOME` set on the command (the yellow test copy banner must show);
   2. in it, add a Claude account named `Test-Models` with a Claude subscription login, and note its account id from Settings > Accounts;
   3. quit the test copy; run
      `node out/probe/models.mjs /tmp/probe-models-m1 --config-dir <scratch DOZER_HOME>/accounts/<account id>/claude`
      (`<scratch DOZER_HOME>` written exactly as in step 1, the same string: the login is keyed to that string, and `/var/...` is not `/private/var/...`)
   4. paste the whole output in waldo's session, which commits it to `docs/SDK-FACTS.md` as `## Signed-in model rows (slice 207 M1, <date>)`, with the CLI version.
   If the output says `signed-in: no`, the session records that and asks waldo; 207c stays blocked.

**207c: the menu** (after 207b, and only with the M1 section on main)

8. First check: `docs/SDK-FACTS.md` on `origin/main` has a heading starting `## Signed-in model rows (slice 207 M1`. If not, stop as `blocked (207c: waits for M1)`.
   Then check every row in it against rule 10; a row that is neither a follow row nor a fixed row as rule 10 defines them, or an alias row whose `displayName` does
   not match `/^(.+?)(?: \d+(?:\.\d+)*)?$/` with a non-empty family: stop as `blocked (207c: row <value> does not fit rule 10)`.
9. `src/shared/models.ts`:
   - `FALLBACK_MODELS` becomes, in this order:
     `{ value: 'opus', displayName: 'Opus', description: 'Most capable, slowest, most expensive', follows: true }`,
     `{ value: 'sonnet', displayName: 'Sonnet', description: 'Balanced for everyday work', follows: true }`,
     `{ value: 'haiku', displayName: 'Haiku', description: 'Fastest and cheapest', follows: true }`;
     `fallbackModelList()` also sets `families: true` on the list.
   - `modelListFromSdk` sets `follows: true` on every row whose `value` does not start with `claude-`, and `families: true` on the list (also on its fallback result).
     `FALLBACK_NOTE` does not change.
10. Terms: in a list with `families: true`, a **follow row** has `follows: true`; a **fixed row** is any other row. A list without `families` (Codex, Copilot, Local) is
    shown exactly as today.
11. `src/renderer/src/chat/pickers/models.ts`, new exported function `modelEntryLabel(model: ModelChoice, families: boolean): string`:
    - follow row: `family` = `displayName` with a trailing ` <digits and dots>` removed; `version` = from `resolvedModel` matching `/^claude-[a-z]+-(\d+)(?:-(\d+))?(?:-\d{8})?$/`
      as `<1>` or `<1>.<2>`. Label `<family> (latest, now <version>)`, or `<family> (latest)` when there is no `resolvedModel` or it does not match.
      Examples: `{ value: 'opus', displayName: 'Opus 5.6', resolvedModel: 'claude-opus-5-6' }` -> `Opus (latest, now 5.6)`; the fallback `opus` row -> `Opus (latest)`.
    - fixed row in a families list: `<displayName> (fixed)`, e.g. `Opus 5.5 (fixed)`.
    - not a families list: `displayName`, plus ` · <costWord>` when set (today's rule).
12. `modelOptions(list, current, defaultHint, hideDefault)`:
    - the default `defaultHint` becomes `"Claude Code's own default model; follows new versions"`; the Codex and Copilot hints passed by callers do not change;
    - in a families list the order is: Default, the follow rows in SDK order, then the fixed rows in SDK order; labels from rule 11;
    - a `current` value matches a row only by exact `value` in a families list (no `resolvedModel` match). A `current` full id with no exact row gets the entry
      `{ value: current, label: '<Family> <version> (fixed)', hint: 'A fixed version' }` when it matches `/^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-\d{8})?$/`
      (family capitalised: `claude-opus-5-6` -> `Opus 5.6 (fixed)`), else `<current> (current)` with hint `Not in the list of models` as today. It is listed last.
    - a list without `families`: today's behaviour, including the `resolvedModel` match.
13. `selectedModelValue` and `modelLabel` follow rule 12: in a families list only an exact `value` match counts; `modelLabel` returns the rule 11 or rule 12 label.
14. Nothing rewrites a stored profile default, session model, chat model or schedule model (P3).
15. Guide and changelog: see the section below.

## Interfaces

`src/shared/contracts.ts` (add-only):
- `ModelChoice.follows?: boolean`: "Slice 207: a Claude alias row (`opus`, `sonnet`, ...) that Claude Code resolves to the newest version of its family."
- `ModelList.families?: boolean`: "Slice 207: a Claude list, whose rows are follow rows or fixed versions."

`src/renderer/src/chat/pickers/models.ts`: `export function modelEntryLabel(model: ModelChoice, families: boolean): string` (rule 11).

```
node out/probe/models.mjs <scratch> --config-dir <account config dir>    # 207b; refuses real homes (exit 2)
```

## Decisions

Followed: 13 (per-profile default model), 80, 114 (stub `security`; P11 makes one exception), 444 (the Mac Mini runner), slice 206's 2299-2308.

Asked of waldo on 2026-12-22; P<n> is decision 2308 + n (2309-2319):

- P1 Label of an alias row: `<Family> (latest, now <version>)`, e.g. `Opus (latest, now 5.6)`.
- P2 Fixed versions stay in the menu after the family rows, each marked `(fixed)`.
- P3 Stored full ids (profile defaults, sessions, chats, schedules) are not rewritten; the menu shows them as fixed.
- P4 The signed-in row shape is observed before the menu is built: 207b adds `--config-dir`, waldo runs it on a Test-* account (M1), the session commits the output, 207c waits for it.
- P5 The fallback list: `opus`, `sonnet`, `haiku` (no Fable).
- P6 The Default hint: "Claude Code's own default model; follows new versions".
- P7 Parts: 207a cadence (no dependency), 207b probe flag, 207c menu.
- P8 The bump bot runs Monday to Friday at 05:00 UTC (supersedes slice 86 P4).
- P9 Changelog: the line of the section below.
- P10 Guide: `docs/user/sessions.md` step 5 and one bullet in `docs/user/profiles.md`.
- P11 Keychain in M1: with `--config-dir` the probe runs without the stub `security`, so the CLI reads the Test account's own keychain item (an exception to decision 114 for this flag only; the refusal list keeps every real home out).
- P12 Home in M1 (waldo, 2026-12-22, after the review of 207b): with `--config-dir` the probe runs the CLI with the real `HOME` (and `USER`, `LOGNAME`) as a Dozer session does, because under a scratch `HOME` the CLI finds no default keychain and the signed-in account's own item would not be found, so M1 would print `signed-in: no`. `CLAUDE_CONFIG_DIR` still points at `<dir>`; the real `~/.claude` is never used and the refusal list stays. Decision 2374.

## Tests (Red first)

207a:
- `tests/agentsBumpWorkflow.test.ts` > "runs on a weekday schedule (Monday to Friday 05:00 UTC) and can be dispatched with a dry_run input": Red on today's workflow, Green after rule 1.
- **Mutation (207a):** cron `0 5 * * 1-6`: the test fails. Restore.

207b (the probe is the test):
- `--config-dir ~/.claude` (resolved): prints `refusing`, exit 2, and `ls -la` of `~/.claude` before and after is the same.
- `--config-dir /nonexistent`: prints `refusing`, exit 2.
- `--config-dir <scratch>/acct` (an empty scratch dir, logged out): exit 0, `signed-in: no`, and `find <scratch>/acct -newer <marker>` lists no file written by the probe itself (files the CLI writes are listed in the PR, not failed).
- without `--config-dir` and without the stub on PATH: the probe still refuses to start (206a's rule holds).
- **Mutation (207b):** remove the `~/.claude` entry from the refusal list: the first test above no longer prints `refusing`. Restore.

207c, in `tests/pickersModels.test.ts`:
- fallback: `FALLBACK_MODELS.map(m => m.value)` is `['opus', 'sonnet', 'haiku']`, every row `follows: true`, `fallbackModelList().families` is `true`.
- `modelListFromSdk([{opus, resolvedModel claude-opus-5-6, 'Opus 5.6'}, {claude-opus-5-5, 'Opus 5.5'}])`: row 0 `follows: true`, row 1 no `follows`, list `families: true`.
- `modelEntryLabel` of the opus row above: `Opus (latest, now 5.6)`; of `{ value: 'opus', displayName: 'Opus' }` with `follows`: `Opus (latest)`; of the 5.5 row: `Opus 5.5 (fixed)`.
- `modelOptions` on a families list with rows (in this SDK order) `claude-opus-5-5`, `opus`, `sonnet`: labels `Default`, `Opus (latest, now 5.6)`, `Sonnet (latest, now 5.6)`, `Opus 5.5 (fixed)`.
- `modelOptions(list, 'claude-opus-5-6')` where `opus` resolves to `claude-opus-5-6` and no row has that value: last entry `{ value: 'claude-opus-5-6', label: 'Opus 5.6 (fixed)' }`; `selectedModelValue` returns `'claude-opus-5-6'`.
- `modelOptions(list, 'my-model')` on a families list: last entry `my-model (current)`.
- the Default entry's hint is "Claude Code's own default model; follows new versions"; with the Codex hint passed it is the Codex hint.
- a Copilot list (no `families`, a `costWord`): labels unchanged (`Name · low`), and a stored id matched by `resolvedModel` still selects that row.
- the existing tests whose fallback ids or labels change are updated to the new values; `tests/pickersModels.manager.test.ts` and `tests/chatManager.test.ts` only where they name the fallback ids.
- **Mutation (207c):** in rule 12, keep the `resolvedModel` match for families lists: the `claude-opus-5-6` test fails (it shows the opus row as selected). Restore.

## Smoke

207a: `npm test -- tests/agentsBumpWorkflow.test.ts`; no workflow run.
207b: the tests only in scratch folders under the temp dir; never a real account dir. The refusal and no-write tests run without a login. M1 is waldo's, on a test copy with a scratch `DOZER_HOME`.
207c: `npm test`, `npm run typecheck`, `npm run build`; a test copy (`scripts/build-app-copy.sh --adhoc`, `scripts/smoke.sh`, scratch `DOZER_HOME` on the command, `DOZER_FAKE_SDK=1`):
the profile form of a `Test-*` profile on a Claude account with no session run yet shows `Default`, `Opus (latest)`, `Sonnet (latest)`, `Haiku (latest)`. (The fake SDK's
own rows `fake-*` are follow rows by rule 9 and show as `Fake Large (latest)`: expected in fake mode.)

Manual step for waldo (M2, after 207c lands): on the test copy with the `Test-Models` account, after one session ran: the menu shows `Opus (latest, now 5.6)` (with slice 206 landed), fixed versions marked `(fixed)`, and a profile set to `Opus (latest...)` stores `opus`.

## User guide and changelog

- `docs/user/sessions.md`, step 5: `the model (**Default** plus the models of the account)` becomes
  `the model (**Default**, each model family as **latest**, for example Opus (latest, now 5.6), and fixed versions marked (fixed))`.
- `docs/user/profiles.md`: one bullet after the line about the settings list (line 19):
  `   - Pick a model family (latest) as the **Default model** to follow new versions; a version marked (fixed) stays on that version.`
- `CHANGELOG.md` under `## Unreleased`:
  `- The model menu shows each model family as "latest", for example Opus (latest, now 5.6): pick it and Dozer follows new versions by itself. A version you pick by its number is marked (fixed) and stays.`
- 207a and 207b: nothing visible to the user.

## Files

207a owns `.github/workflows/agents-bump.yml` (cron, two comments) and `tests/agentsBumpWorkflow.test.ts` (one test); edits two lines of `docs/ci-runner.md`.
207b owns `scripts/probe-models.ts` (created by 206a); edits nothing else (the M1 section of `docs/SDK-FACTS.md` is committed by waldo's session).
207c owns `src/shared/models.ts`, `src/renderer/src/chat/pickers/models.ts`, `tests/pickersModels.test.ts`; edits `src/shared/contracts.ts` (two optional fields),
`tests/pickersModels.manager.test.ts` and `tests/chatManager.test.ts` (fallback ids only), `docs/user/sessions.md`, `docs/user/profiles.md`, `CHANGELOG.md`.
Each part edits its own `STATUS.md` row and its line in `docs/DEVELOPMENT.md`.

## Done when

207a: the test green, the mutation shown, landed. 207b: the refusal and no-write tests shown, landed; then M1 by waldo and the SDK-FACTS section on main. 207c: tests,
typecheck and build green, the mutation shown, the smoke run, review LAND, landed; M2 by waldo.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
