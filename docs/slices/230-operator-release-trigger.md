---
slice: 230
title: Operator bump autopilot and release trigger
parts: 230a, 230b
depends: 228, 229
owns.230a: .github/workflows/operator-release.yml, scripts/operator-release.mjs, scripts/lib/operatorRelease.mjs, tests/operatorRelease.test.ts, tests/operatorReleaseWorkflow.test.ts
owns.230b: .claude/skills/bump-autopilot/SKILL.md, tests/bumpAutopilotSkill.test.ts
edits.230b: .claude/skills/github-watch/SKILL.md
---

# Slice 230: Operator bump autopilot and release trigger

`queued`. Depends on: 228, 229. Decisions: 975, 2016, 2112, 2251, 2252, 2600-2619 (2608, 2609, 2612, 2613, 2618, 2619). Owns: see the frontmatter.

## Goal

230a: a workflow `operator-release.yml` that, only when every commit on main since the last `v*` tag is a bump merge by the Dozer App (2608), opens a
release PR (next patch version, changelog lines), merges it through the App with the same head-SHA discipline as 228, waits for `CI` on main, and creates
the tag `vX.Y.Z` with the App token, which starts `release.yml` (229 then pre-releases, verifies and promotes).
230b: the operator's skill `bump-autopilot`, run on a schedule after the bump workflow: release the bot's CI, run the Claude re-read (226) and its
reviewer, start `bump-merge.yml` (228) per green PR, start `operator-release.yml` when 2608 holds, follow the release run, and report to waldo.
Out of scope: minor or major versions (always a patch), releases that contain anything but bumps.

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `scripts/bump-version.sh X.Y.Z` turns `## Unreleased` into the version and sets `VERSION`, `package.json`, `package-lock.json` | `scripts/bump-version.sh` | The release PR touches exactly those four files |
| Release 1.1.0 touched one more file (`tests/guideLinks.test.ts`) | `git show --stat f2d699f` | A release PR with any other file is refused; such a release stays with waldo |
| The changelog line for a Claude bump reads `Claude sessions run on Agent SDK A (bundled Claude Code B).` | `CHANGELOG.md:9,36` | Generated in that form; no Codex or Copilot version line exists in `CHANGELOG.md` (`grep -niE 'codex\|copilot' CHANGELOG.md`), so their forms are those of 2619 |
| Copilot versions are `PINNED_COPILOT_SDK_VERSION` and `PINNED_COPILOT_RUNTIME_VERSION` | `src/main/copilot/runtime.ts:8,10` | The Copilot line names both |
| Tags pushed with `GITHUB_TOKEN` start no workflow; an App installation token does | GitHub Actions docs, "Triggering a workflow from a workflow" | The tag is created with the App token, after 223's ruleset lets the App create `v*` tags |
| `release.yml` checks the tag against `VERSION` | `release.yml` step `Check tag matches VERSION` | The tag is created only on the release PR's merge commit |
| The watch approves the bot's waiting CI runs (`ci release pr-<n>`) | `scripts/github-watch.mjs:782-800` | 230b reuses that command |

## Behaviour

230a:
1. `operator-release.yml`: `on: workflow_dispatch` (no inputs), `concurrency: operator-release`, `permissions: {}`, every job `runs-on: ubuntu-latest` (decision 2630). Job `check` (`GITHUB_TOKEN`, `contents: read`,
   `pull-requests: read`): `node scripts/operator-release.mjs check` lists the commits of `<last v* tag>..origin/main`; each must be a squash merge whose PR
   (`GET commits/{sha}/pulls`) is a bump PR merged by the App's bot (`merged_by.login` = `<app-slug>[bot]`, from `vars.DOZER_APP_SLUG`). At least one; else
   exit 1 `operator-release: <sha> is not a bump merge` or `nothing to release`.
2. Job `release` (`needs: check`, `environment: dozer-app`): mints the App token (228's `appToken.mjs`), creates branch `release/X.Y.Z` (patch + 1), runs
   `scripts/bump-version.sh X.Y.Z` after writing the changelog lines of 2619 into `## Unreleased`, one per bumped provider (the newest version when one provider was bumped twice), commits `Release X.Y.Z` as the App, pushes, opens the PR, waits up
   to 45 min for `ci-mac` on its head, checks the file gate (only `VERSION`, `package.json`, `package-lock.json`, `CHANGELOG.md`; only version fields and the
   new changelog section changed), merges with `--squash --match-head-commit`, waits up to 45 min for `CI` on the merge commit on main, then creates the
   tag `vX.Y.Z` on that commit with `POST git/refs`. Any failure stops with `operator-release: <step> failed`; nothing is retried by the workflow.
230b:
3. Skill `bump-autopilot` (the repo operator on the Dynex account, Sonnet; the re-read's reviewer `dozer-reviewer` on Opus; 2618): every weekday 07:30 UTC (after the bump workflow at 05:00): for each open bump PR:
   `node scripts/github-watch.mjs ci release pr-<n>`; Claude: 226's `prepare`, re-read, `check-push`, reviewer, `mark`; when its checks are done,
   `gh workflow run bump-merge.yml -f pr=<n>`. When no bump PR is open and `operator-release.mjs check` passes locally, `gh workflow run operator-release.yml`,
   then follows `release.yml` to `promote`. Report: one message to waldo per run with merged PRs, PRs left for him and why, the release and its state.
4. The github-watch skill: bump PRs that the autopilot handles are listed as `autopilot` and get no watch verdict card (2112 stays for PRs the autopilot left).
5. The operator never merges, tags or approves with waldo's login, never dispatches anything but these two workflows and the watch's `ci release`.

## Interfaces

```
node scripts/operator-release.mjs check            # exit 0 releasable, 1 not; prints the next version and the changelog lines
```

## Decisions

Followed: 2608, 2609, 2612, 2613. waldo's answers of 2026-12-23 (decisions 2631-2633): P1 (decision 2631) always a patch version; P2 (decision 2632) the schedule 07:30 UTC on weekdays; P3 (decision 2633) the App's slug in
the repo variable `DOZER_APP_SLUG`. Followed: 2618 (who runs it), 2619 (changelog forms).

## Tests (Red first)

- `tests/operatorRelease.test.ts`: commits all bump merges by the App: releasable, next version `1.2.1` from `1.2.0`.
- one commit merged by `waldo1001`: not releasable, the message names its sha.
- no commit since the tag: `nothing to release`.
- the changelog line for `claude 0.3.355 -> 0.3.357` with CLI `2.1.357` reads `- Claude sessions run on Agent SDK 0.3.357 (bundled Claude Code 2.1.357).`
- the lines for `codex 0.178.0 -> 0.180.0` and copilot `1.0.34 -> 1.0.35` (runtime `1.0.113`) read `- Codex sessions run on Codex 0.180.0.` and `- Copilot sessions run on the Copilot SDK 1.0.35 (runtime 1.0.113).`
- the release PR file gate refuses `tests/guideLinks.test.ts`.
- `tests/operatorReleaseWorkflow.test.ts`: `release` has `environment: dozer-app`, `--match-head-commit`, no `--admin`; `check` has no `secrets.`.
- `tests/bumpAutopilotSkill.test.ts`: the skill names only `bump-merge.yml`, `operator-release.yml` and `ci release` as writes, and never `gh pr merge` or `--admin`.
- **Mutation:** let `check` accept `merged_by` of any `[bot]`: the second test (with `github-actions[bot]` as merger) fails. Restore.

## Smoke

`node scripts/operator-release.mjs check` on main (read-only): today exit 1 (main holds non-bump commits since v1.2.0). No dispatch in the smoke.

## Manual steps for waldo

- M1 Repo variable `DOZER_APP_SLUG`; the App bypass on the tag ruleset (228 M1).
- M2 The first autonomous release: read the report and the release's three states.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter. Edits: one paragraph of the github-watch skill.

## Done when

README rules, `STATUS.md` rows, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
