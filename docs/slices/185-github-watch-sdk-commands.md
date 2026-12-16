---
slice: 185
title: GitHub watch commands for SDK 0.3.347+
parts: 185
depends: 184a
owns.185: scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, tests/githubWatch.test.ts, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/issue-flow.md, .claude/skills/github-watch/pr-flow.md, .claude/skills/github-watch/posting.md, tests/githubWatchSkillCommands.test.ts
edits.185: .claude/settings.json
---

# Slice 185: GitHub watch commands for SDK 0.3.347+

`queued`. Depends on: 184a. Decisions: those of slice 184 (P3, P7, P8; decisions 2074, 2078, 2079). Owns: see the frontmatter. Split
from slice 184 so it runs beside 184b (decision 2079); the facts, the probe and the rationale are in `184-claude-sdk-0349.md`.

## Goal

The unattended GitHub watch never writes a command that SDK 0.3.347+ sends to the permission check, so no run waits on a card nobody
answers. Out of scope: the SDK bump (184b), the watch's verification logic.

## Verified against the code

See the table of `184-claude-sdk-0349.md` (rows on the watch skill, the stalled 15:02 run, and the 0.3.347 change), and 184a's probe
results in `docs/SDK-FACTS.md` ("Re-read for SDK 0.3.349"), which this slice reads first.

## Behaviour

Revised after 184a's probe (decision 2081): the watch's allow rules in `.claude/settings.json` already match quoted arguments,
`--jq '.[0]'` and pipes (probe runs L1-L5); what makes a `gh` command ask anyway is an untrusted project folder (M1), a `cd <dir> &&`
in front (N) and a backslash escape (L6).

13. SKILL.md's hard rule about commands reads exactly: `One gh command per Bash call, starting with gh and its group and verb (gh pr view, gh run list, ...): never a cd or another command in front, never a backslash escape; quote arguments with spaces instead. Name workflows by file (--workflow ci-windows.yml) for clarity.` The sentence "use `--json` with `--jq` to select" stays. No other command rewrite.
14. **Fail fast on an untrusted folder** (decision 2083): `scripts/github-watch.mjs` gains the command `trust-check`. It reads
    `$CLAUDE_CONFIG_DIR/.claude.json` (read-only, never written: decisions 62, 63, 69) and looks only at
    `projects[<repo root>].hasTrustDialogAccepted` (also under the repo root's real path). True: exit 0, stdout `trusted`. False, missing
    or unreadable: exit 1, stdout `not trusted: <repo root> for <CLAUDE_CONFIG_DIR>`. `CLAUDE_CONFIG_DIR` unset: exit 1,
    `not trusted: CLAUDE_CONFIG_DIR is not set`. It prints nothing else from that file.
    Step 0 of "Turn 1: the run" in SKILL.md, before the scan and before any gh command: `node scripts/github-watch.mjs trust-check`.
    Exit 1: `report_run(news=true, "GitHub watch cannot run: this project folder is not trusted for this account, so its allow rules are ignored. Open claude once in this folder with this account and accept the trust question.")`
    and end, with no gh command at all.
    **First step of the slice (a stop rule):** check on a scratch account that Claude Code's `.claude.json` holds no token or secret
    (the login is in the keychain, decision 114's facts): create one with a scratch `CLAUDE_CONFIG_DIR` and a fake run, list its keys.
    If it holds anything secret, stop as blocked; the helper must then not read it.
15. `.claude/settings.json` is unchanged unless a watch command the skill prescribes is not covered by an existing rule; then one rule is
    added and named in the PR.

## Interfaces

None new.

## Decisions

Slice 184's P3 (decision 2074), P7 (2078), P8 (2079), and decisions 2081 (this revision), 2082 (the folder is trusted by waldo by hand) and 2083 (the trust-check).

## Tests (Red first)

`tests/githubWatchSkillCommands.test.ts`: SKILL.md contains the rule 13 sentence and the rule 14 step 0 text literally; in the four
skill files no backticked command starts with `cd ` or contains `&&` before a `gh`, and none contains a backslash followed by a space;
every backticked `gh <group> <verb>` command of the skill files matches at least one `Bash(...)` rule of `.claude/settings.json` (prefix
match as Claude Code does it: the rule's text before ` *`).

`tests/githubWatch.test.ts` (CLI on a scratch repo, a scratch `CLAUDE_CONFIG_DIR`): `trust-check` exits 0 and prints `trusted` when
`.claude.json` has the repo root trusted; exits 1 with the literal text when the entry is false, missing, the file is missing, or
`CLAUDE_CONFIG_DIR` is unset; the file is byte-identical afterwards; a `.claude.json` holding a fake `"oauthToken": "FAKE"` key never
makes `FAKE` appear in the output.

**Mutation:** put `cd /tmp && gh pr view <n> --comments` into pr-flow.md; the commands test fails. Second mutation: make `trust-check`
return 0 when the entry is missing; the missing-entry test fails.

## Smoke

None beyond the tests (text only); waldo's manual step of slice 184 covers the next watch run.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: the four github-watch skill files and `tests/githubWatchSkillCommands.test.ts`; `.claude/settings.json` only per rule 14.

## Done when

Tests green, `npm test` green, the mutation shown, review LAND, landed through a PR.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
