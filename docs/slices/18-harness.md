# Slice 18: Harness (CI, release, deploy)

Two slices that run in parallel, disjoint files: **18a** CI, release workflow, secrets, version bump; **18b** deploy to this Mac
and the single-instance guard. Decisions: 4 (private repo), 7 (signing), 22 (quit guard), 43, 44, 45, 67, 80, and **81 to 85**
(this harness, in `DECISIONS.md`). Model: the harness of waldo.Claunes (`../waldo.Claunes/scripts/{deploy,release,setup-release-secrets}.sh`,
`.github/workflows/*.yml`, `.claude/skills/claunes-{release,deploy}`): copy its shape, keep this repo's rules.

## Goal

Every push to `main` builds, tests, packages and launches the app on CI. A tag `v<VERSION>` produces a Developer ID signed, notarized
GitHub Release. `scripts/deploy.sh` installs that release into `/Applications/Claunes Agents.app` on waldo's Mac, verified, without ever
quitting, killing or doubling the copy he is working in. Two skills drive it: `claunes-release` and `claunes-deploy`.

## Verified against the code (2026-11-05, commit 9ade149)

| Fact | Where | Consequence |
|---|---|---|
| The repo is **private** (decision 4): anonymous `curl` to the GitHub API and release assets fails | `gh repo view` | `deploy.sh` downloads with `gh release download` / `gh api` (waldo's `gh` is logged in); the Swift script's `curl` is not portable |
| No repository secrets exist here; the Swift repo has `MACOS_CERT_P12`, `MACOS_CERT_PASSWORD`, `NOTARY_KEY_P8`, `NOTARY_KEY_ID`, `NOTARY_ISSUER` | `gh secret list` | The release workflow has never run; waldo sets the secrets with the ported script (same cert, same API key, team `92A2K3Q7NH`) |
| The login keychain holds one `Developer ID Application: Dynex (92A2K3Q7NH)`; no `notarytool` keychain profile | `security find-identity` | Local signing works (`build-app-copy.sh` uses it); notarization only on CI or with the API key file |
| `scripts/release.sh` builds into `dist/` and already checks `package.json` version = `VERSION` | | Keep it; CI uses it. `dist/` is never the running app (CLAUDE.md) |
| `scripts/build-app-copy.sh` is tested by spawning zsh on scratch dirs (`tests/buildAppCopyScript.test.ts`); `--adhoc`, `--builds-dir`, `--dry-run`, `BUILD_COPY_STAMP`, Finder-based trash, `running_from()` by `pgrep -f` | | The pattern for every script test in this slice |
| `scripts/smoke.sh` takes `SMOKE_APP`, sets `CLAUNES_TEST_COPY=1`, own `--user-data-dir`, hides the window (warns if System Events refuses), prints `document.body.innerText` via `scripts/read-window.mjs`, kills only its pid | | CI smoke = `SMOKE_APP` + `CLAUNES_FAKE_SDK=1` and grep the text |
| Test copy strings: title `Claunes Agents — TEST COPY`, banner `Test copy — not your real app`; the fake SDK shows a `Fake SDK` badge | `src/shared/testCopy.ts`, `overview/Slots.tsx` | CI asserts on the banner text |
| `src/main/index.ts` runs `registerAllIpc()`, `getDb()`, `sweepRunFiles('start')` at module top level, before `app.whenReady()`; no `requestSingleInstanceLock` anywhere | | A second instance would sweep the first one's run files (decision 80): the lock must be taken **before** any of that |
| The app has a quit guard (decision 22): a quit while sessions work opens a dialog and waits | `overview/quitGuard.ts` | A scripted quit can block; `deploy.sh` waits with a timeout and never kills |
| The bundled CLI lives at `Contents/Resources/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude` and prints `2.1.318 (Claude Code)` for `--version` | `electron-builder.yml` (asarUnpack), SDK-FACTS | A cheap CI check that unpacking worked, with no login |
| Vitest picks up `tests/**/*.test.ts` under Electron's Node with a scratch `CLAUNES_HOME` | `vitest.config.mts` | Script tests go there |

## Roles (decision 86)

This spec was written by Fable. 18a and 18b are coded by `claunes-coder` (Sonnet) in worktrees `../waldo.Claunes.Agents-wt/harness-ci`
and `.../harness-deploy`, reviewed by `claunes-reviewer` (Opus), and land only on `LAND`. The role files, `docs/slices/TEMPLATE.md` and
`tests/workflowFiles.test.ts` are already on `main`.

## Slice 18a: CI, release, secrets, version

### `.github/workflows/ci.yml`

Keep the current steps (checkout, node 24 with npm cache, `npm ci`, `typecheck`, `test`, `build`) and add, in this order:

1. Top: `workflow_dispatch`, `concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }`, `permissions: { contents: read }`.
2. **Package:** `scripts/build-app-copy.sh --adhoc` (writes `builds/<stamp>/mac-arm64/Claunes Agents.app`; nothing runs on a runner, nothing to prune).
   Capture the path: `APP=$(ls -d builds/*/mac-arm64/Claunes\ Agents.app)`; `echo "APP=$APP" >> "$GITHUB_ENV"`.
3. **Bundle check:** `plutil -lint "$APP/Contents/Info.plist"`; `test -x "$APP/Contents/MacOS/Claunes Agents"`; `codesign --verify --deep --strict "$APP"`;
   the bundled CLI (path above) `--version` prints the SDK's CLI version (compare with `node -p "require('@anthropic-ai/claude-agent-sdk/package.json').version"`,
   both strings must contain the same `x.y.z`); the version in `Info.plist` (`plutil -extract CFBundleShortVersionString raw`) equals `VERSION`.
4. **Smoke:** `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_APP="$APP" scripts/smoke.sh 9333 | tee smoke.txt`, then
   `grep -q 'Test copy — not your real app' smoke.txt && grep -q 'Fake SDK' smoke.txt`. A System Events warning is tolerated (the script only warns);
   a missing banner fails the job.
5. **Artifact:** `ditto -c -k --keepParent "$APP" "builds/waldo.Claunes.Agents-$(cat VERSION)-${GITHUB_SHA::7}-unsigned.zip"`, `actions/upload-artifact@v7`,
   `retention-days: 14`.

### `.github/workflows/release.yml`

Port the two improvements of the Swift workflow, nothing else changes:

- `workflow_dispatch` with input `tag` (required); `TAG: ${{ inputs.tag || github.ref_name }}`; `actions/checkout@v7` with `ref: ${{ env.TAG }}`.
- Publish step: `if gh release view "$TAG" >/dev/null 2>&1; then gh release upload "$TAG" "${FILES[@]}" --clobber; else gh release create …; fi`.

### `scripts/setup-release-secrets.sh`

Copy the Swift script verbatim except: default repo `waldo1001/waldo.Claunes.Agents`, header comment names this repo. No test (keychain export and
`gh secret set` are manual by nature); the slice runs `zsh -n` on it. **Running it is waldo's manual step** (it prompts for the keychain export and needs
the `AuthKey_<KEYID>.p8` and issuer id); the final report says so.

### `scripts/bump-version.sh X.Y.Z [--root <dir>]`

Validates `^[0-9]+\.[0-9]+\.[0-9]+$`, refuses when the working tree under `--root` (default: the repo) has uncommitted changes to `VERSION`,
`package.json` or `package-lock.json`, writes `VERSION` (single line, no `v`), runs `npm version X.Y.Z --no-git-tag-version` in `--root` (updates
`package.json` and `package-lock.json`), prints the three files and the next commands (`git commit -am "Release X.Y.Z"`, `git tag vX.Y.Z`, push).
`--root` exists for the tests (a scratch dir with a minimal `package.json`, `package-lock.json` and `VERSION`, initialised as a git repo).

### Tests (Red first)

- `tests/version.test.ts`: `VERSION`, `package.json` `version` and `package-lock.json` `version` (top-level and `packages[""]`) are equal.
- `tests/bumpVersionScript.test.ts` (spawn `zsh` like `buildAppCopyScript.test.ts`): a bad version string exits 2 and changes nothing; a good one writes all three files;
  a dirty `VERSION` in the scratch repo is refused; `--root` outside a git repo is refused.
- `tests/ciWorkflow.test.ts`: parse both workflow files (the `yaml` package is not a dependency: do not add one; read the text) and assert the invariants that
  protect the running app and the secrets: `ci.yml` never calls `npm run app` or `scripts/release.sh`, contains `build-app-copy.sh --adhoc`, `SMOKE_APP=`,
  `CLAUNES_FAKE_SDK=1`, `upload-artifact`; `release.yml` contains `--clobber`, `workflow_dispatch`, `Check tag matches VERSION`, `delete-keychain`, and no
  `echo` of a `secrets.` value.
- One mutation: drop `--adhoc` from `ci.yml`, the workflow test must fail; restore.

### `.claude/skills/claunes-release/SKILL.md`

Port the Swift skill with: `npm test && npm run typecheck && npm run build` as the local gate, `-R waldo1001/waldo.Claunes.Agents` everywhere, the
version bump through `scripts/bump-version.sh`, secrets check listing the five names, the Release run watch, verification (`gh release view`, log grep for
`status: Accepted|source=Notarized`), then "install with the `claunes-deploy` skill". Add one hard rule: **inside a Claunes session (`CLAUNES_AGENTS_SESSION=1`)
the release is cut and verified, and the deploy ends with the quit-and-open instruction; the skill never quits the app.**

### Docs

`README.md` "CI/CD" section (replace the two release paragraphs): CI steps, release steps, the five secrets and the setup script, `bump-version.sh`.
`CLAUDE.md`: in "Build and test", add `scripts/bump-version.sh`, and the sentence "CI packages and smoke-launches the app; a tag `v$(cat VERSION)` releases."
`docs/slices/STATUS.md`: row 18a.

### Smoke

Push the branch and run CI on it (`gh run watch`), which exercises steps 2 to 5 for real on a runner: that is this slice's smoke. Locally only the tests.
If the runner's smoke step cannot read the window (no `page` target on the debugging port), stop with the log excerpt: it is a decision for waldo whether
to keep the launch step (decision 83 says yes; report what blocks it).

## Slice 18b: deploy and single instance

### `scripts/deploy.sh`

```
scripts/deploy.sh [--version X.Y.Z] [--zip <file>] [--local] [--dest <dir>] [--builds-dir <dir>] [--quit] [--no-launch] [--prune-only] [--dry-run]
```

Modelled on `../waldo.Claunes/scripts/deploy.sh` (read it first; keep its SIGPIPE-safe `codesign -dv` capture), with these rules (decisions 81, 82):

1. **Source.** Default: the latest release of `waldo1001/waldo.Claunes.Agents` via `gh api repos/…/releases/latest --jq .tag_name`; `--version X.Y.Z` names the tag.
   Download both assets with `gh release download vX.Y.Z -R … -p "waldo.Claunes.Agents-X.Y.Z.zip" -p "waldo.Claunes.Agents-X.Y.Z.zip.sha256" -D "$WORK"`.
   `--zip <file>` uses a local zip (and its sibling `.sha256` when present) and makes no network call. `--local` runs `scripts/build-app-copy.sh` (Developer ID,
   not notarized) and installs its output; it skips the SHA-256 and Gatekeeper checks, keeps the team check, and prints "local build, not notarized".
   `DEPLOY_NO_NETWORK=1` makes any `gh` call fail at once (tests).
2. **Verify** (release and `--zip`): `shasum -a 256 -c` against the `.sha256`; `ditto -x -k`; `codesign --verify --deep --strict`; `TeamIdentifier=` in
   `codesign -dv` output equals `92A2K3Q7NH` (`DEPLOY_TEAM_ID` overrides, tests only; printed as a warning when set); `spctl -a -t exec` accepts it
   (`DEPLOY_SKIP_GATEKEEPER=1` skips, tests only, loud warning); `CFBundleShortVersionString` equals the requested version when one was given.
   Any failure: message and exit 1, nothing installed.
3. **Stage.** Copy the verified bundle to `<builds>/release-<version>/mac-arm64/Claunes Agents.app` (`--builds-dir` defaults to the repo's `builds/`; must be
   named `builds`, as `build-app-copy.sh` requires). A re-run for the same version that finds the staged bundle verifies it again (steps 2 minus SHA-256) and
   skips the download.
4. **Install** into `<dest>/Claunes Agents.app` (`--dest` default `/Applications`). If any process runs from the target path (`pgrep -f` on the path, the
   `running_from()` of `build-app-copy.sh`): with `--quit` and **not** inside a session, ask politely once (`osascript -e 'tell application "<target path>" to quit'`, by path, never by bundle id: a test copy
   shares the id, decision 84), then wait up to 60 s (the app may be showing its quit guard); still running, or no `--quit`, or
   `CLAUNES_AGENTS_SESSION=1`: print
   `Claunes Agents is running from <target>. Quit it (Cmd+Q; it asks about working sessions), then run: scripts/deploy.sh --version X.Y.Z`
   and exit 3. **Never `kill`, never `pkill`, never overwrite a running bundle.** When free: previous install → Trash through Finder (the `trash_build`
   approach; never `rm -rf`), `ditto` the staged bundle in, `lsregister -f`, print the installed version.
5. **Launch** with `open "$TARGET"` unless `--no-launch`; never when `CLAUNES_AGENTS_SESSION=1` or when any copy of the app is running (pgrep for
   `Claunes Agents.app/Contents/MacOS/Claunes Agents`): print the `open` command instead, as `build-app-copy.sh` does.
6. **Prune** at the end (and alone with `--prune-only`): every `<builds>/release-*` folder except the one just installed goes to the Trash when nothing runs
   from it; same guards as `trash_build` (under `builds/`, name matches `^release-[0-9]+\.[0-9]+\.[0-9]+$`, not a symlink).
7. `--dry-run`: does the download and verification, then prints the plan as lines `would trash: <path>`, `would quit`, `would install: <target>`,
   `would launch`, and changes nothing. With `--prune-only --dry-run`, only `would trash:` lines.

### Single instance (decision 84)

In `src/main/index.ts`, first thing after the imports: `const primary = app.requestSingleInstanceLock()`. When false: `log('info', 'app', 'another copy runs
on this data dir; quitting')` and `app.quit()`, and **nothing else runs** (move the module body into `function main(): void` called only when `primary`).
When true: `app.on('second-instance', () => { const w = allWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus() } else createWindow() })`.
The lock is keyed on Electron's `userData` path. Verify in the smoke that `--user-data-dir` (which every test copy sets) really changes the key; if it does
not, read the `--user-data-dir=` switch from `process.argv` and `app.setPath('userData', value)` before requesting the lock, and record that in `README.md`.

### Tests (Red first; `tests/deployScript.test.ts`, spawn `zsh` on scratch dirs)

Fixture helper `tests/fakes/fakeAppBundle.ts`: writes `<dir>/Claunes Agents.app/Contents/Info.plist` (`CFBundleShortVersionString` as given,
`CFBundleIdentifier be.waldo.claunes.agents`) and `Contents/MacOS/Claunes Agents` (a zsh script `sleep 30`), runs `codesign --force --deep --sign - <app>`,
zips with `ditto -c -k --keepParent`, writes `<zip>.sha256` with `shasum -a 256`. Every test passes `--dest <scratch>`, `--builds-dir <scratch>/builds`,
`--zip`, `DEPLOY_NO_NETWORK=1`, `DEPLOY_SKIP_GATEKEEPER=1` and `DEPLOY_TEAM_ID='not set'` (an ad-hoc signature has no team), and never `--quit`.

1. A corrupted `.sha256` → exit 1, output mentions `SHA-256`, `<dest>` stays empty.
2. `DEPLOY_TEAM_ID=92A2K3Q7NH` against the ad-hoc fixture → exit 1, "not signed by team", nothing installed.
3. Happy path, empty dest: exit 0; the installed `Info.plist` has the version; the staged bundle exists under `builds/release-<v>`; stdout has the `open` line
   when `CLAUNES_AGENTS_SESSION=1` is set in the env, and `would launch` is absent with `--no-launch`.
4. A copy "runs" from the target (spawn `zsh -c 'sleep 30; true' "<dest>/Claunes Agents.app/Contents/MacOS/Claunes Agents"`, as the build-app-copy test does)
   → exit 3, output contains `Quit it`, no `would trash`, no install; the staged bundle exists. Kill the sleeper, re-run with `--version <v>` and **no**
   `--zip` (and `DEPLOY_NO_NETWORK=1`): installs from the stage, exit 0.
5. `--quit` with `CLAUNES_AGENTS_SESSION=1` and the sleeper running → exit 3, output does not contain `would quit`; `--quit --dry-run` without the marker →
   output contains `would quit` and nothing is installed.
6. Previous install present, `--dry-run` → `would trash: <dest>/Claunes Agents.app`, `would install:`; the previous bundle is untouched.
7. `--prune-only --dry-run` with `release-1.0.0`, `release-1.0.1`, `20261105-090000` and `notes` under `builds/`, a sleeper running from `release-1.0.0`:
   lists only `release-1.0.1`.
8. `--dry-run --version 9.9.9` with `DEPLOY_NO_NETWORK=1` and no stage → exit 1 with a message naming `waldo.Claunes.Agents-9.9.9.zip` (the download it
   would have made).

One mutation: make `running_from` always false; test 4 must fail; restore.

### `.claude/skills/claunes-deploy/SKILL.md`

Port the Swift skill: the source table (`latest`, `--version`, `--local`), the verification it refuses to bypass, and the report (`defaults read … CFBundleShortVersionString`,
`codesign -dv … | grep TeamIdentifier`, `spctl -a -vv -t exec`). Add: **when `CLAUNES_AGENTS_SESSION=1` is set, never pass `--quit`; end with the quit-and-open
instruction the script prints, and say that the session resumes in the new copy.** Outside a session, `--quit` is allowed and the user is told the app restarts.

### Docs

`README.md`: a "Deploy" paragraph after "CI/CD" (what `deploy.sh` verifies, the staging rule, `--quit`); the single-instance behaviour under the app description.
`CLAUDE.md`, "Working on Claunes from inside Claunes": one bullet, "`scripts/deploy.sh` installs a release into `/Applications`; from inside a session it stages
and tells waldo to quit and reopen; it never quits or kills the app." `docs/slices/STATUS.md`: row 18b.

### Smoke

Scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `--dest` in scratch, `CLAUNES_FAKE_SDK=1`, never `/Applications`, never `--quit`:

1. `scripts/build-app-copy.sh --adhoc` → a bundle; `ditto` it to a zip, `shasum` it, `scripts/deploy.sh --zip <zip> --dest <scratch> --builds-dir <scratch>/builds
   --no-launch` with the two test env vars → installed; `SMOKE_APP=<scratch>/Claunes Agents.app CLAUNES_FAKE_SDK=1 scripts/smoke.sh 9334` shows the banner.
2. Single instance: with `SMOKE_KEEP=1` leave copy A running (user-data-dir `X`); launch the same bundle again with `--user-data-dir=X` and `CLAUNES_TEST_COPY=1`:
   the second process exits within 5 s and A still answers on its port; launch with `--user-data-dir=Y`: both run. Kill only the pids you started.
3. Never run `deploy.sh` without `--dest` in this slice. The real `/Applications` install is waldo's manual step after the first release.

## Files

**18a owns:** `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `scripts/setup-release-secrets.sh`, `scripts/bump-version.sh`,
`.claude/skills/claunes-release/**`, `tests/version.test.ts`, `tests/bumpVersionScript.test.ts`, `tests/ciWorkflow.test.ts`.

**18b owns:** `scripts/deploy.sh`, `.claude/skills/claunes-deploy/**`, `tests/deployScript.test.ts`, `tests/fakes/fakeAppBundle.ts`, the single-instance
change in `src/main/index.ts`.

**Shared, one block each, both slices:** `README.md` (own paragraph), `CLAUDE.md` (own line), `docs/slices/STATUS.md` (own row). `DECISIONS.md` is already
written for this slice; append only if a probe changes something (dated, numbered after 85).

## Done when

README rules (tests, typecheck, build, smoke per slice, STATUS, commit `Slice 18a: …` / `Slice 18b: …` on main). The final reports list waldo's manual
steps: 18a → run `scripts/setup-release-secrets.sh <issuer-id> <AuthKey_KEYID.p8>`, then cut `0.1.0` with the `claunes-release` skill; 18b → the first
`scripts/deploy.sh` into `/Applications` once a release exists, and the quit-and-open switch.
