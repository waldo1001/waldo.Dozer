---
name: dozer-release
description: Ship a new waldo.Dozer version end to end - bump VERSION, push, wait for CI, tag, let GitHub build/sign/notarize the release, verify it, then install it on this Mac with dozer-deploy. Use for "release", "ship it", "publish a new version", "cut 0.1.0", or when CI or the Release workflow failed and needs diagnosing.
---

# Release waldo.Dozer

GitHub builds every release (`.github/workflows/release.yml`): typecheck, tests, Developer ID signing, notarization, stapling,
GitHub Release with zip + .sha256 (decision 81). Nothing is signed locally for a release. Invoking this skill is the user's
go-ahead to push the version tag; if no version was named, confirm the version before tagging. The repo is public (decision 2246);
still use `gh`, never anonymous `curl`.

**Hard rule: inside a Dozer session (`DOZER_SESSION=1`, until M5 also `CLAUNES_AGENTS_SESSION=1`) the release is cut and verified, and the deploy ends with the
quit-and-open instruction. This skill never quits, restarts or kills the app.**

## 1. Preconditions (stop and report if one fails)
- `git status` clean, on `main`, `git fetch` and up to date with `origin/main`.
- No pull request and no issue is open, a draft included (decision 2754): `node scripts/operator-release.mjs open-work` exits 0. Exit 1: stop before
  `bump-version.sh` and give waldo what it printed, with links. Never close, merge or change one to make a release possible.
- `npm test && npm run typecheck && npm run build` green locally.
- No landed slice still waits for waldo's own check (decision 1999). Run this in the repo root; it must print nothing:

  ```
  grep -l "^## Before release: waldo's check" docs/slices/*.md | while read -r f; do n=$(basename "$f" | cut -d- -f1)
    grep -E "^\| ${n}[a-z]? " docs/slices/STATUS.md | grep -E "^\|[^|]*\| *done" | grep -vE "Checked by waldo 20[0-9]{2}-[0-9]{2}-[0-9]{2}" | cut -d'|' -f2; done
  ```

  Each line it prints is a slice to check. Stop before `bump-version.sh`, name the slices, link the section "Before release: waldo's check" of their specs, and give waldo the
  `scripts/build-app-copy.sh` step. Write `Checked by waldo <YYYY-MM-DD>` in the row only after waldo says in chat that the slice is approved; never on your own judgement.
- Fixes that landed without waldo since the last tag (decision 2738). `<seconds>` is what the first command prints:

  ```
  git log -1 --format=%ct "$(git describe --tags --abbrev=0 --match 'v[0-9]*')"
  gh pr list -R waldo1001/waldo.Dozer --state merged --limit 1000 --json number,title,url,headRefName,mergedAt,mergedBy --jq '.[] | select(.mergedBy.login=="app/dozer-for-waldo-dozer" and (.headRefName|startswith("fix/")) and (.mergedAt|fromdateiso8601) > <seconds>) | "#\(.number) \(.title) \(.url)"'
  ```

  No line: go on. Otherwise show the lines to waldo as "landed without you", and go on only after his word.
- Latest CI on `main` green: `gh run list -R waldo1001/waldo.Dozer -w CI -b main -L 1`.
- Secrets present: `gh secret list -R waldo1001/waldo.Dozer --env release` shows MACOS_CERT_P12, MACOS_CERT_PASSWORD, NOTARY_KEY_P8,
  NOTARY_KEY_ID, NOTARY_ISSUER. Missing: stop and tell waldo (see "Tag and environment protection" below; never write a secret yourself from a session).

## 2. Version
- Current: `cat VERSION`. Changes since the last tag: `git log --oneline $(git describe --tags --abbrev=0)..HEAD`
  (no tag yet: the whole log).
- Pick semver from those commits (fix -> patch, feature -> minor) unless the user named one. Nothing since the last tag: stop.
- `## Unreleased` in `CHANGELOG.md` must hold what this release changes for the user; read it against `git log <last tag>..HEAD` and
  add what is missing, then commit `CHANGELOG.md` on its own (`bump-version.sh` refuses a dirty `CHANGELOG.md`). `scripts/bump-version.sh` turns it into the version's section and refuses when it is empty.
- `scripts/bump-version.sh X.Y.Z` (writes `VERSION`, `package.json`, `package-lock.json` together and moves `## Unreleased` of
  `CHANGELOG.md` to the new version's section; `tests/version.test.ts` pins the three), then `git commit -am "Release X.Y.Z"` and push `main`.
- Wait for that commit's CI: `gh run list -R waldo1001/waldo.Dozer -w CI -b main -L 1`, then
  `gh run watch <id> -R waldo1001/waldo.Dozer --exit-status`.

## 3. Tag and build
- `git tag vX.Y.Z && git push origin vX.Y.Z` (the tag must equal `v` + VERSION; the workflow checks).
- Find the run: `gh run list -R waldo1001/waldo.Dozer -w Release -L 1`, then
  wait for the Mac job, not for the whole run: poll
  `gh run view <id> -R waldo1001/waldo.Dozer --json jobs --jq '.jobs[]|select(.name=="publish")|.name+" "+.conclusion'`
  until it says `success` (a few minutes; notarization dominates), then for the job `promote` (see "Pre-release, verify, promote"). Any other non-empty conclusion (`failure`, `cancelled`, `skipped`) is a failed release: stop polling and go to "When a run fails". Do not use `gh run watch --exit-status` on the whole run: it includes the
  `windows`, `intel` and `sign-intel` jobs (slice 118a, slice 136), which follow after `publish` (`windows` and `intel` on GitHub's hosted runners, decision 2247); the run's overall status stays
  open meanwhile, and a failed `intel` or `sign-intel` is not a failed release (decisions 1402, 1408; a failed `windows` keeps it a pre-release): report it with `gh run rerun <id> --failed`.
- A release needs only the Mac Mini runner online. The Intel zip follows in the jobs `intel` (GitHub-hosted) and `sign-intel` (the Mac Mini, slice 136); never wait for them, like `windows` (which only `promote` waits for).
- Only the `CI` workflow gates a release (decision 1501): never wait for `CI x64` or `CI Windows` before tagging, and a red one of them never stops a release; mention it in the report.

## 4. Verify
- `gh release view vX.Y.Z -R waldo1001/waldo.Dozer` lists two assets: `waldo.Dozer-X.Y.Z.zip` and `.zip.sha256`. The Windows pair (`waldo.Dozer-X.Y.Z-win.zip` and `.zip.sha256`) is added after `publish` by the `windows` job on
  GitHub's hosted Windows runner (slice 118a, decision 2247) and comes a little later: `promote` waits for it.
  The Intel pair (`waldo.Dozer-X.Y.Z-intel.zip` and `.zip.sha256`, signed and notarized) is added by `sign-intel` after the `intel` job built it; until then the release may show `waldo.Dozer-X.Y.Z-intel-unsigned.zip` (+ `.sha256`). Do not wait for it; report which of the two pairs the release holds.
- Notarization accepted:
  `gh run view <id> -R waldo1001/waldo.Dozer --log | grep -E "status: Accepted|source=Notarized"`.

## Pre-release, verify, promote (slice 229)
Every release, also one waldo starts by hand, goes through three states (decisions 2609, 2616, 2617):
1. **Pre-release**: `publish` creates it with `--prerelease`. The updater and `scripts/deploy.sh` read `releases/latest`, which skips it.
2. **Verify**: the job `verify` (GitHub's hosted `macos-26`, no secret) runs `scripts/verify-release-asset.sh vX.Y.Z` on the published
   arm64 zip: sha256, staple, Gatekeeper, arch, a test-copy launch and the mock turn. A failed step prints `verify-release-asset: <step> failed`.
3. **Latest**: the job `promote` runs once `verify` and `windows` passed; it never waits for `intel` or `sign-intel`.
   Check: `gh release view vX.Y.Z -R waldo1001/waldo.Dozer --json isPrerelease --jq .isPrerelease` prints `false`.
- The release is done, and step 5 starts, only after `promote` passed. When `verify` or `windows` fails, it stays a pre-release: report the
  step, fix, then `gh run rerun <id> -R waldo1001/waldo.Dozer --failed`, which promotes once they pass. When the published build itself is
  bad, fix forward with a new patch version.
- `promote` passes `--latest` whatever tag it runs for: start the workflow by hand (`gh workflow run release.yml -f tag=...`) only for the
  newest tag, never for an older or a demoted one.

## Rollback
- Demote a bad latest: `gh release edit vX.Y.Z -R waldo1001/waldo.Dozer --prerelease`. Users who have not updated see the previous release as latest again.
- Users already on it get a fix forward: revert on `main`, a new patch version, a normal release.
- Never delete a release or a tag (decision 2613, no hard deletes).

## 5. Install locally
- Use the `dozer-deploy` skill (it runs `scripts/deploy.sh --version X.Y.Z`). Inside a session it stages the release and ends with
  the quit-and-open instruction for waldo; the session resumes in the new copy.

## Tag and environment protection (slice 223)
- Tag ruleset `v* tags: admin and the Dozer App only (decision 2611)`: only the Repository admin role (waldo) and, later, the Dozer
  GitHub App can create, move or delete a `v*` tag.
- Environment `release` (branch `main` and tags `v*`, no reviewers) holds the five secrets `MACOS_CERT_P12`, `MACOS_CERT_PASSWORD`,
  `NOTARY_KEY_P8`, `NOTARY_KEY_ID`, `NOTARY_ISSUER`. Only the jobs `publish` and `sign-intel`, and the manual `Sign check`, name it.
- `publish` fails at `Import signing certificate` with `MACOS_CERT_P12 is not set` -> the job did not get the environment or the secret was not moved.
- waldo sets or rotates these secrets himself, in Settings > Environments > `release`. `scripts/setup-release-secrets.sh` writes
  repository secrets, not environment secrets. The repository copies are removed after the first release with the environment passed (M3).

## Bump merges by the Dozer App (slice 228)
`.github/workflows/bump-merge.yml` (`gh workflow run bump-merge.yml -f pr=<n>`) merges a bump PR without waldo only when every gate of
decision 2602 holds for its head commit; otherwise it comments `Not merged automatically (decision 2602): ...` and the PR waits for waldo.
- **See them**: the merged PR's `merged_by` is the App's bot (`gh api repos/waldo1001/waldo.Dozer/pulls/<n> --jq .merged_by.login`).
- **Stop them** (waldo, in the GitHub settings): suspend the App installation, or remove its bypass entry on ruleset 29719454. A stopped App
  leaves bump PRs to waldo as before; no code change is needed.
- **Setting up `dozer-app`** (waldo): set `dozer-app`'s deployment branches to "selected: main" **before** adding the two secrets
  `DOZER_APP_ID` and `DOZER_APP_PRIVATE_KEY`. Without that rule any workflow on any branch that names the environment gets the key.
- A green check is not enough: the jobs are read from the Actions runs of their workflow files, and `package.json`, `package-lock.json`
  and the pinned-version files may change only in the bumped provider's versions.

## When a run fails
- `gh run view <id> -R waldo1001/waldo.Dozer --log-failed | tail -80`, then by step:
  - Check tag matches VERSION: delete the bad tag (`git push origin :refs/tags/vX.Y.Z && git tag -d vX.Y.Z`), fix, retag.
  - Import signing certificate: certificate expired or rotated -> waldo replaces the secrets of the environment `release` (see "Tag and environment protection").
  - Build, sign and notarize: `unable to build chain to self-signed root` means the Mac does not find Apple's intermediate certificate (seen on waldomacmini2, macOS 27.3; docs/ci-runner.md, "Check that a Mac can sign").
  - Notarize: `xcrun notarytool log <submission-id>` with the same API key shows Apple's reasons.
  - Only the `windows` job failed or was dropped (the Mac assets are out, the release stays a pre-release): re-run it alone, `gh run rerun <id> -R waldo1001/waldo.Dozer --failed`. Its first `run` step (after checkout and setup-node) is `gh --version`: if that fails, `gh` is not installed machine-wide on the PC (M0 of spec 118).
  - Only `intel` or `sign-intel` failed or was dropped (the Mac assets are out): re-run alone, `gh run rerun <id> -R waldo1001/waldo.Dozer --failed`. An `-intel-unsigned` pair still in the release means `sign-intel` did not finish; the release is complete without it.
  - `sign-intel` fails at `Check Rosetta`: waldo runs `softwareupdate --install-rosetta --agree-to-license` on the Mac Mini, then re-run. `sign-intel` fails at `Download the unsigned Intel zip` after a partly finished earlier run: delete the leftover `-intel-unsigned` assets with `gh release delete-asset vX.Y.Z <name> --yes`.
  - `Artifact storage quota has been hit`: a job uploads an Actions artifact again; release.yml must not (decision 1416, test `moves nothing through Actions artifacts`). Fix the workflow, then re-run for the tag; deleting artifacts or releases frees nothing for the current month.
  - Typecheck/Test: reproduce locally with `npm run typecheck` / `npm test`; fix through a normal slice.
- Re-run a fixed release for an existing tag:
  `gh workflow run release.yml -R waldo1001/waldo.Dozer -f tag=vX.Y.Z` (re-uploads the assets with `--clobber`).
  Never move a published tag to a different commit; bump to the next patch instead.
