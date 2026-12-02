---
slice: 136
title: Signed Intel zip in a release
parts: 136
owns.136: tests/releaseIntelSign.test.ts
edits.136: .github/workflows/release.yml, tests/ciWorkflow.test.ts, .claude/skills/claunes-release/SKILL.md, docs/slices/STATUS.md
---

# Slice 136: Signed Intel zip in a release

`now`. Depends on: nothing open (53c, 1415, 1416, 1566 are in place). Decisions: 444, 494, 1404, 1415, 1416, 1501, 1566; 1579-1587 (P1-P9 below).
Owns: `tests/releaseIntelSign.test.ts`. Edits: `.github/workflows/release.yml`, `tests/ciWorkflow.test.ts`, `.claude/skills/claunes-release/SKILL.md`.

## Goal

A release carries a Developer ID signed, notarized and stapled Intel Mac zip (`waldo.Claunes.Agents-X.Y.Z-intel.zip` + `.sha256`),
signed on the Mac Mini with the same certificate as the arm64 zip. Gunter's Intel Mac only builds; the certificate and the
notarization secrets never reach it. The Intel app moves between the two Macs through the GitHub release itself, never through an
Actions artifact or cache (the quota that failed 0.18.0 and 0.18.1). As a side effect the in-app updater and `deploy.sh` on an Intel
Mac can accept the Intel zip, because it now passes their team and Gatekeeper checks.

Out of scope: changes to the updater (`src/main/updates/**`) or `deploy.sh` (both already pick `-intel.zip` and verify it), the
Windows zip, the unsigned `-intel.zip` already in v0.19.6 (left as it is), the `publish` job (not one line changes), a universal
binary, and `CI x64`.

## Verified against the code (2026-12-02, e03ef4f)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The `intel` job builds an ad hoc app on `claunes-x64`, zips it as `waldo.Claunes.Agents-$VERSION-intel.zip` and uploads it + `.sha256` to the release with `--clobber`; no secrets | `.github/workflows/release.yml:142-182` | Rename its zip to `-intel-unsigned.zip` (P1); otherwise unchanged. |
| `publish` imports the certificate into a temporary keychain in `RUNNER_TEMP`, pins Apple's intermediates by hash, sets `IDENTITY` and `KEYCHAIN`, and deletes the keychain in an `if: always()` step | `release.yml:62-91`, `release.yml:136-140` | `sign-intel` copies that step verbatim (P5) and has the same clean-up step. |
| Secrets reach a step only through `env:`, never inline; a test enforces it for the whole file | `tests/ciWorkflow.test.ts:204-210` | `sign-intel` follows the same pattern; the test covers it unchanged. |
| `scripts/release.sh "$IDENTITY" --prepackaged <app>` signs an already packaged app with `scripts/sign-app.mjs`, takes the arch from `lipo`, writes `dist/mac/Claunes Agents.app` and `dist/waldo.Claunes.Agents-$VERSION-intel.zip` for x86_64, notarizes with `NOTARY_*` env and staples | `scripts/release.sh:1-60`, `:95-112` | No script change: `sign-intel` calls it exactly as 53c's `sign-x64` did. |
| `release.sh --prepackaged` refuses when `dist/mac/Claunes Agents.app` exists | `scripts/release.sh` ("refusing: $APP exists") | `actions/checkout` runs with its default `clean: true` (`git clean -ffdx`), which removes the ignored `dist/` that `publish` left in the same runner workspace. No extra step. |
| `release.sh` starts the signed x64 Codex and Copilot binaries only when `arch -x86_64 /usr/bin/true` works; otherwise prints "skipped starting the bundled Codex and Copilot..." and continues | `scripts/release.sh` (`RUN_BINARIES`) | `sign-intel` checks Rosetta first and fails without it (P6), so the skip never happens there. |
| `sign-app.mjs` signature parity with electron-builder was probed | `docs/SDK-FACTS.md` "Intel build (slice 53c, P-3)" (line 696) | No new probe for the options. |
| No release has ever had a Developer ID signed Intel zip: only v0.19.6 has an `-intel.zip`, and it is the unsigned one from the `intel` job | `gh release list` + `gh release view <tag> --json assets` over all 40 tags, 2026-12-02 | The first real release after landing is the proof (P9). |
| Slice 53c's `sign-x64` moved the app with `upload-artifact`/`download-artifact` | `git show ae82eac:.github/workflows/release.yml` (`build-x64`, `sign-x64`) | Reuse its steps except the artifact ones. |
| The updater picks the asset by exact name `-intel.zip` on x64 and rejects it unless `codesign --verify --deep --strict`, `TeamIdentifier=<team>` and `spctl -a -t exec` pass | `src/main/updates/asset.ts:5`, `src/main/updates/verify.ts:51-54`, `src/main/updates/helper.ts:74-80` | An unsigned `-intel.zip` in the release makes Intel updates fail with "unverified team"; hence the temporary name (P1). |
| `deploy.sh` picks `-intel.zip` on x86_64 and checks team `92A2K3Q7NH` | `scripts/deploy.sh` (`ZIP_SUFFIX="-intel"`, `TEAM_ID=92A2K3Q7NH`) | No change. |
| Runners: `macmini-claunes` (`claunes`, ARM64), `gunter-mac-intel` (`claunes-x64`, X64), `gunter-win` | `gh api repos/waldo1001/waldo.Claunes.Agents/actions/runners`, 2026-12-02 | `sign-intel` runs on `claunes`. Whether Rosetta is on the Mac Mini could not be checked from here: manual step M1. |
| Current Actions storage: 0 live artifacts, 0 caches; release assets do not count toward it | `gh api .../actions/artifacts`, `.../actions/cache/usage`, 2026-12-02 | The new guard test keeps `release.yml` free of artifacts and caches. |
| `gh release download <tag> -p <glob> -D <dir>` and `gh release delete-asset <tag> <name> --yes` exist | `gh release download --help`, `gh release delete-asset --help` | Used as written in Behaviour. |
| Existing tests: no job may `needs: intel` (`ciWorkflow.test.ts:183`); `sign-x64` is a forbidden job name (`:170`); the intel test expects `-intel.zip` (`:179`); the artifact test (`:186-189`) | `tests/ciWorkflow.test.ts:165-189` | Amend `:173-184` as in Tests; `:170` stays. |
| `actionlint` baseline on `release.yml`: two unknown-label findings (`claunes`, `claunes-x64`) and SC2046 in the certificate step | `actionlint .github/workflows/release.yml`, 2026-12-02 | Smoke ignores exactly those kinds. |

## Behaviour

### B1. The `intel` job (release.yml) uploads only the unsigned pair under a temporary name (P1)

In the step `Build the Intel zip (unsigned)`, `ZIP="waldo.Claunes.Agents-$VERSION-intel-unsigned.zip"`. The step `Add the Intel zip to the release` becomes:

```yaml
      - name: Add the unsigned Intel zip to the release
        env:
          GH_TOKEN: ${{ github.token }}
          GH_REPO: ${{ github.repository }}
        run: gh release upload "$TAG" "dist/waldo.Claunes.Agents-$VERSION-intel-unsigned.zip" "dist/waldo.Claunes.Agents-$VERSION-intel-unsigned.zip.sha256" --clobber
```

Nothing else in the job changes. It still has no `secrets.`.

### B2. A new job `sign-intel` (P8), placed directly after `intel` and before `windows`

```yaml
  sign-intel:
    # Slice 136: signs, notarizes and staples the Intel zip on the Mac Mini, so the certificate never reaches the Intel Mac.
    # The app comes and goes through the release itself, never an Actions artifact or cache (decisions 1416, 494).
    # Nothing needs this job: the arm64 release never waits for the Intel Mac (decision 1501). Re-run alone: gh run rerun <id> --failed.
    needs: intel
    runs-on: [self-hosted, claunes]
    timeout-minutes: 60
    permissions:
      contents: write
    steps:
```

Steps, in this order, with these exact names:

1. `actions/checkout` and `actions/setup-node` with the same pinned SHAs, `ref: ${{ env.TAG }}`, `node-version: 24` and the
   `# No cache: npm...` comment, as in `publish`.
2. `Check tag matches VERSION`: verbatim copy of the step in `publish`.
3. `Check Rosetta` (P6):
   ```
   arch -x86_64 /usr/bin/true || { echo "::error::Rosetta is not installed on the Mac Mini; run softwareupdate --install-rosetta --agree-to-license"; exit 1; }
   ```
4. `- run: npm ci`
5. `Download the unsigned Intel zip` (P7), env `GH_TOKEN: ${{ github.token }}` and `GH_REPO: ${{ github.repository }}`:
   ```
   IN="$RUNNER_TEMP/in"
   rm -rf "$IN" && mkdir -p "$IN"
   U="waldo.Claunes.Agents-$VERSION-intel-unsigned.zip"
   gh release download "$TAG" -p "$U" -p "$U.sha256" -D "$IN"
   (cd "$IN" && shasum -a 256 -c "$U.sha256")
   ditto -x -k "$IN/$U" "$IN"
   test -d "$IN/Claunes Agents.app"
   ```
6. `Import signing certificate`: the `env:` and `run:` of the `publish` step of that name, **byte for byte** (P5).
7. `Sign and notarize`: the same `env:` (the six `NOTARY_*` secrets) and the same `if [ -n "$NOTARY_KEY_P8" ]...fi` block as
   `publish`'s `Build, sign and notarize`, then:
   ```
   scripts/release.sh "$IDENTITY" --prepackaged "$RUNNER_TEMP/in/Claunes Agents.app"
   rm -f "$RUNNER_TEMP/notary.p8"
   ```
8. `Verify`:
   ```
   APP="dist/mac/Claunes Agents.app"
   ZIP="waldo.Claunes.Agents-$VERSION-intel.zip"
   xcrun stapler validate "$APP"
   spctl -a -vv -t exec "$APP"
   scripts/check-bundle-arch.sh "$APP" x86_64
   cd dist && shasum -a 256 "$ZIP" > "$ZIP.sha256"
   ```
9. `Publish the signed Intel zip`, env `GH_TOKEN` and `GH_REPO` as in step 5:
   ```
   ZIP="dist/waldo.Claunes.Agents-$VERSION-intel.zip"
   for f in "$ZIP" "$ZIP.sha256"; do test -s "$f" || { echo "::error::missing $f"; exit 1; }; done
   gh release upload "$TAG" "$ZIP" "$ZIP.sha256" --clobber
   U="waldo.Claunes.Agents-$VERSION-intel-unsigned.zip"
   gh release delete-asset "$TAG" "$U" --yes
   gh release delete-asset "$TAG" "$U.sha256" --yes
   ```
   The upload comes before both deletes (P2: a release never loses its only Intel zip).
10. `Clean up keychain`, `if: always()`:
    ```
    [ -n "${KEYCHAIN:-}" ] && security delete-keychain "$KEYCHAIN" || true
    rm -f "$RUNNER_TEMP/notary.p8" "$RUNNER_TEMP/cert.p12"
    rm -rf "$RUNNER_TEMP/in"
    ```

### B3. Failure and rerun (P2)

- Any failure in `sign-intel` leaves the `-intel-unsigned.zip` pair in the release and no `-intel.zip`. Only `sign-intel` is red;
  `publish` and `windows` are not affected.
- `gh run rerun <id> --failed` reruns `sign-intel` alone (the `intel` job succeeded, so its upload is still in the release).
- A failure in step 9 after the upload but during the deletes leaves both pairs; the rerun then fails at step 5 if the unsigned
  `.zip` is already gone. The release skill names the manual fix: `gh release delete-asset vX.Y.Z <name> --yes` for any leftover
  `-intel-unsigned` asset. No code handles this.

### B4. The header comment of release.yml

Replace the two lines starting `# The intel job (amends 1415)` with:

```
# The intel job (amends 1415) builds the ad hoc Intel Mac app on the Intel Mac runner (claunes-x64) and adds it as -intel-unsigned.zip
# (+ .sha256); sign-intel (slice 136) then signs, notarizes and staples it on the Mac Mini and replaces that pair with -intel.zip
# (+ .sha256). Both follow when the Intel Mac picks the job up; nothing waits for them. Re-run alone with gh run rerun <id> --failed.
```

### B5. The claunes-release skill (`.claude/skills/claunes-release/SKILL.md`) (P3)

- Step 3: replace the bullet `- A release needs only the Mac Mini runner online. There is no Intel asset in a release (decision 1415); the Intel Mac only runs CI x64.` with:
  `- A release needs only the Mac Mini runner online. The Intel zip follows in the jobs intel (Gunter's Intel Mac) and sign-intel (the Mac Mini, slice 136); never wait for them, like windows.`
- Step 3, the sentence about `gh run watch --exit-status`: "it includes the `windows` job" becomes "it includes the `windows`, `intel` and `sign-intel` jobs".
- Step 4: after the Windows sentence add:
  `The Intel pair (waldo.Claunes.Agents-X.Y.Z-intel.zip and .zip.sha256, signed and notarized) is added by sign-intel after the Intel Mac built it; until then the release may show waldo.Claunes.Agents-X.Y.Z-intel-unsigned.zip (+ .sha256). Do not wait for it; report which of the two pairs the release holds.`
- "When a run fails": add two bullets:
  - `Only intel or sign-intel failed or was dropped (the Mac assets are out): re-run alone, gh run rerun <id> -R waldo1001/waldo.Claunes.Agents --failed. An -intel-unsigned pair still in the release means sign-intel did not finish; the release is complete without it.`
  - `sign-intel fails at Check Rosetta: waldo runs softwareupdate --install-rosetta --agree-to-license on the Mac Mini, then re-run. sign-intel fails at Download after a partly finished earlier run: delete the leftover -intel-unsigned assets with gh release delete-asset vX.Y.Z <name> --yes.`

## Interfaces

No TypeScript and no script interface changes. The only new names are the job `sign-intel`, the asset name pattern
`waldo.Claunes.Agents-<VERSION>-intel-unsigned.zip` (+ `.sha256`) and the step names in B2.

## Decisions

Followed: 444 (Mac Mini signs), 494 and 1416 (no Actions artifact), 1404 (Codex and Copilot checks in release.sh), 1501 (nothing
waits for the Intel Mac), 1566 (the `intel` job; amended by P1 and P4).

- **P1** (decision 1579; waldo, 2026-12-02): the `intel` job uploads the unsigned zip as `-intel-unsigned.zip` (+ `.sha256`); `sign-intel` uploads the signed `-intel.zip` (+ `.sha256`) and then deletes the unsigned pair. The updater and `deploy.sh` never see an unsigned `-intel.zip`. Amends 1566 ("builds an unsigned ad-hoc zip (`-intel.zip`...)").
- **P2** (decision 1580; waldo, 2026-12-02): when `sign-intel` fails, the unsigned pair stays in the release (Gunter can install by hand); the deletes run only after the signed upload.
- **P3** (decision 1581; waldo, 2026-12-02): the release skill never waits for `intel` or `sign-intel`; it reports which Intel pair the release holds, and "When a run fails" gets the rerun lines.
- **P4** (decision 1582; waldo, 2026-12-02): one part, `136`: workflow, tests and skill text together. Amends 1566's "no job needs it": only `sign-intel` needs `intel`, and no job needs `sign-intel`.
- **P5** (decision 1583; waldo, 2026-12-02): the certificate import is copied verbatim into `sign-intel`; `publish` is not touched; a test asserts the two copies are identical.
- **P6** (decision 1584; waldo, 2026-12-02): `sign-intel` requires Rosetta on the Mac Mini and fails with the B2 step 3 message without it, so the signed x64 Codex and Copilot binaries are always started before publishing. One-time manual install by waldo (M1).
- **P7** (decision 1585; waldo, 2026-12-02): `sign-intel` checks the downloaded unsigned zip with `shasum -a 256 -c` against its `.sha256` before importing the certificate.
- **P8** (decision 1586; waldo, 2026-12-02): the job is named `sign-intel`; `sign-x64` stays a forbidden job name.
- **P9** (decision 1587; waldo, 2026-12-02): the first real release after landing is the proof of `sign-intel`; no dispatch on an old tag and no manual signing run beforehand. A failure there is a FIX on this slice via `gh run rerun <id> --failed`.

## Tests (Red first)

New file `tests/releaseIntelSign.test.ts` (reads `.github/workflows/release.yml` as text with `readFileSync`; copies the `code()`
comment filter and the `job(name)` helper of `tests/ciWorkflow.test.ts:19` and `:156-162`; one more helper `step(jobText, name)`
returns the text from `- name: <name>` to the next `\n      - ` or the end of the job):

1. `sign-intel runs on the Mac Mini after intel`: `job('sign-intel')` contains `needs: intel\n` and `runs-on: [self-hosted, claunes]`, and does not contain `claunes-x64`.
2. `nothing needs sign-intel, and only sign-intel needs intel`: `release` does not match `/needs:\s*\[?[^\n]*\bsign-intel\b/`; `release.replace(job('sign-intel'), '')` does not match `/needs:\s*\[?[^\n]*\bintel\b/`; `job('publish')` does not match `/^\s+needs:/m`.
3. `intel uploads only the unsigned pair`: `job('intel')` contains `-intel-unsigned.zip"` and `-intel-unsigned.zip.sha256"` on the `gh release upload` line, does not match `/-intel\.zip/`, and does not contain `secrets.`.
4. `sign-intel checks Rosetta before anything else`: `job('sign-intel')` contains `arch -x86_64 /usr/bin/true` and `Rosetta is not installed on the Mac Mini; run softwareupdate --install-rosetta --agree-to-license`; index of `name: Check Rosetta` < index of `npm ci` < index of `name: Import signing certificate`.
5. `sign-intel downloads from the release and checks the sha before signing`: contains `gh release download "$TAG" -p "$U" -p "$U.sha256"` and `shasum -a 256 -c "$U.sha256"`; index of `name: Download the unsigned Intel zip` < index of `name: Import signing certificate`.
6. `the certificate import is the same in publish and sign-intel`: `step(job('publish'), 'Import signing certificate')` === `step(job('sign-intel'), 'Import signing certificate')`.
7. `sign-intel signs the prepackaged app, verifies and publishes the signed pair`: contains `scripts/release.sh "$IDENTITY" --prepackaged "$RUNNER_TEMP/in/Claunes Agents.app"`, `xcrun stapler validate "$APP"`, `spctl -a -vv -t exec "$APP"`, `scripts/check-bundle-arch.sh "$APP" x86_64`, `-intel.zip"`, `--clobber`.
8. `the unsigned pair is deleted only after the signed upload`: in `step(job('sign-intel'), 'Publish the signed Intel zip')`, index of `gh release upload` < first index of `gh release delete-asset`; it contains `delete-asset "$TAG" "$U" --yes` and `delete-asset "$TAG" "$U.sha256" --yes`; index of `name: Verify` < index of `name: Publish the signed Intel zip` < index of `name: Clean up keychain`.
9. `sign-intel always removes its keychain and the downloaded app`: `step(job('sign-intel'), 'Clean up keychain')` contains `if: always()`, `security delete-keychain "$KEYCHAIN"` and `rm -rf "$RUNNER_TEMP/in"`.
10. `release.yml moves nothing through Actions artifacts or caches`: `code(release)` contains none of `upload-artifact`, `download-artifact`, `actions/cache`, and does not match `/^\s+cache:/m`.

Edits to `tests/ciWorkflow.test.ts`:

- `:173-184` (`has the optional intel job...`): rename to `has the optional intel job only after publish, unsigned (decisions 1566, slice 136)`; replace `expect(intel).toContain('-intel.zip')` with `expect(intel).toContain('-intel-unsigned.zip')`; remove the line `expect(release).not.toMatch(/needs:\s*\[?[^\n]*\bintel\b/)` (now test 2 of the new file); keep the rest.
- `:165` title: add `sign-intel` (`...; windows, intel and sign-intel follow it (decisions 1415, 1416, 1566, slice 136)`); add `expect(job('sign-intel')).toContain('runs-on: [self-hosted, claunes]')`. `:170` stays as it is.

**Mutation:** in the `intel` job, upload `dist/waldo.Claunes.Agents-$VERSION-intel.zip` instead of `-intel-unsigned.zip` (and rename the `ZIP=` line to match). Test 3 (`intel uploads only the unsigned pair`) must fail. Restore after.

## Smoke

No app change, so no app launch. From the worktree:

```
npx vitest run tests/releaseIntelSign.test.ts tests/ciWorkflow.test.ts
npm run typecheck
actionlint -ignore 'label "claunes' -ignore 'SC2046' .github/workflows/release.yml
```

All three exit 0. `actionlint` before this slice reports only those two kinds (baseline in the table), so any other finding is new.
Do not push a tag, dispatch `release.yml` or call `gh release` against the real repo from the slice (P9).

### Manual steps for waldo

- **M1 (before the first release after landing):** on the Mac Mini, `arch -x86_64 /usr/bin/true && echo ok`; if it fails,
  `softwareupdate --install-rosetta --agree-to-license`. Without it `sign-intel` fails at `Check Rosetta` (by design, P6).
- **M2 (the proof, P9):** at the next release, once `sign-intel` is green: `gh release view vX.Y.Z -R waldo1001/waldo.Claunes.Agents`
  lists `-intel.zip` + `.sha256` and no `-intel-unsigned` asset, and the job log has `status: Accepted` and `source=Notarized Developer ID`.
  Gunter then installs it on his Intel Mac with `scripts/deploy.sh --version X.Y.Z` (team and Gatekeeper checks pass). A red
  `sign-intel` is a FIX round on this slice, not a failed release.

## Files

- Owned: `tests/releaseIntelSign.test.ts` (new).
- Edited: `.github/workflows/release.yml` (B1, B2, B4; `publish` and `windows` untouched), `tests/ciWorkflow.test.ts` (the two
  edits under Tests), `.claude/skills/claunes-release/SKILL.md` (B5), `docs/slices/STATUS.md` (the row).

## Done when

The tests above are green and were red first, the mutation is recorded, the smoke commands exit 0, the STATUS row says done,
`claunes-reviewer` returned LAND, and the part landed on main. M1 and M2 are waldo's and do not block landing.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
