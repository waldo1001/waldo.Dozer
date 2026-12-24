---
slice: 220
title: Hardening: homeGuard firmlink, probe-models env
parts: 220a, 220b
depends: 40, 207
owns.220a: tests/homeGuardFirmlink.test.ts
edits.220a: src/main/platform/homeGuard.ts
owns.220b: scripts/probe-models-env.ts, tests/probeModelsEnv.test.ts
edits.220b: scripts/probe-models.ts, docs/SDK-FACTS.md
---

# Slice 220: Hardening: homeGuard firmlink, probe-models env

`queued`. Depends on: 40 (Test copy home guard), 207 (Model families, the `--config-dir` mode of the models probe, 207b). Decisions: 2575-2577 (this slice), 258-263 and
291-293 (slice 40), 2137-2153 (the data folder move and `homeGuard`), 2319 and 2374 (slice 207). Owns: `tests/homeGuardFirmlink.test.ts`,
`scripts/probe-models-env.ts`, `tests/probeModelsEnv.test.ts`.

## Goal

Two hardening items left by reviewers. (1) On macOS a path through the Data volume, such as `/System/Volumes/Data/Users/<u>/.dozer`, is the same folder as
`/Users/<u>/.dozer` (a firmlink), but `realpath` does not turn one into the other, so the home guard and the guards built on `resolveDeep` accept it. After
220a such a spelling is refused like the plain one. (2) The models probe in `--config-dir` mode sets `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, which
hides a signed-in account's model catalog; after 220b it runs with the env a real session has.

Out of scope: `/.vol/<dev>/<ino>` and other spellings that are not the Data-volume prefix (P1), the probe's own identity check (it stays), any change to
what a session's env holds, Operators on symlinked or worktree folders (another spec), the Operators polish (slice 219).

## Verified against the code (2026-12-23, ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `homeRefusal` and `testOldHomeRefusal` compare lowercased strings from `resolveDeep` of the candidate and of `<home>/<name>` for `.dozer`, `.claunes`, `.claude`, `.clauth` | `src/main/platform/homeGuard.ts:21`, `:76-98`, `:101-120` | A firmlink spelling gives another string and passes |
| `resolveDeep(path, realpath)` puts the deepest existing ancestor through `realpath` and appends the missing tail | `homeGuard.ts:42-56` | The one place to normalise; every caller gets it |
| `realpathSync.native('/System/Volumes/Data' + homedir())` answers `/System/Volumes/Data/Users/waldo` unchanged, while `statSync` of it and of `homedir()` have the same `dev` and `ino` (`true`); `/System/Volumes/Data/private/tmp` also stays as is | `node -e` run in this session on macOS 25.6 (no file content read) | The gap is real; the identity check is how to tell the two spellings are one folder |
| `realpathSync.native('/.vol/<dev>/<ino>')` of the home throws `ENOENT` | same `node -e` run | `/.vol` spellings are not covered by a prefix rule (P1 accepts that) |
| Other callers of `resolveDeep`: `assertCodexHome` (`src/main/codex/env.ts:67-80`), `assertCopilotHome` (`src/main/copilot/env.ts:106`), `trashRefusal` (`src/main/spaces/deleteGuard.ts:30-52`), the archive files of a space delete (`src/main/spaces/deleteSpace.ts:80`) | `grep -rn resolveDeep src` | They pass only `realpath`, so the new optional parameters default for them and they need no edit |
| The models probe already refuses firmlink spellings by device and inode on its own (`idOf`, `identityChain`, `realFolderOverlapByIdentity`) | `scripts/probe-models.ts:99-153` | Stays (it also covers `/.vol`); its comment that `homeRefusal` misses the firmlink is updated |
| The probe sets the variable in both modes: `const childEnv = { ...sessionEnv, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }` | `scripts/probe-models.ts:207-208` | 220b drops it in `--config-dir` mode only (P2) |
| With the variable the signed-in account printed 5 alias rows and `signed-in: no`; without it 16 rows and `signed-in: yes`; a Claude session does not set it | `docs/SDK-FACTS.md:1152` | The reason for 220b; the last sentence of that line is replaced |
| `buildSessionEnv` refuses every `CLAUDE_CODE_*` name, so `sessionEnv` of `--config-dir` mode never holds the variable | `docs/slices/151-remote-control.md:49` (cites `src/main/profiles/env.ts:11-24, 89-97`) | `modelsChildEnv` still removes the key in that mode, as a guard |
| The probe has top-level code (it runs on import) | `scripts/probe-models.ts:155-250` | The env rule moves to a small importable file so a test can reach it |
| The existing `homeGuard` tests pass a fake `realpath` and posix paths such as `/h/.dozer` | `tests/homeGuard.test.ts:7-14` | The default `idOf` sees no `/System/Volumes/Data` prefix there, so they keep passing |
| CI tests run on macOS (`macos-26` or the self-hosted Mac); `tests/windowsGuards.test.ts` covers Windows rules on the Mac | `.github/workflows/ci.yml:73` | Real-filesystem firmlink tests are `it.skipIf(process.platform !== 'darwin')`; the rule itself is also tested with a fake `idOf` |

## Behaviour

### Part 220a: firmlink spellings in `homeGuard`

A1. New exports in `src/main/platform/homeGuard.ts`:
1. `FIRMLINK_DATA = '/System/Volumes/Data'`.
2. `defaultIdOf(path)`: `statSync(path)` (follows links) answers `` `${st.dev}:${st.ino}` ``; any throw answers `undefined`.
3. `stripFirmlink(path, idOf = defaultIdOf, platform = process.platform)`:
   - `platform !== 'darwin'`: `path` unchanged.
   - Otherwise, at most 4 rounds: when `path.toLowerCase()` starts with `FIRMLINK_DATA.toLowerCase() + '/'`, let `shorter = path.slice(FIRMLINK_DATA.length)`;
     if `idOf(path)` is not `undefined` and equals `idOf(shorter)`, `path = shorter` and go on; else stop. `FIRMLINK_DATA` itself and a path such as
     `/System/Volumes/DataX/a` are never changed.
   - Answers `path`.
A2. `resolveDeep(path, realpath, idOf = defaultIdOf, platform = process.platform)`: the line `return join(realpath(current), ...tail.reverse())` becomes
   `return join(stripFirmlink(realpath(current), idOf, platform), ...tail.reverse())`. The identity is checked on the deepest existing ancestor, so a
   missing tail under a firmlink spelling is covered too. When nothing exists it still answers the `resolve()`d path.
A3. `homeRefusal(env, homes, realpath = realpathSync.native, idOf = defaultIdOf, platform = process.platform)` and
   `testOldHomeRefusal(env, homes, realpath = realpathSync.native, idOf = defaultIdOf, platform = process.platform)` pass `idOf` and `platform` to every
   `resolveDeep` call. Texts do not change: `DOZER_HOME overlaps ~/<name>`, `DOZER_TEST_OLD_HOME overlaps ~/<name>`.
A4. No other file changes: `assertCodexHome`, `assertCopilotHome`, `trashRefusal` and `deleteSpace` get the rule through the defaults of `resolveDeep`.
A5. The header comment of `homeGuard.ts` gets one line: `Slice 220a: on macOS a /System/Volumes/Data spelling is the same folder as the plain path (a firmlink); resolveDeep drops the prefix when both have the same device and inode.`

### Part 220b: the models probe env

B1. New file `scripts/probe-models-env.ts` with `modelsChildEnv(sessionEnv, configDirMode)`:
   - `configDirMode === false`: `{ ...sessionEnv, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }` (the fixture mode keeps it, so 206a results stay comparable).
   - `configDirMode === true`: a copy of `sessionEnv` without the key `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` (removed if present), as a Claude session runs.
   - Imports nothing from the SDK.
B2. `scripts/probe-models.ts:207-208`: `const childEnv = modelsChildEnv(sessionEnv, configDir !== undefined)`, with the comment
   `// The fixture mode switches the CLI's other traffic off, as the other probes do; --config-dir runs as a session does: that variable hides the signed-in catalog (docs/SDK-FACTS.md, slice 220b).`
B3. The header of `probe-models.ts`: in the line at :6 nothing changes (it describes the fixture mode); in the `--config-dir` block add the bullet
   `- The child does NOT get CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC (slice 220b): with it the CLI hides the catalog of a signed-in account (docs/SDK-FACTS.md, "hides the catalog").`
   The comment at :100-101 (`... so the string checks of homeRefusal miss it; ...`) becomes
   `// Since slice 220a homeRefusal also refuses the /System/Volumes/Data spelling; this identity check stays for /.vol and other spellings, and for the scratch folder.`
B4. `docs/SDK-FACTS.md:1152`: the last sentence `The committed --config-dir mode still sets the variable: a follow-up changes that, until then use a copy of the probe without that line to read a signed-in account.`
   becomes `Since slice 220b the --config-dir mode no longer sets the variable; the fixture mode still does.` (keep the backticks of the original around `--config-dir`).

## Interfaces

```ts
// src/main/platform/homeGuard.ts (220a)
export const FIRMLINK_DATA = '/System/Volumes/Data'
export type IdOf = (path: string) => string | undefined
export function defaultIdOf(path: string): string | undefined
export function stripFirmlink(path: string, idOf?: IdOf, platform?: NodeJS.Platform): string
export function resolveDeep(path: string, realpath: (path: string) => string, idOf?: IdOf, platform?: NodeJS.Platform): string
export function homeRefusal(env: Record<string, string | undefined>, homes: string[], realpath?: (path: string) => string, idOf?: IdOf, platform?: NodeJS.Platform): string | null
export function testOldHomeRefusal(env: Record<string, string | undefined>, homes: string[], realpath?: (path: string) => string, idOf?: IdOf, platform?: NodeJS.Platform): string | null

// scripts/probe-models-env.ts (220b)
export function modelsChildEnv(sessionEnv: Record<string, string | undefined>, configDirMode: boolean): Record<string, string | undefined>
```

## Decisions

Follows 258-263 and 291-293 (slice 40: the home guard and its texts), 2137-2153 (`~/.dozer` and `~/.claunes` protected like `~/.claude` and `~/.clauth`),
2319 and 2374 (slice 207: the `--config-dir` mode runs as a session of that account). Asked of waldo on 2026-12-23:

- P1 (decision 2575) The firmlink gap is closed in `resolveDeep` (drop a leading `/System/Volumes/Data` when the shorter path has the same device and inode), so all six callers get it; `/.vol` spellings stay uncovered. (waldo: recommended option)
- P2 (decision 2576) `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` is dropped only in `--config-dir` mode; the fixture mode keeps it; SDK-FACTS line 1152 loses its "until then" sentence. (waldo: recommended option)
- P3 (decision 2577) Two slices: slice 219 (Operators UI and notes) and this one, with no shared files, so they may run in parallel. (waldo: recommended option)

## Tests (Red first)

Part 220a, `tests/homeGuardFirmlink.test.ts`. A fake `idOf` is a map from path to id; `same = (p) => p` as fake `realpath`:
- F1 `stripFirmlink('/System/Volumes/Data/Users/u/.dozer', idOf, 'darwin')` with both spellings mapped to `'1:2'` answers `/Users/u/.dozer`.
- F2 Different ids (`'1:2'` and `'1:3'`): unchanged.
- F3 `idOf` answers `undefined` for the shorter path (or for both): unchanged.
- F4 Same ids, `platform 'linux'` and `'win32'`: unchanged.
- F5 `stripFirmlink('/System/Volumes/Data', ...)` and `stripFirmlink('/System/Volumes/DataX/a', ...)` with every path mapped to the same id: unchanged.
- F6 Case variant `/system/volumes/data/Users/u` with the same ids answers `/Users/u`.
- F7 `resolveDeep('/System/Volumes/Data/Users/u/.dozer/new/x', same-but-throws-below-.dozer, idOf, 'darwin')` (realpath throws for `.../new` and `.../new/x`, answers the path for `.dozer`, `idOf` maps `/System/Volumes/Data/Users/u/.dozer` and `/Users/u/.dozer` to one id) answers `/Users/u/.dozer/new/x`.
- F8 `homeRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: '/System/Volumes/Data/Users/u/<name>/x' }, ['/Users/u'], same, idOf, 'darwin')` answers `DOZER_HOME overlaps ~/<name>` for each of `.dozer`, `.claunes`, `.claude`, `.clauth` (`idOf` maps each `<name>` folder's two spellings, and their parents, to one id per folder).
- F9 `homeRefusal` with `DOZER_HOME: '/System/Volumes/Data/Users/u'` (the home itself, which contains the real folders; home spellings mapped to one id) answers an overlap.
- F10 `testOldHomeRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: '/s/new', DOZER_TEST_OLD_HOME: '/System/Volumes/Data/Users/u/.claunes' }, ['/Users/u'], same, idOf, 'darwin')` answers `DOZER_TEST_OLD_HOME overlaps ~/.claunes`.
- F11 A scratch path `/System/Volumes/Data/private/tmp/scratch` with `idOf` mapping it and `/private/tmp/scratch` to one id: `homeRefusal` with homes `['/Users/u']` answers `null` (a firmlink spelling of a safe folder stays allowed).
- F12 (`it.skipIf(process.platform !== 'darwin')`, real files) `tmp = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-firmlink-')))`, `home = tmp/home` with folders `.dozer`, `.claude`, `.codex`: `homeRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: FIRMLINK_DATA + home + '/.dozer/x' }, [home])` answers `DOZER_HOME overlaps ~/.dozer`; `FIRMLINK_DATA + tmp + '/scratch'` answers `null`; `rmSync(tmp, { recursive: true, force: true })` after.
- F13 (darwin only, same fixture) `assertCodexHome(FIRMLINK_DATA + home + '/.codex', [home])` throws `Refusing to run Codex on`; `trashRefusal(FIRMLINK_DATA + home + '/.claude', { home, protectedDirs: [join(home, '.claude')], appPaths: [] })` answers `TRASH_REFUSED` (`This folder cannot be moved to the Trash.`, `deleteGuard.ts:5`). (Shows A4 without editing those files.)
- The existing `tests/homeGuard.test.ts`, `tests/codexEnv.test.ts`, `tests/copilotEnv.test.ts`, `tests/spacesDeleteGuard.test.ts`, `tests/windowsGuards.test.ts`, `tests/oldName.test.ts`, `tests/startMove.test.ts` pass unchanged.

Part 220b, `tests/probeModelsEnv.test.ts`:
- P1 `modelsChildEnv({ HOME: '/h' }, false)` has `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC === '1'` and `HOME === '/h'`.
- P2 `modelsChildEnv({ HOME: '/h' }, true)` has no key `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` and `HOME === '/h'`.
- P3 `modelsChildEnv({ HOME: '/h', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }, true)` has no such key; the input object is not changed.
- P4 `scripts/probe-models.ts` (read as text) contains `modelsChildEnv(sessionEnv, configDir !== undefined)` and no other `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'` literal.

Mutations (one per part):
- 220a: in `resolveDeep` put back `return join(realpath(current), ...tail.reverse())` (no `stripFirmlink`); F7, F8 and F12 must fail.
- 220b: make `modelsChildEnv` add the variable in both modes; P2 must fail.

## Smoke

220a: no app copy needed for the rule (it is pure and tested on the real filesystem in F12 and F13). Launch check with a test copy: build with
`scripts/build-app-copy.sh --adhoc`, then start it through `scripts/smoke.sh` with `DOZER_HOME=/System/Volumes/Data$(realpath "$(mktemp -d)")/home` set on the command itself (the real path, `/private/var/...`: the Data volume has no `/var`), plus
`DOZER_TEST_COPY=1` and a scratch `--user-data-dir`: it must start (a firmlink spelling of a scratch folder is allowed, F11); stop only its own pid.
Never point `DOZER_HOME` at a spelling of the real `~/.dozer`, `~/.claunes`, `~/.claude` or `~/.clauth` for a check: the refusal is proven by F8 to F13.

220b: build the probe and run the fixture mode only, on scratch:
```
node_modules/.bin/rolldown scripts/probe-models.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/models.mjs
node out/probe/models.mjs "$(mktemp -d)/fixture"
```
It must print the model rows, `RESULT ...` and the stub `security` lines, exit 0. Do not run `--config-dir` in the smoke: that mode uses the real HOME and the real
`security` (decisions 2319, 2374) and is waldo's step only.

Manual steps for waldo: none required. Optionally, the next time M1 of slice 207 is run on a `Test-*` account, the committed probe now prints the signed-in rows
without a copy.

## User guide and changelog

Nothing visible to the user.

## Files

220a owns `tests/homeGuardFirmlink.test.ts`; edits `src/main/platform/homeGuard.ts` (A1 to A3, A5).
220b owns `scripts/probe-models-env.ts`, `tests/probeModelsEnv.test.ts`; edits `scripts/probe-models.ts` (B2, B3) and one sentence of `docs/SDK-FACTS.md:1152` (B4).

No file is shared with slice 219, and none with the Operators symlink and worktree spec as far as this spec knows (it does not edit `src/main/operators/**`).
If that spec also edits `homeGuard.ts`, the queue's overlap check keeps the two apart.

## Done when

README rules, `STATUS.md` rows `220a` and `220b` done, the review by `dozer-reviewer` returned LAND for each part, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
