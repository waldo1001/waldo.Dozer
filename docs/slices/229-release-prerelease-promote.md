---
slice: 229
title: Release as pre-release, smoke, promote
parts: 229
depends: 223, 225
owns.229: tests/releasePromote.test.ts, scripts/verify-release-asset.sh
edits.229: .github/workflows/release.yml, .claude/skills/dozer-release/SKILL.md
---

# Slice 229: Release as pre-release, smoke, promote

`queued`. Depends on: 223 (environment), 225 (`mock-turn.mjs`). Decisions: 406, 1416, 1501, 2247, 2600-2619 (2609, 2610, 2616, 2617). Owns: see the frontmatter.

## Goal

Every release (2617, also one waldo starts by hand) is first published as a GitHub pre-release, which the updater and `deploy.sh` do not see. A job downloads that exact signed and
notarized asset, checks Gatekeeper and the staple, launches it as a test copy and runs the mock turn of 225 on it; only then a job promotes the release
to latest. A failure leaves it a pre-release, and the run says why. The skill documents the rollback.
Out of scope: who tags (230), Intel and Windows signing changes.

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The updater looks up `repos/<repo>/releases/latest` | `src/main/updates/service.ts:225` | A pre-release is invisible to users until promoted |
| `deploy.sh` looks up `releases/latest` too | `scripts/deploy.sh:175` | Same for waldo's own install |
| `publish` creates the release with `gh release create ... --generate-notes --verify-tag`, or uploads `--clobber` to an existing one | `.github/workflows/release.yml` step `Publish GitHub Release` | `--prerelease` is added only on create; a re-run of an existing pre-release stays one until promoted |
| `intel`, `sign-intel` and `windows` add assets after `publish`; nothing waits for Intel (1501) | `release.yml` jobs | Promotion waits for `verify` and `windows` (2616) |
| `scripts/smoke.sh` accepts `SMOKE_APP` and a scratch `DOZER_HOME` | `scripts/smoke.sh:3-6` | The verify job launches the downloaded app this way |

## Behaviour

1. `publish`: `gh release create` gets `--prerelease`. Nothing else in the job changes.
2. New job `verify` (`needs: publish`, `runs-on: macos-26`, `timeout-minutes: 45`, permissions `contents: read`, no environment, no secret):
   `scripts/verify-release-asset.sh "$TAG"` downloads `waldo.Dozer-<v>.zip` and `.sha256` with `gh release download` into scratch, checks the sha256,
   unzips with `ditto -x -k`, runs `xcrun stapler validate`, `spctl -a -vv -t exec`, `scripts/check-bundle-arch.sh <app> arm64`, a smoke launch with a
   scratch `DOZER_HOME` (no `DOZER_FAKE_SDK`, the test copy banner must show), then `node scripts/mock-turn.mjs --app <app>`. Exit 0 only when all pass;
   every failure prints `verify-release-asset: <step> failed` and exits 1.
3. New job `promote` (`needs: [verify, windows]` (2616), permissions `contents: write`, `GITHUB_TOKEN`): `gh release edit "$TAG" --prerelease=false --latest`.
4. When `verify` or `windows` fails, `promote` does not run; the release stays a pre-release. A re-run (`gh run rerun <id> --failed`) promotes once they pass.
5. The release skill: section `## Pre-release, verify, promote (slice 229)` with the three states and section `## Rollback`:
   demote a bad latest with `gh release edit vX.Y.Z --prerelease` (users who have not updated see the previous release as latest again); users already on it
   get a fix forward: revert on main, a new patch version, a normal release. Never delete a release or a tag (2613, no hard deletes).

## Interfaces

```
scripts/verify-release-asset.sh <tag>     # exit 0 verified, 1 a step failed, 2 bad arguments
```

## Decisions

Followed: 2609, 2610, 2613, 2616 (promote waits for `windows`, never for Intel), 2617 (every release takes this path).

## Tests (Red first)

- `tests/releasePromote.test.ts`: `release.yml` `gh release create` line contains `--prerelease`.
- job `verify` exists, `needs: publish`, has no `environment:` and no `secrets.`.
- job `promote` `needs` holds `verify` and `windows` and runs `gh release edit "$TAG" --prerelease=false --latest`.
- `verify-release-asset.sh` with no argument exits 2 (spawned).
- **Mutation:** drop `verify` from `promote.needs`: the third test fails. Restore.

## Smoke

`scripts/verify-release-asset.sh v1.2.0` on waldo's Mac or a runner (downloads the published 1.2.0 asset into scratch, launches a test copy): exit 0.
Never `/Applications`, never the running app, scratch `DOZER_HOME` only.

## Manual steps for waldo

- M1 Read the first release that goes through this path: the release shows `Pre-release` until `promote` ran.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter. Edits: `release.yml` (one flag, two jobs), two release skill sections.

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
