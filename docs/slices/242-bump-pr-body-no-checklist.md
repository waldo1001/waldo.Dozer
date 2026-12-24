---
slice: 242
title: Bump PR body without the manual checklist
owns.242: tests/agentsPrBodyLanding.test.ts
edits.242: scripts/agents-pr.mjs, tests/agentsPrScript.test.ts
---

# Slice 242: bump PR body without the manual checklist

Queued. Depends on: nothing. Decisions: 2600-2604, 2606, 2614, 2649. Lessons of 24 Dec 2026, written by Neo's spec session.

## Goal

The bump bot's PR body still ends with `## Before you merge (test copy, Test-* profile, normal Terminal)` and unchecked boxes: a manual test-copy turn
for Claude, live probes for Codex and Copilot. Decisions 2603, 2604 and 2614 replaced all of them with CI gates, and the bump merge workflow merges a
safe bump without anyone ticking a box. On #220 the boxes stayed unticked and misled the reader. After this slice the body says how the PR lands
and links the skill and the workflow that do it. The Claude tripwire note is brought in line too. Out of scope: the checks table, titles, drafts (2649).

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| `buildBody` writes the heading `## Before you merge (test copy, Test-* profile, normal Terminal)` and one `- [ ] ` line per `meta.checklist` item | `scripts/agents-pr.mjs:137-138` | These two lines go. |
| `checklist` per provider: one manual test-copy line (Claude), three live probe lines (Codex), five (Copilot) | `scripts/agents-pr.mjs:39`, `:46`, `:53` | The three `checklist` fields and the helpers only they use (`probeLine`, `SCRATCH`, `:27-28`) go. |
| The tripwire note says a person re-reads and updates the test | `scripts/agents-pr.mjs:24-25` (`TRIPWIRE`) | Since 2606 the automated re-read (slice 226) does it. |
| The file header names "the checklist" | `scripts/agents-pr.mjs:4` | The comment follows. |
| The body ends with `Decision 6: nothing here reaches the app until this is merged and released.` | `scripts/agents-pr.mjs:139` | Kept. |
| Existing tests pin the heading and the checkbox lines | `tests/agentsPrScript.test.ts:186-222` | Those assertions change to the new text. |
| The live probe modes are no longer a merge condition | decision 2614 | Nothing replaces them in the body. |
| The skill and workflow paths on main | `.claude/skills/bump-reread/SKILL.md`, `.github/workflows/bump-merge.yml` (both on origin/main) | Linked with full GitHub URLs. |

## Behaviour

1. `scripts/agents-pr.mjs`: `const REPO_URL = 'https://github.com/waldo1001/waldo.Dozer'`.
2. `buildBody` replaces the heading and the checkbox loop with:

```
## How this lands

Nothing to check by hand (decisions 2600-2604, 2614). When every gate holds on the head, the bump autopilot starts the [bump merge workflow](<REPO_URL>/blob/main/.github/workflows/bump-merge.yml), which merges it with the Dozer App. A gate that fails leaves the PR for waldo, with the reasons in a comment of that workflow.
```

   and, for Claude only, one more line right after that paragraph (blank line before it):

```
The SDK is re-read first by the [bump-reread skill](<REPO_URL>/blob/main/.claude/skills/bump-reread/SKILL.md): one commit on this branch, then the status `dozer/claude-reread`.
```

3. `TRIPWIRE` becomes: `**Tripwire (P17):** tests/argvSecrets.test.ts "the SDK mapping this model mirrors" fails on every Claude bump by design (decision 80); the automated re-read updates it (decision 2606).`
4. The `checklist` fields, `probeLine` and `SCRATCH` are removed; the header comment says `the landing note` instead of `the checklist`.
5. The `Decision 6` line stays last.

## Interfaces

None beyond the body text.

## Decisions

Follows 2600-2604, 2606, 2614, 2649. Choices made in Neo's spec session, not yet answered by waldo (he answers by merging the PR, or in its review):

- **P1** The links are fixed URLs on `main` of `waldo1001/waldo.Dozer`, not built from `GITHUB_REPOSITORY`: the PR body is read on GitHub and must point at the real files.
- **P2** The tripwire note stays (it explains a red `test` row on a Claude bump) but names the automated re-read.
- **P3** No checklist of any kind remains, also not for Codex and Copilot (2614).

## Tests (Red first)

`tests/agentsPrBodyLanding.test.ts` (the same fake gh and fixtures as `tests/agentsPrScript.test.ts`, run with `--dry-run`):
- Claude body: contains `## How this lands`, the link `https://github.com/waldo1001/waldo.Dozer/blob/main/.github/workflows/bump-merge.yml` and `https://github.com/waldo1001/waldo.Dozer/blob/main/.claude/skills/bump-reread/SKILL.md`.
- Codex and Copilot bodies: contain `## How this lands` and the bump-merge link, not `bump-reread`.
- all three bodies: no line starts with `- [ ] ` and none contains `Before you merge`.
- Claude body: contains `the automated re-read updates it (decision 2606)`.
- all three bodies end with `Decision 6: nothing here reaches the app until this is merged and released.`
- `tests/agentsPrScript.test.ts`: the assertions on `## Before you merge` and the `- [ ]` lines (lines 186-222) are replaced by the new heading; the live-probe tests for Codex and Copilot assert that no `--live` line remains.
- Mutation: keep the checkbox loop; the third test fails.

## Smoke

`node scripts/agents-pr.mjs open ... --dry-run` with the fixture of the tests (no `gh` call): the printed body shows the new section. No app launch.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/agentsPrBodyLanding.test.ts`; edits `scripts/agents-pr.mjs`, `tests/agentsPrScript.test.ts` (the body assertions).

## Done when

README rules, the STATUS row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path.
- [x] Every behaviour has the literal strings it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer. **P1-P3 are Neo's recommendations; waldo answers by merging the PR or in its review.**
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
