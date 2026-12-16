---
slice: 184
title: Claude Agent SDK 0.3.349
parts: 184a, 184b, 184c
depends: 183
owns.184a: scripts/probe-bash-permissions.ts, scripts/probe-model-mock.ts
edits.184a: docs/SDK-FACTS.md
owns.184b: tests/sessionsSdk0349.test.ts
edits.184b: package.json, package-lock.json, src/main/sessions/manager.ts, tests/argvSecrets.test.ts, docs/SDK-FACTS.md, docs/user/sessions.md, docs/user/schedules.md, CHANGELOG.md
owns.184c: .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/issue-flow.md, .claude/skills/github-watch/pr-flow.md, .claude/skills/github-watch/posting.md, tests/githubWatchSkillCommands.test.ts
edits.184c: .claude/settings.json
---

# Slice 184: Claude Agent SDK 0.3.349

`queued`. Depends on: 183 (done). Decisions: 80, 114, 980, 2060-2069. Owns: see the frontmatter.

## Goal

Claunes moves from Claude Agent SDK 0.3.346 to 0.3.349 (draft bump PR #104) without surprises: the 0.3.347 permission change for
read-only Bash commands is proven on the real CLI and explained to the user, the GitHub watch no longer writes commands that would
wait for a card nobody answers, prompt suggestions keep coming after every turn, and the facts file covers 0.3.347-0.3.349. Out of
scope: any Claunes-side auto-allow of commands (P2), UI warnings for dontAsk schedules (P5), versions after 0.3.349.

## Verified against the code (2026-12-16, commit d22fbf2)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Claunes pins SDK 0.3.346 (bundled CLI 2.1.346); draft PR #104 bumps to 0.3.349 | `package.json:19`; `gh pr view 104` | 184b moves to exactly 0.3.349; #104 is closed on landing (P1) |
| 0.3.347 (breaking): read-only or `acceptEdits` Bash commands with `$`, brackets, comments, assignments, newlines or non-ASCII letters go to `canUseTool`; `dontAsk` or no callback denies them | SDK CHANGELOG.md 0.3.347 (`gh api repos/anthropics/claude-agent-sdk-typescript/contents/CHANGELOG.md`); `docs/SDK-FACTS.md:916-917` ("Not taken (decision 2068)") | Whether a matching `permissions.allow` rule still skips the card is not recorded: probe P-1 (P7) |
| 0.3.349: sessions with `CLAUDE_CONFIG_DIR` set and `settingSources` without `'user'` refuse messages from another config directory's sessions unless `settings.crossSessionInbound: 'accept'` | SDK CHANGELOG.md 0.3.349 | Claunes sets both (`src/main/setups/options.ts:225`, `settingSources: ['project','local']`); nothing in `src/main` uses `crossSessionInbound` (`grep -rn crossSessionInbound src/main` → nothing). Whether Claunes' own `send_to_session` (claunes-links MCP, a prompt into the target's queue) is affected: probe P-2 |
| 0.3.349: `query()`, `startup()`, `prewarm()` copy the options at start; later changes to those objects are not sent | SDK CHANGELOG.md 0.3.349 | 184a checks whether Claunes mutates an options object after `query()` (grep of the four builders and `manager.ts`); a finding is a stop |
| 0.3.349: fewer prompt suggestions after 8 turns in a row with no user action; `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=true` keeps one after each turn | SDK CHANGELOG.md 0.3.349 | Claunes turns suggestions on at `src/main/sessions/manager.ts:2497` (`promptSuggestions: true` for non-scheduled sessions); 184b adds the env var there (P4) |
| 0.3.347: the SDK ignores a last CLI output line without newline when `spawnClaudeCodeProcess` is custom | SDK CHANGELOG.md 0.3.347 | `spawnClaudeCodeProcess` appears in `src/main` only in the argv classification (`src/main/setups/argv.ts`); the probes set one: 184a checks they end lines with a newline |
| The tripwire pins the version that was read | `tests/argvSecrets.test.ts` (`expect(pkg.version).toBe('0.3.346')`), decision 980 | 184b updates it after 184a's re-read |
| The GitHub watch runs unattended in `default` mode; its skill tells sessions to "use `--json` with `--jq` to select" | `.claude/skills/github-watch/SKILL.md:32`; schedule mode `default` (SKILL.md "Setting the schedule up") | A `--jq '.[0]'` or a quoted argument with spaces can now wait for a card: 184c rewrites the instruction (P3) |
| The first watch run (16 Dec, 15:02) already stalled on `gh run list --workflow "CI Windows"` with a quoted argument, on 0.3.327 | watch run claunes://session/e9f4dda7-7167-48c9-af9f-3f1b6e81718e, last report | 184c forbids quoted arguments with spaces (workflow file names instead) |
| Claunes' probes never log in and have no model mock | `grep -rln "ANTHROPIC_BASE_URL" scripts tests` → nothing | 184a builds a local model mock (P7) |
| Schedules accept the modes `default`, `acceptEdits`, `auto`, `dontAsk` | `src/main/schedules/validate.ts:11` | dontAsk schedules get the guide line of P5 |

## Behaviour

**184a: read and probe (no app code)**

1. Install `@anthropic-ai/claude-agent-sdk@0.3.349` in a scratch folder (never the repo). Re-read `sdk.d.ts`, `sdk.mjs` and the
   changelog from 0.3.347 to 0.3.349 against 0.3.346, and write `## Re-read for SDK 0.3.349 (bundled CLI <cli>; slice 184a, <date>)` in
   `docs/SDK-FACTS.md`: every Added/Changed/Removed/Deprecated line with whether it touches Claunes code (grep `src/main`), like the
   0.3.346 section's items 8 and 9.
2. `scripts/probe-model-mock.ts`: an HTTP server on 127.0.0.1 (random port) answering `POST /v1/messages` (streaming) with one
   assistant turn that calls `Bash` with a given command, then, after the tool result, one text reply `done`. Exported so the probe
   below can start it. It never forwards anything anywhere.
3. `scripts/probe-bash-permissions.ts` (scratch `HOME`, `CLAUDE_CONFIG_DIR` and cwd, the stub `security` first on the child's PATH as
   `probe-argv-secrets.ts` does since 183b, a fatal check that the stub was called or a printed note that the CLI never reached the
   keychain because of the fake key; `ANTHROPIC_BASE_URL` = the mock, `ANTHROPIC_API_KEY` = a fake value; no login): start the target
   SDK in `default` mode with a `canUseTool` that records its calls and answers allow. Commands, one run each:
   A `gh pr view 1 --json state --jq .state` (plain), B `gh pr view 1 --json state --jq '.[0]'` (brackets and quotes),
   C B again with `permissions.allow` `Bash(gh pr view *)` in the session settings file, D `echo $HOME` (a `$`).
   Record for each: was `canUseTool` called, did the command run. Expected per the changelog: A no card, B card, C no card (to prove),
   D card. `gh` is a stub script in `<root>/stubs` that prints `{"state":"OPEN"}`, so no network is used.
   Step 0 of the probe: if the CLI refuses the fake key against the custom base URL (no turn starts), print that and exit 1; the slice
   then stops as `blocked (184a: the CLI does not run against a local mock)` (P7).
4. **P-2:** with the same mock, check whether `send_to_session` of the claunes-links MCP still delivers a prompt into a second session
   on another scratch config dir: read `src/main/sessionLinks/service.ts` (how a message reaches the target) and, if it uses any
   Claude Code inbound channel rather than Claunes' own queue, run it in a probe; record the result.
5. **Stop rule:** anything found in steps 1-4 that this spec does not handle (beyond the permission change, prompt suggestions, the
   options-copy check and the cross-session check) ends 184a as `blocked (184a: <the change>)` for waldo.

**184b: the bump** (after 184a)

6. `npm install --save-exact @anthropic-ai/claude-agent-sdk@0.3.349` (lock diff the SDK only).
7. `manager.ts:2497`: where `promptSuggestions: true` is added, the session's `env` also gets
   `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: 'true'` (P4); nothing for scheduled runs (they have no suggestions).
8. `tests/argvSecrets.test.ts`: the version line becomes `0.3.349`; the tripwire strings re-read against the new `sdk.mjs`.
9. `docs/user/sessions.md`, section `## Limits`, one new bullet, literally:
   `- Read-only shell commands that contain $, brackets, comments or several lines ask for permission first (a Claude Code safety rule since Agent SDK 0.3.347). **Allow for this session**, or an allow rule in the project's settings, stops the card for that command.`
   The second sentence only when 184a's probe C showed that an allow rule skips the card for such a command; otherwise the bullet
   ends after the first sentence. (**Allow for this session** applies the CLI's session suggestions, `src/main/sessions/permissions.ts:28-29`.)
10. `docs/user/schedules.md`, section `## Limits`, one new bullet, literally (P5):
    `- In dontAsk mode Claude Code refuses read-only shell commands that contain $, brackets, comments or several lines; write the prompt so the run uses simple commands, or use default mode.`
11. `CHANGELOG.md` under `## Unreleased`, two lines, literally (P6):
    `- Claude sessions run on Agent SDK 0.3.349 (bundled Claude Code 2.1.349).`
    `- Read-only shell commands that contain $, brackets, comments or several lines now ask for permission first (a Claude Code safety change).`
    (The CLI number is the one 184a recorded; if it is not 2.1.349, use the recorded one.)
12. After landing, close PR #104: `gh pr close 104 --comment "Superseded by slice 184 (SDK 0.3.349, re-read in 184a)."`

**184c: the GitHub watch commands** (after 184a, beside 184b)

13. In the four github-watch skill files, every instruction that lets a session write a command 0.3.347 sends to the permission check
    is replaced:
    - `--jq` only with a plain field path (`--jq .state`, `--jq .updatedAt`); anything else: `--json <fields>` alone, and the session
      reads the JSON. SKILL.md's hard rule reads exactly: `One gh command per Bash call: no pipes, no $, no brackets, no quotes around
      arguments with spaces, no comments, one line. Use --json with --jq only for a plain field path such as --jq .state; otherwise read
      the --json output yourself. Name workflows by file (--workflow ci-windows.yml), never by a quoted name.`
    - searching files: the Read and Grep tools, never shell `grep` or `cat`.
14. `.claude/settings.json` gains allow rules only if 184a's probe C showed an allow rule lets such a command run without a card AND a
    watch step cannot avoid the shape; otherwise unchanged. Every added rule is named in the PR with the step that needs it.

## Interfaces

```
node out/probe/bash-permissions.mjs <scratch>   # built like the other probes with rolldown, --external @anthropic-ai/claude-agent-sdk
```

`scripts/probe-model-mock.ts`: `export function startModelMock(opts: { command: string }): Promise<{ url: string; close(): Promise<void>; requests: number }>`.

## Decisions

Followed: 80, 114 (stub security), 980 (a person updates the tripwire), 2060-2069 (slice 183).

Asked of waldo on 2026-12-16; P<n> is decision 2071 + n (2072-2079):

- P1 Target: exactly 0.3.349 (the version of #104); 184a re-reads 0.3.347-0.3.349 and stops as blocked on anything uncovered. #104 is closed when 184b lands.
- P2 Interactive sessions: the extra permission cards are accepted as the CLI's safety rule; the user guide and changelog explain them. Claunes does not auto-allow such commands.
- P3 GitHub watch: its skill commands are rewritten so they never need a card (plain `--jq` paths only, Read/Grep tools, no quoted arguments with spaces), with allow rules only where a probe-proven rule is needed.
- P4 Prompt suggestions: Claunes sets `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=true` where it turns suggestions on, so they keep coming after every turn.
- P5 dontAsk schedules: one line in the guide's schedules Limits; no UI change.
- P6 Changelog: both lines of rule 11.
- P7 Proof of the allow-rule behaviour: a local model mock on 127.0.0.1 with a fake API key in a probe; if the CLI will not run against it, 184a stops as blocked.
- P8 Parts: 184a read and probe; then 184b (bump, env, docs) and 184c (watch commands) side by side.

## Tests (Red first)

184a: the probe is the test (Red on 0.3.346: run B shows no card there, against the changelog's B-card expectation on 0.3.349; Green
on 0.3.349: A no card, B card, C no card, D card, or the recorded truth if C differs: then 184c's rule 14 adapts). Mutation: run C
without its allow rule must show a card.

184b, `tests/sessionsSdk0349.test.ts`:
- A non-scheduled session with suggestions on (fake SDK): the options the fake receives have `promptSuggestions: true` and
  `env.CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION === 'true'`.
- A scheduled run: neither `promptSuggestions` nor the env var.
- Suggestions off in settings: neither.
- `tests/argvSecrets.test.ts` passes on 0.3.349 with the re-read strings.

184c, `tests/githubWatchSkillCommands.test.ts`: in the four skill files, no backticked `gh` or shell command contains `|`, `$`,
`[`, `]`, `#` after a space, a newline, or a quoted argument with a space; every `--jq` is followed by a plain path matching
`^\.[A-Za-z_][A-Za-z0-9_.]*$`; SKILL.md contains the rule 13 hard-rule sentence literally.

**Mutation (184b):** drop the env line of rule 7; the first test fails. **Mutation (184c):** put `--jq '.[0]'` back into posting.md;
the commands test fails.

## Smoke

184a: the probe in scratch folders only, the mock on 127.0.0.1, no login, the stub `security`. 184b: `npm test`, typecheck, build, the
stubbed `probe-argv-secrets.ts` and `probe-sdk-delivery.ts` on 0.3.349 (all PASS), and a test copy (`scripts/build-app-copy.sh
--adhoc`, `scripts/smoke.sh`, scratch home, fake SDK): a session shows a suggestion after a turn. 184c: none beyond the tests.

Manual steps for waldo (after 184b and 184c land): one real session on a `Test-*` profile in a test copy runs
`grep "[a-z]" README.md` and shows a card, and the next GitHub watch run finishes without a stuck card.

## User guide and changelog

`docs/user/sessions.md` (rule 9) and `docs/user/schedules.md` (rule 10); `CHANGELOG.md` the two lines of rule 11.

## Files

184a owns `scripts/probe-bash-permissions.ts`, `scripts/probe-model-mock.ts`; edits a new `docs/SDK-FACTS.md` section.
184b owns `tests/sessionsSdk0349.test.ts`; edits `package.json`, `package-lock.json` (SDK only), one place in
`src/main/sessions/manager.ts`, `tests/argvSecrets.test.ts`, its lines of `docs/SDK-FACTS.md`, the two guide pages, `CHANGELOG.md`.
184c owns the four github-watch skill files and `tests/githubWatchSkillCommands.test.ts`; edits `.claude/settings.json` only per rule 14.
184b and 184c share no file and may run in parallel after 184a.

## Done when

184a: SDK-FACTS section and both probe files landed (or blocked with the change named). 184b and 184c: tests green, `npm test`,
typecheck, build green, mutation shown, smoke run, review LAND, landed through a PR; then #104 closed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
