---
slice: 191
title: GitHub-hosted runners when the repo goes public
notWith: 190
owns.191: .github/workflows/ci.yml, .github/workflows/ci-x64.yml, .github/workflows/ci-windows.yml, tests/ciWorkflow.test.ts, docs/ci-runner.md
---

# Slice 191: GitHub-hosted runners when the repo goes public

`queued`, released by waldo 2026-12-17, with a blocked note on `slice-claims` until he decides to go public (decision 2126); then `node scripts/slice-queue.mjs unblock 191`. Depends on: nothing; never beside slice 190. Decisions: 444, 446, 462, 494, 1402, 1501, 2030, 2071, 2126; 2156-2164 (P1-P9 below, P<n> = decision 2155+n). Owns: see the frontmatter.

## Goal

On a public repo every pull request runs `CI`, `CI x64` and `CI Windows` on free GitHub-hosted runners, so no PR needs Gunter's machines to be online and an outside PR is not sent to our own machines. Pushes to main stay on the self-hosted runners. Starting one of the three workflows by hand can pick a hosted runner, also while the repo is private.

Out of scope: `release.yml` and `agents-bump.yml` (they stay self-hosted); fixing flaky tests; which checks gate (1501); everything else going public needs, such as a scan of the git history, issues and CI logs for secrets, private details in the docs, and the README line "Private and not for distribution". That is a separate slice and must also be done before go-live (P4).

## Verified against the code (2026-12-17, commit 6dbcd1b)

Before coding, check every row again: this spec waits for an unknown time, and slice 190 renames nearly every file.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The three jobs use `[self-hosted, claunes]`, `[self-hosted, claunes-x64]` and `[self-hosted, Windows, X64]` | `ci.yml:35`, `ci-x64.yml:36`, `ci-windows.yml:34` | Behaviour 1 replaces these three lines |
| All three run on `pull_request`, push to main and `workflow_dispatch` without inputs | `on:` block of each file | Behaviour 2 adds one input |
| `runs-on` may use the contexts github, needs, strategy, matrix, vars and inputs | https://docs.github.com/en/actions/reference/workflows-and-actions/contexts ("Context availability") | An expression can choose the runner |
| Standard hosted runners are free and unlimited on public repos; private macOS costs $0.062 and Windows 2-core $0.010 per minute | https://docs.github.com/en/billing/concepts/product-billing/github-actions | Private PRs stay on our machines |
| Labels `macos-26` (arm64), `macos-26-intel` (x64) and `windows-2025` (x64) exist; no end date is listed for the Intel ones | https://docs.github.com/en/actions/reference/runners/github-hosted-runners, https://github.com/actions/runner-images | Check again before coding |
| At most 5 macOS jobs run at once on Free and Pro | https://docs.github.com/en/actions/reference/limits | Two macOS jobs per PR: the third PR at the same time waits |
| GitHub advises against self-hosted runners on public repos: anyone can open a PR and compromise the machine | https://docs.github.com/en/actions/reference/security/secure-use | The manual steps are part of the slice |
| A `pull_request` run uses the workflow file of the PR, so an outside PR can write `runs-on: [self-hosted, claunes]` itself | GitHub behaviour of `pull_request`; the warning on the settings page below | Behaviour 1 is not a security boundary; the approval setting is |
| The strictest approval option is "Require approval for all external contributors"; the first-time options skip anyone with an earlier merged PR | https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository | Manual step M3 |
| The concurrency group is `<name>-${{ github.ref }}` with `cancel-in-progress: true` | the `concurrency:` block of each file | A hosted run started by hand on main would cancel main's own run: Behaviour 3 |
| `smoke.sh` only warns when System Events cannot hide the window, and goes on | `scripts/smoke.sh:90-91` | A hosted runner without that permission can still pass; probe P-1 |
| The tests assert the literal `runs-on` lines and the concurrency lines | `tests/ciWorkflow.test.ts` | They change with the files |

## Behaviour

1. **Which runner.** In each workflow the `runs-on` line becomes one expression:

   | File | Line |
   |---|---|
   | `ci.yml` | `runs-on: ${{ (inputs.runner == 'hosted' \|\| (github.event_name == 'pull_request' && !github.event.repository.private)) && 'macos-26' \|\| fromJSON('["self-hosted","claunes"]') }}` |
   | `ci-x64.yml` | the same, with `'macos-26-intel'` and `fromJSON('["self-hosted","claunes-x64"]')` |
   | `ci-windows.yml` | the same, with `'windows-2025'` and `fromJSON('["self-hosted","Windows","X64"]')` |

   (`\|` is only the escape of this table; the file has `|`.) The result:

   | Started by | Private repo | Public repo |
   |---|---|---|
   | pull request, from a fork or a branch | own | hosted |
   | push to main | own | own |
   | by hand, `own` | own | own |
   | by hand, `hosted` | hosted (billed) | hosted |

2. **The manual choice.** `workflow_dispatch:` in each of the three files gets:

   ```yaml
     workflow_dispatch:
       inputs:
         runner:
           description: 'Runner: own (self-hosted) or hosted (GitHub; billed while the repo is private)'
           type: choice
           options: [own, hosted]
           default: own
   ```

   Use: `gh workflow run ci-x64.yml -f runner=hosted`.
3. **No cancelling across runners.** The group becomes `ci-${{ github.ref }}${{ inputs.runner == 'hosted' && '-hosted' || '' }}`, and the same suffix for `ci-x64-` and `ci-windows-`. `cancel-in-progress: true` stays.
4. **Unchanged.** Job names (`ci-mac` is the required check, 2071), timeouts, steps, permissions, `continue-on-error` of Windows, no artifact upload (494), no secret in any of the three, no npm cache. `release.yml` and `agents-bump.yml` are not touched.
5. **Comments.** The header of each of the three files says that PRs on a public repo run hosted, and that the approval setting, not this line, protects our machines. The sentence "do not point this at a public fork" in `ci-windows.yml` is replaced by that.
6. **`docs/ci-runner.md`** gets a section `## GitHub-hosted runners (slice 191)` with the result table of rule 1, the manual command, and the go-live steps M2-M5 below. "Mac Mini down for long" first names `gh workflow run ci.yml -f runner=hosted`. It also says: before approving an outside PR's run, read its changes under `.github/`, `scripts/`, `package.json` and `package-lock.json`, and never approve a run whose diff names `self-hosted`.

## Interfaces

Only the workflow input of rule 2. No TypeScript changes.

## Decisions

Follows 444, 446, 462, 494, 1402, 1501, 2030, 2071 and 2126. waldo's answers of 2026-12-17:

- **P1** What "extra option" means: PRs run hosted, pushes to main stay on our own runners.
- **P2** Outside PRs: GitHub's "Require approval for all external contributors". The self-hosted runners stay attached to the repo.
- **P3** Timing: the spec now, built only when waldo decides to go public.
- **P4** Scope: the runners only; the other go-live checks are a separate slice.
- **P5** PRs switch by themselves when the repo is public.
- **P6** A manual start can pick `hosted`; `own` is the default.
- **P7** macOS 26 for both Mac runners.
- **P8** Go-live day: stop our runners, make the repo public, set the approval, start the runners.
- **P9** Windows uses `windows-2025`: named in the runner table waldo asked to have implemented.

## Tests (Red first)

All in `tests/ciWorkflow.test.ts`, on the file texts it already reads:

- For each of the three files: the text contains its exact `runs-on` line of rule 1.
- For each of the three files: exactly one line contains `runs-on:`.
- For each of the three files: it contains `options: [own, hosted]` and `default: own`.
- For each of the three files: the concurrency group is the exact string of rule 3 and the next line is `cancel-in-progress: true` (replaces the two regex assertions).
- `release.yml` and `agents-bump.yml`, comments stripped: no match for `/macos-\d|windows-20\d\d|inputs\.runner/` (replaces "uses no GitHub-hosted macOS runner in either workflow").
- For each of the three files, comments stripped: it does not contain `secrets.`.
- The assertions on the old literal `runs-on` lines of the three files are replaced; those on `release.yml` stay.

**Mutation:** in `ci.yml` change `!github.event.repository.private` to `github.event.repository.private`; the `runs-on` test of `ci.yml` must fail.

## Probe P-1 (before landing, after M1)

From the slice branch: `gh workflow run <file> --ref <branch> -f runner=hosted` for the three files. Record in the PR per run: the link, the runner image from the log, the result, the minutes, and whether smoke warned `could not hide the window`. `CI` must pass. A failing test on `CI x64` or `CI Windows` that main also fails does not stop the slice (1501); any other failure stops it as blocked, with the log lines, and is not worked around.

## Smoke

No app code changes, so no app launch on this Mac. P-1 launches the app on the fake SDK on the hosted runners.

## Manual steps for waldo

- **M1** Before P-1: agree to the billed minutes. The worst case, all three at their timeout, is about $4.32 (2 x 30 min macOS, 60 min Windows).
- **M2** Go-live day: wait until no job runs, then stop the runners. Mac Mini: `pm2 stop claunes-ci-runner`. Gunter: `./svc.sh stop` on the Intel Mac, and the runner service on the Windows PC. Settings > Actions > Runners must show all three offline.
- **M3** Make the repo public. Then Settings > Actions > General: choose "Require approval for all external contributors", save, reload the page and check it is still selected.
- **M4** Start the three runners again.
- **M5** Open a small PR from a branch: all three checks must run on hosted images. Then have an account that is not a collaborator open a PR from a fork: its runs must wait for approval. If either fails, do M2 again and leave the runners off.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter. Shared: the rows in `STATUS.md` and `docs/slices/README.md`, and the decisions in `DECISIONS.md`.

## Done when

README rules, P-1 recorded, `STATUS.md` row, the review by `claunes-reviewer`, then land. M2-M5 follow on go-live day and do not hold up the landing.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
