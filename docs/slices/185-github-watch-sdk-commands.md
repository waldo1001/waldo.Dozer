---
slice: 185
title: GitHub watch commands for SDK 0.3.347+
parts: 185
depends: 184a
owns.185: .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/issue-flow.md, .claude/skills/github-watch/pr-flow.md, .claude/skills/github-watch/posting.md, tests/githubWatchSkillCommands.test.ts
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

None new.

## Decisions

Slice 184's P3 (decision 2074), P7 (2078) and P8 (2079). No new choice.

## Tests (Red first)

`tests/githubWatchSkillCommands.test.ts`: in the four skill files, no backticked `gh` or shell command contains `|`, `$`, `[`, `]`,
`#` after a space, a newline, or a quoted argument with a space; every `--jq` is followed by a plain path matching
`^\.[A-Za-z_][A-Za-z0-9_.]*$`; SKILL.md contains the rule 13 hard-rule sentence literally.

**Mutation:** put `--jq '.[0]'` back into posting.md; the commands test fails.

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
