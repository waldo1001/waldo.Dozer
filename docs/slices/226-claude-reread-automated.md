---
slice: 226
title: Automated Claude re-read on the bump branch
parts: 226
depends: 224
owns.226: scripts/bump-reread.mjs, scripts/lib/bumpReread.mjs, tests/bumpReread.test.ts, .claude/skills/bump-reread/SKILL.md
edits.226: docs/SDK-FACTS.md
---

# Slice 226: Automated Claude re-read on the bump branch

`queued`. Depends on: 224. Decisions: 80, 980, 985, 2227-2234, 2252, 2260, 2299-2308, 2600-2613 (2602, 2606, 2607). Owns: see the frontmatter.

## Goal

On a Claude bump PR the operator runs the re-read of slice 206a without waldo: a deterministic script does the scratch install, the `sdk.d.ts` and
`sdk.mjs` diff, the `ARGV_KEYS` and `SDK_DELIVERY` check and the push guard; a Sonnet session in a worktree writes the `Re-read for SDK X` section and
updates the tripwire; an independent `dozer-reviewer` (Opus) returns LAND, FIX or BLOCK. Only a LAND makes the commit status `dozer/claude-reread`
`success` on that exact commit, which 228 requires. Any stop of 206a's rule leaves the PR for waldo.
Out of scope: the merge (228), Codex (227), when the operator runs this (230).

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The re-read form and its stop rule | `docs/slices/206-claude-sdk-0355.md` rules 1-6, 11 | Copied into the skill as the procedure; the stop rule unchanged |
| The tripwire pins the SDK version and strings of `sdk.mjs`; a Claude bump fails it | `tests/argvSecrets.test.ts:258-272` (per 206 verification table); `agents-bump.yml` step `Tripwire (argvSecrets)` | The re-read updates exactly that block |
| `ARGV_KEYS` and `SDK_DELIVERY` live in `src/main/setups/argv.ts`; `tests/sdkDelivery.test.ts` checks `SDK_DELIVERY` | `docs/slices/206-claude-sdk-0355.md` mutation (206b) | The script reports both from `probe-argv-secrets` and `probe-sdk-delivery` output of 224 |
| Bump PR files today: `package.json`, `package-lock.json` | `gh pr view 178 --json files` | After the re-read the PR holds those plus the files of 2607 only |
| A commit status with a context is readable with its creator | `GET repos/{o}/{r}/commits/{sha}/statuses` (`creator.login`) | 228 trusts `dozer/claude-reread` only when its creator is `waldo1001` |

## Behaviour

1. `node scripts/bump-reread.mjs prepare <pr>`: checks the PR is a Claude bump PR (2600 header) on a clean head; reads old and new SDK versions;
   installs the new one in a scratch folder under the temp dir; writes `<scratch>/sdk.d.ts.diff`, `<scratch>/sdk.mjs.strings.json` (the tripwire's
   strings found or not), `<scratch>/argv.json` (per `ARGV_KEYS` entry: mapping changed yes/no; `SDK_DELIVERY` values) from the 224 probe outputs
   of that head; prints the scratch path. Exit 0, or 3 when the PR is not a Claude bump.
2. The skill `.claude/skills/bump-reread/SKILL.md` (Sonnet, a worktree under `../waldo.Dozer-wt/reread-<version>`, on the PR branch): follows 206a rules
   1, 2, 5, 6 and 11 with the prepared files; writes the section after the last `Re-read for SDK` section; updates the version and strings in
   `tests/argvSecrets.test.ts`; changes comments in `argv.ts` only where a mapping comment names the old version. Any stop of 206a's rule 6 ends with
   `STOP <reason>` and no push.
3. `node scripts/bump-reread.mjs check-push <worktree>`: refuses (exit 4, one line per file) a change outside `docs/SDK-FACTS.md`,
   `tests/argvSecrets.test.ts`, `src/main/setups/argv.ts`, `docs/CODEX-FACTS.md`, and any changed line in `argv.ts` that is not a comment
   (`//` or inside `/* */`). The skill pushes one commit, no force, only after exit 0 and only when the remote head is still the head it started on.
4. The reviewer: the operator starts `dozer-reviewer` on the pushed commit with the 206a rules and `check-push` output. On LAND the operator runs
   `node scripts/bump-reread.mjs mark <pr> <sha> --verdict LAND`, which posts the status `dozer/claude-reread` `success` (description `LAND by dozer-reviewer`)
   on `<sha>` with the operator's `gh`; FIX gets one more round, then BLOCK; BLOCK or STOP posts `failure` with the reason. `mark` refuses a `sha` that is not the PR head (exit 5).
5. One line in `docs/SDK-FACTS.md` (bump section): re-reads may now be written by the automated re-read, marked `(automated, slice 226)` in the heading.

## Interfaces

```
node scripts/bump-reread.mjs prepare <pr>                         # prints the scratch path; exit 0, 3 not a Claude bump
node scripts/bump-reread.mjs check-push <worktree>                # exit 0 allowed, 4 refused
node scripts/bump-reread.mjs mark <pr> <sha> --verdict LAND|BLOCK|STOP [--reason <text>]   # exit 0, 5 sha is not the head
```

## Decisions

Followed: 980 as amended by 2606, 2252 (the watch still never fixes it), 2260 as amended by 2607. waldo's answers of 2026-12-23 (decisions 2625-2626):
- P1 (decision 2625) The LAND is carried as the commit status `dozer/claude-reread`, trusted only from creator `waldo1001` (the operator's login); a collaborator cannot forge it.
- P2 (decision 2626) The heading reads `## Re-read for SDK X (bundled CLI Y; automated, slice 226, <date>)`.

## Tests (Red first)

- `tests/bumpReread.test.ts`: `allowedPush(['docs/SDK-FACTS.md','tests/argvSecrets.test.ts'])` is ok; with `src/main/sessions/manager.ts` it lists that file.
- `argvChangeIsCommentOnly` with a diff that changes only `// 0.3.355` comment lines: true; with a changed `'--settings'` mapping: false.
- `isClaudeBump({ author: 'app/github-actions', headRefName: 'agents/claude-0.3.357', isCrossRepository: false })` true; a fork or `agents/codex-*`: false.
- `markArgs` with a sha different from the head: throws `not the PR head`.
- **Mutation:** let `argvChangeIsCommentOnly` ignore lines inside the `ARGV_KEYS` array: the second test fails. Restore.

## Smoke

`prepare` against a past bump branch (read-only, no push, scratch only), then `check-push` on a scratch worktree with one SDK-FACTS edit: exit 0. No `mark` in the smoke.

## Manual steps for waldo

None beyond reading the first automated re-read PR before 228 is switched on (2612).

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter. Edits: one line of SDK-FACTS.

## Done when

README rules, `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
