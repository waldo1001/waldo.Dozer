---
slice: 228
title: Bump auto-merge through the GitHub App
parts: 228
depends: 225, 226, 227
owns.228: .github/workflows/bump-merge.yml, scripts/bump-merge.mjs, scripts/lib/bumpMerge.mjs, scripts/lib/appToken.mjs, tests/bumpMerge.test.ts, tests/appToken.test.ts, tests/bumpMergeWorkflow.test.ts
edits.228: .claude/skills/dozer-release/SKILL.md
---

# Slice 228: Bump auto-merge through the GitHub App

`queued`. Depends on: 225, 226, 227 (and 223 through them). Decisions: 965, 973, 980, 987, 1501, 2016, 2030, 2112, 2600-2619 (2614). Owns: see the frontmatter.

## Goal

A workflow `bump-merge.yml`, started with a PR number, checks every gate of 2602 for that PR's exact head commit with the repo's own read token and,
only when all hold, merges it with an installation token of the Dozer GitHub App (2601), which bypasses ruleset 29719454 in `pull_request` mode. A gate
that does not hold leaves the PR for waldo with one comment that names it. The App's key never leaves a protected environment.
Out of scope: deciding when to start it (230), releases (229, 230).

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Ruleset 29719454 requires a PR, one code-owner approval and the check `ci-mac`; only the admin role bypasses (`always`) | `gh api repos/waldo1001/waldo.Dozer/rulesets/29719454` | A `pull_request`-mode bypass lets the App merge through a PR only; it also skips `ci-mac`, so this workflow must check it itself |
| Bump PR checks on the head: `ci-mac`, `Build` (CI x64), `windows` (CI Windows), `pick` | `gh pr checks 178` | Names used by the gate |
| Bump PRs are drafts when a check failed (973); a Claude PR is a draft until the tripwire is updated (980, now 2606) | `agents-bump.yml`; `gh pr view 178 --json isDraft` (true) | The workflow marks the PR ready only after every gate holds, then merges |
| `gh pr merge --match-head-commit SHA` refuses a merge when the head moved | `gh pr merge --help` | Every merge passes the checked SHA |
| `BUMP_FILES` = `package.json`, `package-lock.json`, `src/main/codex/binary.ts`, `src/main/copilot/runtime.ts` | `scripts/lib/githubWatch.mjs:536` | The file gate imports it |
| A declined version stays declined because its branch stays (987) | decision 987 | The merge never deletes the branch |

## Behaviour

1. `.github/workflows/bump-merge.yml`: `on: workflow_dispatch` with input `pr` (number), `concurrency: bump-merge`, top-level `permissions: {}`.
2. Job `verdict` (`runs-on: ubuntu-latest`, permissions `contents: read`, `pull-requests: read`, `checks: read`, `statuses: read`, `GITHUB_TOKEN` only):
   `node scripts/bump-merge.mjs verdict --pr <pr>` prints JSON `{ ok, sha, provider, reasons[] }` and sets outputs `ok`, `sha`. The verdict (`scripts/lib/bumpMerge.mjs`, `mergeVerdict`) holds only when:
   - the PR is open, same repository, author `app/github-actions`, branch `^agents/(claude|codex|copilot)-[0-9][0-9A-Za-z.\-]*$`, base `main`;
   - its files are within `BUMP_FILES`, plus on Claude the four files of 2607 (with the comment-only rule of 226 for `argv.ts`);
   - on the head SHA, the latest run of each required check concluded `success`: `ci-mac`, `Build`, `windows` (decision 2628), and per provider: Claude `bump-probes`,
     `bump-mock-turn` and the status `dozer/claude-reread` = `success` created by `waldo1001`; Codex `bump-codex-protocol` and `bump-codex-probe`; Copilot `bump-copilot-probe` (2614);
   - no check of the head is still queued or in progress.
3. Job `merge` (`needs: verdict`, `if: needs.verdict.outputs.ok == 'true'`, `environment: dozer-app`, `runs-on: ubuntu-latest`, `permissions: {}`): mints an installation
   token with `scripts/lib/appToken.mjs` from `secrets.DOZER_APP_ID` and `secrets.DOZER_APP_PRIVATE_KEY` (RS256 JWT with Node's `crypto`, 9 minute expiry; installation
   token narrowed to this repository and `contents: write`, `pull_requests: write`), re-reads the head and stops when it is not `needs.verdict.outputs.sha`,
   runs `gh pr ready <pr>` when it is a draft, then `gh pr merge <pr> --squash --match-head-commit <sha>` (no `--admin`, no `--auto`, no `--delete-branch`).
   The token is masked and passed only in `GH_TOKEN` of those steps.
4. Job `report` (`needs: [verdict]`, `if: needs.verdict.outputs.ok != 'true'`, permissions `pull-requests: write`, `GITHUB_TOKEN`): one comment per head SHA,
   `Not merged automatically (decision 2602): <reason>; <reason>. Waiting for waldo.`; a second dispatch for the same SHA adds no comment.
5. The release skill gets a section `## Bump merges by the Dozer App (slice 228)`: how to see them (`merged_by` is the App's bot), how to stop them
   (suspend the App installation, or remove its bypass entry), and that a stopped App leaves bump PRs to waldo as before.

## Interfaces

```
node scripts/bump-merge.mjs verdict --pr <n>        # JSON on stdout; exit 0 always when the PR could be read, 2 when not
```
```ts
// scripts/lib/bumpMerge.mjs
export type Provider = 'claude' | 'codex' | 'copilot'
export function providerOf(headRefName: string): Provider | null
export function mergeVerdict(pr: PrFacts, checks: CheckRun[], statuses: Status[]): { ok: boolean; sha: string; provider: Provider | null; reasons: string[] }
// scripts/lib/appToken.mjs
export function appJwt(appId: string, privateKeyPem: string, nowSeconds: number): string
export async function installationToken(jwt: string, repo: string, fetchImpl?: typeof fetch): Promise<string>
```

## Decisions

Followed: 2600-2602, 2612, 2613; 987 (no branch delete). waldo's answers of 2026-12-23 (decisions 2627-2630):
- P1 (decision 2627) Squash merge, title `Agents: <provider> <from> -> <to> (#<n>)`.
- P2 (decision 2628) For a merge without waldo, `CI x64` (`Build`) and `CI Windows` (`windows`) must be green too (amends 1501 for this path only).
- P3 (decision 2629) The installation token is minted by our own script, not a third-party action, so no outside code sees the key.
- P4 (decision 2630) Hosted `ubuntu-latest` for all three jobs; nothing of this runs on the Mac Mini.

## Tests (Red first)

- `tests/bumpMerge.test.ts`: a Claude bump with all checks green and the status by `waldo1001`: `ok` true.
- same, the status created by `someone-else`: reason `dozer/claude-reread not set by waldo1001`.
- a file `src/main/sessions/manager.ts` in the PR: reason names it.
- `ci-mac` green on an older SHA only: reason `ci-mac not green on <sha>`.
- a re-run where the latest `bump-probes` failed after an earlier success: not ok.
- a fork (`isCrossRepository: true`) or author `waldo1001`: not ok.
- `providerOf('agents/copilot-1.2.3')` is `copilot`; a Copilot bump with `ci-mac`, `Build`, `windows` and `bump-copilot-probe` green: ok; without `bump-copilot-probe`: reason names it.
- `tests/appToken.test.ts`: `appJwt` with a test key pair decodes to `iss` = app id, `exp - iat` <= 600; `installationToken` posts `repositories: ['waldo.Dozer']` and the two permissions (fake fetch).
- `tests/bumpMergeWorkflow.test.ts`: `merge` has `environment: dozer-app`, `--match-head-commit`, no `--admin`, no `--auto`, no `--delete-branch`; `verdict` has no `secrets.`.
- **Mutation:** drop the `creator.login` check in `mergeVerdict`: the second test fails. Restore.

## Smoke

`node scripts/bump-merge.mjs verdict --pr 178` (read-only): `ok` false with the reasons of today's red checks. No dispatch of the workflow in the smoke.

## Manual steps for waldo

- M1 Create the GitHub App, install it, environment `dozer-app` with its two secrets, the two bypass entries (see the PR description, "GitHub App").
- M2 First run by hand: `gh workflow run bump-merge.yml -f pr=<a green bump PR>` and read the run; then 230b may start it.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter. Edits: one section of the release skill.

## Done when

M1 applied, README rules, `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
