---
slice: 137
title: Ensure the Electron binary before packaging
parts: 137
owns.137: scripts/ensure-electron.mjs, tests/ensureElectron.test.ts
edits.137: scripts/build-app-copy.sh, tests/buildAppCopyScript.test.ts, docs/slices/STATUS.md
---

# Slice 137: Ensure the Electron binary before packaging

`queued`. Depends on: nothing open (fixes the first real run of slice 136). Decisions: 1501, 1566, 1579-1588; P1-P2 below are decisions 1589-1590. One part.

## Goal

`scripts/build-app-copy.sh` makes sure the Electron binary is in `node_modules/electron/dist` before `electron-builder` runs, downloading
it when missing, and stops with a clear message when it cannot. The `intel` release job (and any fresh checkout that packages without
running the tests first) then builds instead of failing with `The specified electronDist does not exist`.

Out of scope, by name: `release.yml` (the `intel` job needs no change: it calls `build-app-copy.sh`), `scripts/release.sh`,
`scripts/build-windows.mjs`, the Electron version, npm's `allowScripts` warnings, the 0.20.1 release itself (P2, after landing).

## Verified against the code (2026-12-02, commit after 0.20.0)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The `intel` job of v0.20.0 failed in `Build the Intel zip (unsigned)`: `⨯ The specified electronDist does not exist: …/node_modules/electron/dist`, three times | Release run 46869050270, job 143425052546 log | The binary was never downloaded on that runner checkout |
| Electron 45.2.3 has no install script; `node_modules/electron/index.js` downloads the binary (`Downloading Electron binary...`, `install.js`) on the first `require('electron')` when `dist/<path.txt>` is missing, and throws `Electron failed to install correctly. …` when that fails | `node_modules/electron/index.js:7-16, 24-50`; `node_modules/electron/package.json:3, 15` (only a `bin`) | `node -e "require('electron')"` from the repo root fetches it |
| `electron-builder.yml` packages from `electronDist: node_modules/electron/dist` | `electron-builder.yml:5` | Without that folder packaging cannot work |
| `publish` and `CI x64` run `npm test` before packaging; the test runner requires `electron`, and the `CI x64` log of edc57b3 shows `Downloading Electron binary...` in its test step | `.github/workflows/release.yml:61`; `scripts/run-tests.mjs:19`; CI x64 run 46868704142 | That is why those jobs work: by accident of order |
| The `intel` job runs `npm ci` then `scripts/build-app-copy.sh --adhoc`, no tests | `.github/workflows/release.yml:166-169` | The fix in `build-app-copy.sh` covers it (P1) |
| `build-app-copy.sh` (zsh, `set -euo pipefail`) does `cd "$ROOT"`, `npm run build`, then `build_once` with 3 tries of `electron-builder` | `scripts/build-app-copy.sh:1, 18, 90-108` | The ensure step goes between `npm run build` and `build_once` |
| The 0.19.6 `-intel.zip` was uploaded on 2026-12-02 07:27, after its release run (2026-12-01 14:22) | `gh release view v0.19.6 --json assets` | The `intel` job never built a zip before 0.20.0 |
| `tests/buildAppCopyScript.test.ts` reads the script text for source checks and runs it with `--check-only`/`--prune-only` | `tests/buildAppCopyScript.test.ts:94-100` | A source check for the new call goes there |

## Behaviour

1. **Helper** (`scripts/ensure-electron.mjs`, ESM, no dependencies): exports `ensureElectron({ load, exists, distDir, log })` and, when run
   as a script, calls it with the real values: `load = () => createRequire(import.meta.url)('electron')` resolved from the repo root,
   `exists = fs.existsSync`, `distDir = <root>/node_modules/electron/dist`, `log = console.log`.
   1. `load()`; a throw ends with exit 1 and stderr `Electron binary missing and could not be downloaded: <error message>`.
   2. `exists(distDir)` false: exit 1 and stderr `Electron binary missing: <distDir>`.
   3. Else stdout `Electron binary: <the path load() returned>` and exit 0.
   `ensureElectron` returns `{ ok: true, path }` or `{ ok: false, message }`; only the script part writes and exits.
2. **Call** (`build-app-copy.sh`): directly after `npm run build` and before `build_once`, the line `node scripts/ensure-electron.mjs`
   (run from `$ROOT`, so `set -e` stops the script on exit 1). Nothing else in the script changes.

## Interfaces

```js
// scripts/ensure-electron.mjs
/** Slice 137 (P1): makes sure node_modules/electron/dist exists before packaging; Electron 45 downloads it on the first require. */
export function ensureElectron({ load, exists, distDir }) // -> { ok: true, path: string } | { ok: false, message: string }
```

## Decisions

Follows 1501 (only `CI` gates), 1566 and 1579-1588 (the Intel jobs). New, asked of waldo on 2026-12-02 (released as decisions 1589-1590):

- **P1** (decision 1589) The fix goes into `scripts/build-app-copy.sh` (with a small helper), so every caller gets the Electron binary before packaging, not only the `intel` release job. waldo: as recommended.
- **P2** (decision 1590) After this slice lands, 0.20.1 is released the normal way so Intel Macs get the first signed Intel zip; a re-run of v0.20.0 would use the old tag. waldo: as recommended.

## Tests (Red first)

- `tests/ensureElectron.test.ts` E1: `load` returns `/x/Electron`, `exists` true → `{ ok: true, path: '/x/Electron' }`.
- E2: `load` throws `Error('no net')` → `{ ok: false, message: 'Electron binary missing and could not be downloaded: no net' }`.
- E3: `load` returns a path, `exists(distDir)` false with `distDir = '/r/node_modules/electron/dist'` → `{ ok: false, message: 'Electron binary missing: /r/node_modules/electron/dist' }`.
- E4: `load` is called before `exists` (call order recorded): a download must happen before the folder is checked.
- E5: running `node scripts/ensure-electron.mjs` in the repo (binary present after `npm ci` + tests) exits 0 and prints `Electron binary: `.
- `tests/buildAppCopyScript.test.ts` (edit) B1: the script text contains `node scripts/ensure-electron.mjs`, after `npm run build` and before the first `build_once` call (index order).

**Mutation:** in `ensureElectron`, skip the `exists(distDir)` check (return ok right after `load`); E3 must fail.

## Smoke

```
scripts/build-app-copy.sh --adhoc        # log must show `Electron binary: `; prints the builds/<stamp> folder
CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_APP="<that folder>/mac-arm64/Claunes Agents.app" scripts/smoke.sh
```

`smoke.sh` packages with `npm run app` by default (`scripts/smoke.sh:4-5, 22`), so the smoke launches the `build-app-copy.sh` bundle
through `SMOKE_APP` instead. Then, in a scratch clone
(`git clone` of the branch into a temp dir, `npm ci`, no tests): `scripts/build-app-copy.sh --adhoc --builds-dir <scratch>/builds` must
download Electron and package (the failure of the v0.20.0 `intel` job, reproduced and fixed). No `~/.claude`, no real account,
no `/Applications`, never the running app; no tag, no release.

### Manual steps for waldo

1. After landing: release 0.20.1 (P2). The `intel` job must pass `Build the Intel zip (unsigned)`, `sign-intel` must end green, and the
   release must list `-intel.zip` + `.sha256` and no `-intel-unsigned` file (slice 136 M2).

## Files

- Owned: `scripts/ensure-electron.mjs`, `tests/ensureElectron.test.ts`.
- Edits: `scripts/build-app-copy.sh` (one line, rule 2), `tests/buildAppCopyScript.test.ts` (B1), `docs/slices/STATUS.md`.

## Done when

`npm test`, `npm run typecheck`, smoke green; `STATUS.md` row 137 `done`; `claunes-reviewer` returns LAND; landed through a PR after `CI`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
