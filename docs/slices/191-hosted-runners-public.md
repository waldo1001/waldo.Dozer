---
slice: 191
title: GitHub-hosted runners when the repo goes public
notWith: 190
owns.191: .github/workflows/ci.yml, .github/workflows/ci-x64.yml, .github/workflows/ci-windows.yml, tests/ciWorkflow.test.ts, docs/ci-runner.md
---

# Slice 191: GitHub-hosted runners when the repo goes public

`queued`, released by waldo 2026-12-17, with a blocked note on `slice-claims` until he decides to go public (decision 2126); then `node scripts/slice-queue.mjs unblock 191`. Depends on: nothing; never beside slice 190. Decisions: 444, 446, 462, 494, 1402, 1501, 2030, 2071, 2126; 2156-2164 (P1-P9 below, P<n> = decision 2155+n); 2183 (P10, revised 2026-12-18: own runners first, amends 2156, 2160 and 2161). Owns: see the frontmatter.

## Goal

On a public repo `CI`, `CI x64` and `CI Windows` prefer our own runners (the Mac Mini, Gunter's Intel Mac and Windows PC) whenever the runner for that workflow is online, and fall back to the free GitHub-hosted runners when it is not, so no run waits for a machine that is off. A pull request from a fork always runs hosted: an outside PR is never sent to our own machines. While the repo is private everything stays on our own runners, as today. Starting one of the three workflows by hand can force `own` or `hosted`, also while the repo is private.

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
| A job's `runs-on` is fixed when the job starts; a job sent to an offline self-hosted runner waits (up to 24 h) and never falls back by itself | GitHub behaviour; https://docs.github.com/en/actions/reference/runners/self-hosted-runners | Behaviour 1 adds a `pick` job that decides before the real job starts |
| Listing a repo's self-hosted runners (`GET /repos/{owner}/{repo}/actions/runners`) needs the repository permission Administration (read); the workflow's own `GITHUB_TOKEN` cannot have it | https://docs.github.com/en/rest/actions/self-hosted-runners#list-self-hosted-runners-for-a-repository | A token secret `RUNNER_STATUS_TOKEN` (M0); check the permission name again before coding |
| Secrets are not passed to `pull_request` runs from forks | https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions | The fork rule does not need the token; a fork PR cannot read it |
| The runners and their labels: `macmini-claunes` (`self-hosted, macOS, ARM64, claunes`), `gunter-mac-intel` (`self-hosted, macOS, X64, claunes-x64`), `gunter-win` (`self-hosted, Windows, X64`) | `gh api repos/waldo1001/waldo.Claunes.Agents/actions/runners` (2026-12-18) | The label each `pick` looks for: `claunes`, `claunes-x64`, `Windows` |

## Behaviour

1. **Which runner (P10).** Each of the three files gets a first job `pick`, and the existing job gets `needs: pick` and one `runs-on` expression on its output. In `ci.yml`, placed before the existing job:

   ```yaml
     pick:
       runs-on: ubuntu-latest
       timeout-minutes: 2
       outputs:
         runner: ${{ steps.p.outputs.runner }}
       steps:
         - id: p
           env:
             GH_TOKEN: ${{ secrets.RUNNER_STATUS_TOKEN }}
             WANT: ${{ inputs.runner || 'auto' }}
             FORK: ${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name != github.repository }}
             PRIVATE: ${{ github.event.repository.private }}
             LABEL: claunes
           run: |
             r=own
             if [ "$WANT" = hosted ]; then r=hosted
             elif [ "$PRIVATE" != true ] && [ "$FORK" = true ]; then r=hosted
             elif [ "$PRIVATE" != true ] && [ "$WANT" = auto ]; then
               n=$(gh api "repos/$GITHUB_REPOSITORY/actions/runners" --jq "[.runners[] | select(.status == \"online\") | select(any(.labels[]; .name == \"$LABEL\"))] | length" 2>/dev/null || echo 0)
               [ "${n:-0}" -gt 0 ] || r=hosted
               echo "online runners with label $LABEL: ${n:-0}"
             fi
             echo "runner=$r" >> "$GITHUB_OUTPUT"
             echo "runner: $r"
   ```

   The existing job keeps its name and gets these two lines in place of its old `runs-on`:

   | File | `LABEL` | Lines |
   |---|---|---|
   | `ci.yml` | `claunes` | `needs: pick` and `runs-on: ${{ needs.pick.outputs.runner == 'hosted' && 'macos-26' \|\| fromJSON('["self-hosted","claunes"]') }}` |
   | `ci-x64.yml` | `claunes-x64` | the same, with `'macos-26-intel'` and `fromJSON('["self-hosted","claunes-x64"]')` |
   | `ci-windows.yml` | `Windows` | the same, with `'windows-2025'` and `fromJSON('["self-hosted","Windows","X64"]')` |

   (`\|` is only the escape of this table; the file has `|`.) "Online" is the runner's status, not whether it is busy: an online runner that is busy keeps the job in its queue, as today. When the token is missing or the API call fails, `n` is 0 and the run goes hosted on a public repo; on a private repo the API is not called. The result:

   | Started by | Private repo | Public repo |
   |---|---|---|
   | pull request from a fork | own | hosted |
   | pull request from a branch of this repo | own | own when its runner is online, else hosted |
   | push to main | own | own when its runner is online, else hosted |
   | by hand, `auto` | own | own when its runner is online, else hosted |
   | by hand, `own` | own | own |
   | by hand, `hosted` | hosted (billed) | hosted |

   The `pick` job itself runs on `ubuntu-latest`: free on a public repo; while private it is billed Linux minutes (at most a minute per run).

2. **The manual choice.** `workflow_dispatch:` in each of the three files gets:

   ```yaml
     workflow_dispatch:
       inputs:
         runner:
           description: 'Runner: auto (own when online, else GitHub), own (self-hosted) or hosted (GitHub; billed while the repo is private)'
           type: choice
           options: [auto, own, hosted]
           default: auto
   ```

   Use: `gh workflow run ci-x64.yml -f runner=hosted`.
3. **No cancelling across runners.** The group becomes `ci-${{ github.ref }}${{ inputs.runner == 'hosted' && '-hosted' || '' }}`, and the same suffix for `ci-x64-` and `ci-windows-`. `cancel-in-progress: true` stays.
4. **Unchanged.** Job names (`ci-mac` is the required check, 2071; the new `pick` check is not required), timeouts, steps, permissions, `continue-on-error` of Windows, no artifact upload (494), no npm cache. The only secret in the three files is `RUNNER_STATUS_TOKEN`, only in the `GH_TOKEN` line of `pick`; the real job gets no secret. `release.yml` and `agents-bump.yml` are not touched: releases stay on our own runners.
5. **Comments.** The header of each of the three files says: on a public repo a run uses our own runner when it is online and GitHub's otherwise, a PR from a fork always runs hosted, and the approval setting, not this file, protects our machines (a PR can edit this file). The sentence "do not point this at a public fork" in `ci-windows.yml` is replaced by that.
6. **`docs/ci-runner.md`** gets a section `## GitHub-hosted runners (slice 191)` with the result table of rule 1, the manual command, the token of M0 (what it may do, how to renew it), and the go-live steps M2-M5 below. "Mac Mini down for long" says a public repo falls back by itself, and a private one with `gh workflow run ci.yml -f runner=hosted`. It also says: before approving an outside PR's run, read its changes under `.github/`, `scripts/`, `package.json` and `package-lock.json`, and never approve a run whose diff names `self-hosted` or `RUNNER_STATUS_TOKEN`.

## Interfaces

The workflow input of rule 2, the `pick` job's output `runner` (`own` or `hosted`), and the repository secret `RUNNER_STATUS_TOKEN`. No TypeScript changes.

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
- **P10** (2026-12-18, decision 2183; amends P1, P5 and P6) Prefer our own runners when they are online, on pull requests and on pushes to main, and fall back to hosted; releases stay on our own runners, with the Mac Mini building the Mac release. PRs from forks stay hosted, so P2 (2157) is unchanged. The manual input gets `auto` as its default.
- Decisions 2225 and 2226 (waldo, 2026-12-19, after the review) amend this spec: the real job always runs after `pick` (`if: ${{ !cancelled() }}`), its first step fails when `needs.pick.result` is not `success`, and only an explicit `own` output picks our runner (`runs-on: ${{ needs.pick.outputs.runner == 'own' && fromJSON('[...]') || '<hosted label>' }}`, replacing the `== 'hosted'` form of rule 1); probe P-1 runs before landing, M1 agreed. The code and `tests/ciWorkflow.test.ts` are the reference where this text differs.

## Tests (Red first)

All in `tests/ciWorkflow.test.ts`, on the file texts it already reads:

- For each of the three files: the text contains its exact `runs-on` line of rule 1, the line `needs: pick`, and `runs-on: ubuntu-latest` for `pick`.
- For each of the three files: exactly two lines contain `runs-on:`.
- For each of the three files: it contains the exact `FORK:` line of rule 1 and `LABEL: <its label>` from the table of rule 1.
- For each of the three files: the `run:` block of `pick` equals the block of rule 1 (the same text in all three).
- For each of the three files: it contains `options: [auto, own, hosted]` and `default: auto`.
- For each of the three files: the concurrency group is the exact string of rule 3 and the next line is `cancel-in-progress: true` (replaces the two regex assertions).
- `release.yml` and `agents-bump.yml`, comments stripped: no match for `/macos-\d|windows-20\d\d|ubuntu-latest|inputs\.runner/` (replaces "uses no GitHub-hosted macOS runner in either workflow").
- For each of the three files, comments stripped: exactly one line contains `secrets.`, and it is `GH_TOKEN: ${{ secrets.RUNNER_STATUS_TOKEN }}`.
- The `pick` script, run by the test with `bash` on a fake `gh` first on PATH that prints a given count: (`auto`, public, not a fork, count 1) gives `runner=own`; (`auto`, public, count 0) gives `hosted`; (`auto`, public, `gh` exits 1) gives `hosted`; (`auto`, public, fork, count 1) gives `hosted`; (`own`, public, fork) gives `hosted`; (`auto`, private, fork) gives `own` without calling `gh`; (`hosted`, private) gives `hosted`. The test writes `GITHUB_OUTPUT` to a scratch file and reads `runner=` from it. Skipped on Windows (the CI job there has no `bash` on PATH guarantee); it runs on the Mac jobs.
- The assertions on the old literal `runs-on` lines of the three files are replaced; those on `release.yml` stay.

**Mutation:** in the `run:` block of `ci.yml`, change `[ "$FORK" = true ]` to `[ "$FORK" = false ]`; the `run:` block equality test of `ci.yml` and the case (`auto`, public, fork, count 1) must fail.

## Probe P-1 (before landing, after M1)

From the slice branch: `gh workflow run <file> --ref <branch> -f runner=hosted` for the three files. Record in the PR per run: the link, the runner image from the log, the result, the minutes, and whether smoke warned `could not hide the window`. `CI` must pass. While the repo is private `auto` never calls the API, so P-1 cannot show the fallback; the first public run does (M5). A failing test on `CI x64` or `CI Windows` that main also fails does not stop the slice (1501); any other failure stops it as blocked, with the log lines, and is not worked around.

## Smoke

No app code changes, so no app launch on this Mac. P-1 launches the app on the fake SDK on the hosted runners.

## Manual steps for waldo

- **M0** Before landing: create a fine-grained personal access token for the repository `waldo1001/waldo.Dozer` only, with the repository permission Administration: Read-only and nothing else, and store it with `gh secret set RUNNER_STATUS_TOKEN -R waldo1001/waldo.Dozer`. Check it with `GH_TOKEN=<token> gh api repos/waldo1001/waldo.Dozer/actions/runners --jq '.runners[].name'` (three names). waldo does this himself; an agent never creates, reads or stores the token.
- **M1** Before P-1: agree to the billed minutes. The worst case, all three at their timeout, is about $4.32 (2 x 30 min macOS, 60 min Windows).
- **M2** Go-live day: wait until no job runs, then stop the runners. Mac Mini: `pm2 stop claunes-ci-runner`. Gunter: `./svc.sh stop` on the Intel Mac, and the runner service on the Windows PC. Settings > Actions > Runners must show all three offline.
- **M3** Make the repo public. Then Settings > Actions > General: choose "Require approval for all external contributors", save, reload the page and check it is still selected.
- **M4** Start the three runners again.
- **M5** Open a small PR from a branch: with the three runners online, each `pick` log says `runner: own` and the checks run on our machines. Stop one runner (for example `pm2 stop claunes-ci-runner`), push to the PR again: that workflow's `pick` says `runner: hosted` and it runs on its hosted image; start the runner again. Then have an account that is not a collaborator open a PR from a fork: its runs must wait for approval, and once approved every `pick` says `runner: hosted`. If any of these fails, do M2 again and leave the runners off.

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
