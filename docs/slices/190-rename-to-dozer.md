---
slice: 190
title: Rename to Dozer
parts: 190a, 190b, 190c, 190d, 190e, 190f
depends: 186e, 188
notWith: 151, 154, 158
owns.190a: scripts/probe-dozer-move.ts
owns.190b: src/main/updates/appNames.ts, src/main/platform/dozerGuard.ts, tests/updatesAppNames.test.ts, tests/dozerGuard.test.ts
edits.190b: src/main/updates/{asset,version,verify,verifyWindows,helper,helperWindows,service,instance,windowsAppFolder}.ts, src/main/platform/homeGuard.ts, src/main/index.ts, tests/updates*.ts, tests/homeGuard.test.ts, docs/user/updates.md, CHANGELOG.md
owns.190c: src/main/platform/dataMove.ts, src/main/platform/legacyPath.ts, src/shared/oldNames.ts, src/renderer/src/shell/oldKeys.ts, tests/dataMove.test.ts, tests/legacyPath.test.ts, tests/oldNames.test.ts, tests/oldKeys.test.ts
edits.190c: src/main/profiles/delete.ts, src/main/archive/index/indexer.ts, src/main/spaces/instance.ts
owns.190d: resources/dozer/**, scripts/build-dozer-icons.sh, tests/dozerIcon.test.ts
owns.190e: src/**, scripts/**, tests/**, resources/**, .github/**, .claude/**, package.json, package-lock.json, electron-builder.yml, electron.vite.config.ts, vitest.config.mts, .gitignore
owns.190f: docs/user/**, TRADEMARK.md, CONTRIBUTING.md, CHANGELOG.md, docs/CODEX-FACTS.md, docs/COPILOT-FACTS.md
---

# Slice 190: Rename to Dozer

`queued`. Depends on: 186e, 188. Decisions: 8, 22, 62, 63, 69, 80, 84, 90, 337, 406-421, 480, 1292, 2124, 2137-2153, 2182 and 2193-2199 (P1-P24 below).
Owns: see the frontmatter. 190e touches nearly every file, so nothing runs beside it.

## Goal

The app is called **Dozer** (never "Dozer Agents"), the repository **waldo.Dozer**, and the C in the logo becomes a D in the same design.
An existing install updates itself to Dozer and keeps its accounts, logins, sessions, schedules and archive.

Out of scope: the local checkout folder `waldo.Claunes.Agents` on waldo's Mac (P12), rewriting finished specs and old decisions (P3), a
trademark or domain check, and any change of behaviour that the rename does not need.

**Two releases.** 190a and 190b land first and ship as one more `Claunes Agents` release, the bridge (M2). 190c-190f stay `blocked` on
the branch `slice-claims` until waldo has seen the bridge on his machines (P13). The release after 190f is `1.0.0`, the first Dozer. **No release between
190e and 190f.**

## Verified against the code (2026-12-17, 2c331d7)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The updater accepts only the zip `waldo.Claunes.Agents-<v>[-intel\|-win].zip`. | `src/main/updates/asset.ts` `releaseZipName` | An install without the bridge cannot fetch Dozer. |
| It wants `Claunes Agents.app` in the zip, and the helper wants that name for stage and target. | `verify.ts` `verifyRelease`; `helper.ts` steps "stage" and 3 | 190b makes both names possible. |
| On Windows it wants the folder `Claunes Agents` with `Claunes Agents.exe`; the target is the folder of the running exe. | `verifyWindows.ts`, `helperWindows.ts`, `instance.ts:90` | Stage and exe names become inputs; the target folder keeps its name. |
| The Windows helper allows the entries of the old app plus those of the stage, and replaces the whole folder. | `helperWindows.ts`, `$allowed` and steps 4-6 | `Dozer.exe` needs no new guard in the helper. |
| The repo is named once for the app: `UPDATE_REPO`. | `version.ts:6`, used at `service.ts:216,246` | The bridge keeps it and relies on GitHub's redirect (probe Q6). |
| Claude's login item in the macOS keychain is `Claude Code-credentials-<first 8 hex of sha256(config dir)>`. | `docs/SDK-FACTS.md:226-228` | The config dir string must not change: hence the link (P1). |
| Accounts store an absolute `configDir`. | `src/main/profiles/store.ts` `createAccounts` | Old accounts keep `~/.claunes/...`; new ones get `~/.dozer/...`. |
| `installed_plugins.json` and `known_marketplaces.json` of 3 accounts on waldo's Mac hold the absolute path. | `grep -rl` over `~/.claunes`, names only | They keep working through the link; the app does not edit them (decision 62). |
| Deleting an account refuses a config dir outside the data folder, by string compare. | `src/main/profiles/delete.ts` `deleteAccount` | Needs `currentDataPath` (190c). |
| `archive_files.archive_path`, `retros.note_path` and `archive/manifest.json` hold absolute paths; `locate` compares them with the archive root. | `001_initial.ts`, `archive/index/service.ts` `locate`, `archive/copy/manifest.ts` | The move rewrites them. `source_path` stays (it follows `configDir`). |
| The chat folder is the real path of `<home>/chat-cwd`, and a session is a chat when its folder equals it. | `src/main/sessions/chat.ts` `chatFolder`, `src/shared/chat.ts:7` | The move rewrites `project_path` of chats; transcripts sit under the old slug. |
| `claude --resume <id>` finds a transcript by session id in any slug folder of the same config dir, and appends to the file where it is (probe Q3, CLI 2.1.349, undocumented). | `docs/SDK-FACTS.md`, "Dozer move" | No copy of a chat's transcript (decision 2182); a guard in the probe shows when a later CLI breaks it. |
| A resume that ends in a CLI error (`No conversation found with session ID <id>`) is shown as the CLI worded it, with no retry and no new session. | The `result` frame's `errors` strings go unchanged into `turn_result` (`src/main/sessions/translate.ts:101-118`), the chat shows `Turn failed: <errors>` (`src/renderer/src/chat/MessageList.tsx:90`), `onTurnResult` only moves the status (`manager.ts:2747-2790`), and `launch` resumes with the same id once, with no second query (`manager.ts:2589`; no retry or fallback in `pump`, `manager.ts:2653-2681`). Tests: `tests/sessionsTranslate.test.ts:93`, `tests/chatModel.test.ts:198-202`. | 190c changes no code for it, so `manager.ts` is not in `edits.190c`. |
| `sessions.origin` holds the literal `claunes`. | `001_initial.ts:16`, `repositories.ts:192,200`, `manager.ts:552` and about 25 readers | Needs a database migration, not only a text change. |
| Window layout is in `localStorage` under `claunes.*`; website cookies are in the same app data folder. | `panelState.ts:4`, `workspace/layout.ts:21`, `browser/jar.ts` | Copy `Local Storage`, not `Partitions`. |
| The app data folder is `waldo-claunes-agents`, from `name` in `package.json`. | `ls ~/Library/Application Support`; `package.json:2` | `productName: "Dozer"` in `package.json` makes it `Dozer`. |
| The single-instance lock is per app data folder. | `src/main/index.ts`, comment of decision 84 | It does not stop Claunes Agents and Dozer running together: the move checks itself. |
| A test copy is recognised only by `CLAUNES_TEST_COPY` or `CLAUNES_FAKE_SDK`. | `src/shared/testCopy.ts` | With only the old variables set, Dozer would open real data: rule E4. |
| The link, help and Assistant tools can never be granted; `claunes-browser` tools can be, also per account. | `src/main/sessions/toolGrants.ts:7` | Stored grants of `mcp__claunes-browser__*` need a mapping. |
| The GitHub watch finds its own comments by `<!-- claunes-watch -->` and keeps its state in `.claunes-watch/`. | `scripts/lib/githubWatch.mjs:6`, `scripts/github-watch.mjs:60` | Both markers are read; the folder is renamed once. |
| Slice numbers are reserved in `<git dir>/claunes-slice-numbers`. | `scripts/slice-queue.mjs:134` | This name stays, or old numbers would be given out again. |
| The remote command names `$HOME/.claunes/remote/host.sock`. | `src/main/remote/ssh.ts:6` | Host and client must both be Dozer; they already had to run one version (decision 1424). |
| All seasonal SVGs contain the same three C paths. | `resources/seasonal/*.svg` | One replacement serves all seven SVGs. |
| `waldo1001/waldo.Dozer` does not exist yet. | `gh repo view waldo1001/waldo.Dozer` | The name is free on this account. |
| `Mortennn/Dozer` also installs as `Dozer.app`. | github.com/Mortennn/Dozer | Rule B5. |

## Behaviour

### 190a: the probe

`scripts/probe-dozer-move.ts <scratch> [--live-login]`. It uses only a scratch HOME and, without `--live-login`, the stub `security` that exits
44 of `probe-account-install.ts`. It prints `PASS|FAIL|INFO Q<n> <why>` per question, exit 0 only without a FAIL.

| # | Question | Passes when |
|---|---|---|
| Q1 | Does the bundled CLI use the `CLAUDE_CONFIG_DIR` string as given for its keychain item? | With `old/.claunes` moved to `old/.dozer` and linked back, the service name the stub sees is the same before and after. |
| Q2 | Does `--resume` find a project session after the move, through the link? | A fixture session in an ordinary folder resumes against the mock model. |
| Q3 | Does a chat made in the old chat folder resume in the new chat folder, without any copy of its transcript? | The resume works and the earlier messages are in the request (a guard, decision 2182). A copy of the transcript is tried too, as `INFO`. |
| Q4 | Does an installed fixture plugin still load through the link? | Its command is in the session's init message. |
| Q5 | Does `fs.watch` on a path through the link report an append? | An event arrives within 5 s. |
| Q6 | Does `gh` follow a renamed repository? | `INFO` only, by reading GitHub's documentation; M4 proves it live. |
| Q7 | Does Electron read `localStorage` from a copied `Local Storage` folder under another app name? | A key written by a scratch app named A is read by a scratch app named B after the copy. |
| Q8 | Do Q1, Q2 and Q5 also hold with a junction on Windows? | `SKIP` on a Mac; Gunter runs it (M1b). |

`--live-login` is waldo's check M1 with the real keychain and a `Test-*` login. Results go to `docs/SDK-FACTS.md`, section `Dozer move`.
**A FAIL on Q1-Q5 or Q7 stops the slice:** the coder reports and waldo decides; no fallback is invented.

### 190b: the bridge (still called Claunes Agents)

1. `appNames.ts` `namesFor(version)`: a major version of 1 or higher is Dozer, everything else Claunes Agents. `releaseZipName` uses its `zipStem`.
2. `verifyRelease` and `verifyWindowsRelease` look for the app name of that version. On a Mac with a Dozer version they also read
   `CFBundleIdentifier`, after the version check; anything but `be.waldo.dozer` fails with the check `bundle id`.
3. The stage is `<home>/updates/<v>/Dozer.app`, on Windows the folder `Dozer`.
4. The Mac helper gets a sixth argument, `CURRENT`, the bundle to replace. For Dozer, `TARGET` is `Dozer.app` in the folder of `CURRENT`. The
   order is then: install `TARGET` with `ditto`, check it once more with `codesign --verify --deep --strict`, and only then move `CURRENT` to
   the Trash. A failed install leaves `CURRENT` untouched. When `CURRENT` equals `TARGET`, the order of today stays.
5. Name clash (P8). Before a download, when `<folder>/Dozer.app` exists and its bundle id is not `be.waldo.dozer`, nothing is downloaded and the
   status is `failed` with the reason `Another app named Dozer is in /Applications. Move or remove it, then press Check now.` The helper checks
   again: result `refused name`, exit 4, nothing changed.
6. Windows: the target folder keeps its name (P15). The helper takes the exe name of the new version for its version check and for reopening.
7. `dozerGuard.ts` `movedRefusal` (P11): when `CLAUNES_HOME` is not set and `~/.dozer` exists, the app shows an error box titled
   `Claunes Agents did not start` with `Your data has moved to Dozer. Open Dozer instead.`, and exits with 78. It runs before anything is opened.
8. `homeGuard.ts` `REAL_FOLDERS` also holds `.dozer`.

### 190c: moving the data (the move itself is not called yet)

`moveDataFolder` in `dataMove.ts`. `OLD` is `~/.claunes`, `NEW` is `~/.dozer`.

| `OLD` | `NEW` | Result |
|---|---|---|
| missing | missing | `fresh`: nothing to do. |
| real folder | missing | `moved`: the steps below. |
| link to `NEW` | real folder | Marker present: `done`. Marker missing: steps 5-8 again, `moved`. |
| missing | real folder | When `profiles.json` in `NEW` names a path below `OLD`: make the link, then steps 5-8 if the marker is missing. Else `done`. |
| real folder | anything that exists | `refused`: `Both ~/.claunes and ~/.dozer exist. Nothing was changed. Move one of them away, then open Dozer again.` |
| link to another place | any | `refused`: `~/.claunes is a link to another folder. Nothing was changed.` |
| link to `NEW` | missing or not a folder | `refused` (P18): `The data folder could not be moved: ~/.claunes links to ~/.dozer, which is missing. Put ~/.dozer back from the Trash, then open Dozer again.` On Windows `%USERPROFILE%\.claunes`, `%USERPROFILE%\.dozer` and `the Recycle Bin`. |
| missing | not a folder | `refused` (P19): `The data folder could not be moved: ~/.dozer is not a folder. Nothing was changed.` |

Steps, in this order:

1. Refuse while the old app runs: `Claunes Agents is still running. Quit it, then open Dozer again.` On a Mac this reads the pid from the link
   `SingletonLock` in the old app data folder and tests it with signal 0. On Windows a rename that fails with `EBUSY`, `EPERM` or `EACCES` gives the same text.
2. Open `OLD/claunes.db`, run `PRAGMA wal_checkpoint(TRUNCATE)`, close it. A busy result gives the text of step 1. No data sits in a `-wal` file after this.
3. Rename `OLD` to `NEW`. One rename on the same volume, never a copy. `EXDEV` refuses: `~/.claunes is on another disk. Nothing was changed.`
4. Make the link `OLD` to `NEW` (on Windows a junction). If that fails, rename `NEW` back to `OLD` and refuse: `The data folder could not be moved: <reason>. Nothing was changed.`
   In the recovery row (`OLD` missing, `NEW` a real folder, the data already moved) a failed link renames nothing back and refuses (P20):
   `The data folder could not be linked: your data is in ~/.dozer, but ~/.claunes could not be made to point to it. Nothing was lost; Dozer tries again at the next start.`
5. Rename `NEW/claunes.db` to `NEW/dozer.db` when `dozer.db` does not exist.
6. In one transaction, replace the prefix `OLD/` by `NEW/` in `archive_files.archive_path` and `retros.note_path`, and set `sessions.project_path` and
   `projects.path` from `OLD/chat-cwd` to `NEW/chat-cwd`. When `projects` already has the new path, the old row goes. Also (P21) `schedules.project_path`
   from `OLD/chat-cwd` to `NEW/chat-cwd`, and the prefix `OLD/` by `NEW/` in `space_remote_folders.space_path`.
7. Replace the same prefix in every `archivePath` of `NEW/archive/manifest.json`, written to a temp file and renamed.
8. Write the marker `NEW/moved.json`: `{ "from": "<OLD>", "at": "<ISO time>", "noticeDismissed": false }`.

Every step can run twice without harm. `profiles.json`, `source_path` and everything inside an account folder are never changed.

- `legacyPath.ts` `currentDataPath(path)` turns `OLD/x` into `NEW/x` when `OLD` is the link. Used by `deleteAccount`, `deleteProfile`, the archive
  indexer (the folder it reads from a transcript) and the protected folders of `spaces/instance.ts`.
- Old chats (P6, decision 2182): nothing is copied. A chat resumes with `projectPath` set to the new chat folder (step 6); the CLI finds the transcript by
  session id in the old slug folder of the same account (`findTranscript` already searches every slug) and keeps writing there. When it says
  `No conversation found with session ID <id>`, the app already shows that text as the CLI gives it (see the table: no code change, no new test): no copy, no retry, no new session. Nothing is written into a config dir.
- `oldNames.ts` holds every old name the app still reads: `claunes://session/`, `<claunes-handover>`, the header `[Claunes] ` and the tool prefixes
  `mcp__claunes-{links,help,assistant,browser}__`. The app writes only new names.
- `oldKeys.ts` `adoptOldKeys`: at window start each `claunes.*` key is copied to `dozer.*` when the new key is missing. The old key stays.
- `copyLayout` in `dataMove.ts`: before Electron is ready, copies `Local Storage` from the app data folder `waldo-claunes-agents` to the new one when the
  new one has none. No cookies (P7). The old app data folder is left as it is (P17).

### 190d: the logo

Version A (P4). In `icon.svg` and the six seasonal SVGs, the three C paths are replaced by the following; the tile, the gradient, `stroke-width="104"`
and the decorations stay.

```svg
<path stroke="#d97757" d="M434 282 H512 A230 230 0 0 1 740.7 488"/>
<path stroke="#3f8f8b" d="M334 230 V794"/>
<path stroke="#4f7cac" d="M434 742 H512 A230 230 0 0 0 740.7 536"/>
```

190d builds them in `resources/dozer/` (`icon.svg`, `icon.png`, `icon.icns`, `seasonal/*.svg`, `seasonal/*.png`) with `scripts/build-dozer-icons.sh`, so
the app keeps its C until 190e puts them in place. The coder looks at every PNG at 512 and 32 pixels; a decoration that covers the upright is reported, not moved.

### 190e: the rename

1. A one-off script, not committed, applies these replacements in this order to file contents and file names of the files 190e owns, plus `README.md`
   and `CLAUDE.md`:

   | From | To |
   |---|---|
   | `waldo.Claunes.Agents` | `waldo.Dozer` |
   | `be.waldo.claunes.agents` | `be.waldo.dozer` |
   | `waldo-claunes-agents` | `waldo-dozer` |
   | `CLAUNES_AGENTS_` | `DOZER_` |
   | `Claunes Agents`, `Claunes-Agents`, `claunes_agents`, `claunes-agents` | `Dozer`, `Dozer`, `dozer`, `dozer` |
   | `CLAUNES`, `Claunes`, `claunes` | `DOZER`, `Dozer`, `dozer` |

   Not touched: `waldo.Claunes` without `.Agents` (another app), `src/main/db/migrations/001`-`020`, the files of 190c that name the old things on
   purpose, `claunes-slice-numbers`, and everything in `docs/slices/` and `DECISIONS.md`.
2. `package.json` gets `"productName": "Dozer"`. `electron-builder.yml`: `productName: Dozer`, `artifactName: Dozer-${version}-win-${arch}.${ext}`.
   Release files: `waldo.Dozer-<v>.zip`, `-intel.zip`, `-win.zip`, each with `.sha256`. `APP_TARGET` is `/Applications/Dozer.app`.
3. Migration `021_dozer.ts` sets `sessions.origin` from `claunes` to `dozer`. Stored account grants `mcp__claunes-browser__*` are read as `mcp__dozer-browser__*`.
4. **Old variables never open real data** (P14). When `DOZER_HOME` is not set and any of `CLAUNES_HOME`, `CLAUNES_TEST_COPY`, `CLAUNES_FAKE_SDK` or
   `CLAUNES_AGENTS_SESSION` is set, the app writes `Refused: this launch uses the old CLAUNES_ variables. Use DOZER_HOME and DOZER_TEST_COPY. Nothing was started.`
   to stderr and exits with 78. `buildSessionEnv()` removes every `CLAUNES_*` variable from a session.
5. `src/main/index.ts` calls `copyLayout` before Electron is ready, and `moveDataFolder` after the single-instance lock and before `ensurePrivateFolders`,
   the log and the database. A refusal shows an error box titled `Dozer did not start` with its text and exits with 78. With `DOZER_HOME` set, neither
   runs, except in a test copy that sets `DOZER_TEST_OLD_HOME` to a folder next to `DOZER_HOME`.
6. The guard of 190b (rule 7) is removed; `homeGuard.ts` protects `.dozer`, `.claunes`, `.claude` and `.clauth`.
7. The notice (P9), shown while `moved.json` has `noticeDismissed: false`, above the chat area like `WhatsNewBannerView`:
   `Claunes Agents is now Dozer. Your accounts, sessions and archive came along. Sign in again to websites in the built-in browser, and add Dozer to your Dock.`
   with the button `Got it`. On Windows the last part is `and make a new shortcut to Dozer.exe.` A fresh install never shows it.
8. GitHub watch: new comments use `<!-- dozer-watch -->`, and both markers are recognised. When `.claunes-watch` exists and `.dozer-watch` does not, the
   helper renames it, unless `wt/` holds a checkout: then it exits with 6 and `remove the watch checkouts first`.
9. `.claude/skills/claunes-*` and `.claude/agents/claunes-*` become `dozer-*`. Worktrees go to `../waldo.Dozer-wt/`.
10. The icons of 190d move to `resources/`, replacing the C; `resources/dozer/` and `build-dozer-icons.sh` go.

### 190f: guide and papers

Every page in `docs/user/` says Dozer, with the new paths and links. `TRADEMARK.md` names "Dozer" and the D logo, and keeps "Claunes" and "Claunes Agents" as
former names. `CHANGELOG.md`: the title becomes `# What is new in Dozer`; the entries of earlier versions keep the old name. `docs/SDK-FACTS.md`,
`docs/CODEX-FACTS.md` and `docs/COPILOT-FACTS.md` change only where they describe what the app does now; probe evidence stays as it was.

## Interfaces

```ts
// src/main/updates/appNames.ts (190b)
export interface AppNames { app: 'Claunes Agents' | 'Dozer'; bundleId: string; zipStem: 'waldo.Claunes.Agents' | 'waldo.Dozer' }
export function namesFor(version: string): AppNames

// src/main/platform/dozerGuard.ts (190b)
export function movedRefusal(env: NodeJS.ProcessEnv, home: string, exists: (path: string) => boolean): string | null

// src/main/platform/dataMove.ts (190c)
export type MoveResult = { kind: 'fresh' | 'done' | 'moved' } | { kind: 'refused'; text: string }
export interface MoveDeps { oldHome: string; newHome: string; oldAppData: string; platform: NodeJS.Platform; isAlive(pid: number): boolean; now(): Date }
export function moveDataFolder(deps: MoveDeps): MoveResult
export function copyLayout(oldAppData: string, newAppData: string): 'copied' | 'skipped'

// src/main/platform/legacyPath.ts (190c)
export function currentDataPath(path: string, oldHome: string, newHome: string, isLink: (path: string) => boolean): string

// src/shared/oldNames.ts (190c)
export const OLD_SESSION_LINK_PREFIX = 'claunes://session/'
export function currentToolName(name: string): string // mcp__claunes-links__x gives mcp__dozer-links__x; anything else is returned as it is

// src/renderer/src/shell/oldKeys.ts (190c)
export function adoptOldKeys(storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem'>): number

// src/shared/contracts.ts (190e, add-only)
// app.moveNotice(): Promise<{ show: boolean }>   app.dismissMoveNotice(): Promise<void>
```

## Decisions

P1-P17 are decisions 2137-2153, in this order; 2154 and 2169 amend P13; 2182 amends P6. All answered by waldo on 2026-12-17.

- **P1 Data folder.** `~/.claunes` moves to `~/.dozer` and a link `~/.claunes` stays, so logins and plugins keep working. Extends decision 8.
- **P2 Update path.** A bridge release first; the release after it is Dozer and installs itself.
- **P3 Depth.** Everything in the current code, skills and guide is renamed. Old links, tags and stored tool names keep working. Finished specs and old decisions keep the old name.
- **P4 Logo.** Version A: teal upright, orange upper curve, blue lower curve.
- **P5 Names.** The app is `Dozer`, not "Dozer Agents"; the repository is `waldo.Dozer`. Supersedes decision 3.
- **P6 Old chats.** No copy (decision 2182, amends 2142): the CLI resumes a chat by session id across the slug folders of the account, so the transcript stays where it is and Claunes writes nothing into a config dir. Probe Q3 guards it.
- **P7 Website logins.** The app data folder becomes `Dozer`; the layout comes along, website logins do not.
- **P8 Name clash.** Another `Dozer.app` is never touched: the updater refuses and explains.
- **P9 First start.** One notice with `Got it`.
- **P10 Version.** The first Dozer is `1.0.0`.
- **P11 Going back.** The bridge refuses to start once `~/.dozer` exists.
- **P12 Local folder.** waldo's checkout keeps its folder name; only the git remote changes.
- **P13 Order.** After 186e (the last part of 186, decision 2170) and 188 (151 dropped, decision 2154; 158b dropped, decision 2169). 190c-190f wait, blocked, for the bridge release. Open parts of 151, 154 and 158 never run beside this slice and are corrected to the new names before they start.
- **P14 Details, accepted as one set.** Bundle id `be.waldo.dozer`, the release file names, `dozer.db`, `dozer://session/<id>`, skills and agents `dozer-*`, the refusal on old variables, the refusal when both folders are real, the test with an allow list.
- **P15 Windows folder.** The folder keeps the user's name; the program becomes `Dozer.exe`.
- **P16 Cut.** Six parts in order: probe, bridge, move code, logo, rename, guide.
- **P17 Old app data.** Dozer never touches `waldo-claunes-agents`; the guide says it may go to the Trash once all is well.
- **P18** = decision 2193. A dangling link (`~/.claunes` to a missing `~/.dozer`) refuses with its own text (review of 190c, waldo 2026-12-18).
- **P19** = decision 2194. `~/.dozer` a plain file with `~/.claunes` missing refuses, not `done`.
- **P20** = decision 2195. A failed link in the recovery row says the data is in `~/.dozer` and nothing was lost.
- **P21** = decision 2196. Step 6 also rewrites `schedules.project_path` and `space_remote_folders.space_path`, so scheduled chat runs stay chats.
- **P22** = decision 2197. Until waldo has switched to Dozer (M5), `CLAUNES_AGENTS_SESSION=1` and `CLAUNES_AGENTS_APP` count as `DOZER_SESSION` and `DOZER_APP`: one line in CLAUDE.md, and `scripts/deploy.sh` sets `IN_SESSION=1` on either. Removed after M5 (review of 190e).
- **P23** = decision 2198. An unexpected error in steps 5-8 of the move stops the start with exit 78, the error box `Dozer did not start` and `The data folder could not be moved: <reason>. Dozer tries again at the next start.`
- **P24** = decision 2199. The GitHub watch's refusal of an old `.claunes-watch` folder that still holds a checkout exits 8, not 6 (6 stays 'stub cap reached'); `wt list` and `wt rm` skip that refusal so old checkouts can still be removed through `wt rm`.
- `copyLayout` never hard-deletes its temp folder (CLAUDE.md "no hard deletes"): a failed copy leaves `<name>.copying-<pid>` and the next start retries.

## Tests (Red first)

190b:
- `updatesAppNames.test.ts`: `namesFor('0.31.0')` is Claunes Agents and `namesFor('1.0.0')` is Dozer with `be.waldo.dozer`; `releaseZipName('1.0.0','x64','darwin')` is `waldo.Dozer-1.0.0-intel.zip`.
- `updatesVerify.test.ts`: a signed fixture zip with `Dozer.app` at 1.0.0 verifies; the same with bundle id `com.other.Dozer` fails with `bundle id`.
- `updatesHelper.test.ts`: the real script in a temp folder with `Claunes Agents.app` as `CURRENT` and a staged `Dozer.app`: `Dozer.app` is there and the old bundle went through the fake `osascript`.
- `updatesHelper.test.ts`: the same with a `ditto` that fails: `Claunes Agents.app` is still there, result `failed install`.
- `updatesHelper.test.ts`: a foreign `Dozer.app` in the target folder: exit 4, `refused name`, both apps unchanged.
- `updatesService.test.ts`: the latest release is 1.0.0 and a foreign `Dozer.app` exists: no `release download` call, status `failed` with the text of rule 5.
- `updatesWindowsHelper.test.ts`: for 1.0.0 the script names `Dozer.exe` in step 2 and in `Reopen`, and the target folder is unchanged.
- `dozerGuard.test.ts`: `~/.dozer` exists and no `CLAUNES_HOME`: the text; with `CLAUNES_HOME`: null; without `~/.dozer`: null.
- `homeGuard.test.ts`: a test copy with `CLAUNES_HOME=~/.dozer/x` is refused.
- **Mutation 190b:** trash `CURRENT` before `ditto`; the failing-`ditto` test must fail.

190c (temp dirs, real SQLite files):
- `dataMove.test.ts`: one test per row of the table, asserting the result, the folder listing and the link target.
- `dataMove.test.ts`: a database with rows still in its `-wal` file: after the move `dozer.db` holds all rows.
- `dataMove.test.ts`: `archive_path`, `note_path`, chat `project_path` and the manifest are rewritten; `source_path`, `profiles.json` and an ordinary project path are unchanged.
- `dataMove.test.ts`: stopped after each of the steps 3-7 (an injected throw) and run again: the end state equals an uninterrupted run.
- `dataMove.test.ts`: `SingletonLock` names a live pid: refused, nothing changed. The link cannot be made: the folder is back at `OLD`.
- `dataMove.test.ts`: `copyLayout` copies `Local Storage` only, never `Partitions` or `Cookies`, and skips when the target has one.
- `legacyPath.test.ts`: an old path maps only when `OLD` is a link; `~/.claunes-other/x` is unchanged; deleting an account with an old `configDir` trashes `NEW/accounts/<id>`.
- `oldNames.test.ts`: each old tool prefix maps; `mcp__other__x` is unchanged.
- `oldKeys.test.ts`: `claunes.panel` is copied when `dozer.panel` is missing and not when it exists.
- **Mutation 190c:** skip the checkpoint of step 2; the `-wal` test must fail.

190d:
- `dozerIcon.test.ts`: the seven SVGs hold the three D paths and none of the C paths; `seasonal/default.svg` equals `icon.svg`.
- **Mutation 190d:** put one C path back in `easter.svg`; the test must fail.

190e:
- `oldName.test.ts`: `git ls-files` contents and names are searched for `claunes`, any case; every hit must be in an allow list in the test, one path with its reason per line. `docs/` stays on the list until 190f.
- `db.test.ts`: a database at migration 020 with `origin = 'claunes'` opens with `dozer`, and the session is in the open list.
- `sessionLinks.test.ts`: `claunes://session/<id>` and `dozer://session/<id>` both open; a copied link is `dozer://`.
- `homeGuard.test.ts`: each of the four old variables alone gives the refusal of rule 4; with `DOZER_HOME` in scratch and `DOZER_TEST_COPY=1` it starts.
- `moveNotice.test.tsx`: shown with `noticeDismissed: false`; `Got it` writes `true`; no `moved.json`, no notice.
- `githubWatch.test.ts`: a comment with the old marker counts as the watch's own; `.claunes-watch` with a checkout gives exit 6.
- **Mutation 190e:** drop `CLAUNES_TEST_COPY` from rule 4; the guard test must fail.

190f:
- `oldName.test.ts`: `docs/user/` leaves the allow list. `userGuide.test.ts` stays green.
- **Mutation 190f:** write `Claunes` in `docs/user/updates.md`; the test must fail.

## Smoke

Fake SDK, scratch folders, `Test-*` profiles; stop only the own pid.

- 190b: `S=$(mktemp -d)`, then `CLAUNES_HOME="$S/home" scripts/smoke.sh`. With the fake `gh` and the `CLAUNES_UPDATE_*` variables of slice 50, a target in `$S` and a fixture release 1.0.0:
  Settings says `1.0.0 is ready`; after a quit, `$S` holds `Dozer.app` and no `Claunes Agents.app`.
- 190c, 190d: nothing new to start; `npm test`, `npm run typecheck`, and the PNGs looked at.
- 190e: make old data with the last `Claunes Agents` build: two accounts, a project session, a chat, a schedule, a resized sidebar. Start Dozer with `DOZER_TEST_OLD_HOME`
  on that folder and `DOZER_HOME` next to it. Look for: title `Dozer`, the D in the Dock, the notice once, both accounts, the chat that continues, the archive that finds the
  old text. Restart: no notice and no second move.
- 190e: `CLAUNES_TEST_COPY=1` without `DOZER_HOME`: exit code 78 and no window.

## Manual steps for waldo

- **M1** (after 190a): the probe with `--live-login` and a `Test-*` account. Must say `PASS Q1`. **M1b:** Gunter runs Q8 on Windows when he can; 190b does not wait for it (decision 2169).
- **M2** (after 190b): release the bridge as the next minor number. Check that both Macs and Gunter's PC show that version, and tell the other collaborators.
  Then free 190c, 190d, 190e and 190f with `node scripts/slice-queue.mjs unblock <id>`, one command per part.
- **M3** (before 1.0.0): copy `~/.claunes` on each Mac to a safe place (13 GB on this Mac).
- **M4** (right before the 1.0.0 tag): rename the GitHub repository to `waldo.Dozer`. Check that `gh api repos/waldo1001/waldo.Claunes.Agents/releases/latest --jq .tag_name`
  still prints the bridge's tag; without that, stop, because the bridge cannot find Dozer. Never create a new repository with the old name: that ends the redirect.
  Then `git remote set-url origin https://github.com/waldo1001/waldo.Dozer.git` in each checkout.
- **M5** (after 1.0.0): update one Mac first, use it for a day, then the rest. Host and client need the same version. Trash every copy older than the bridge, also in `builds/`.
- A fix for Claunes Agents after 190e has landed is made on a branch from the bridge's tag, not on main.

## User guide and changelog

- 190b, `docs/user/updates.md`, under Limits: `Claunes Agents becomes Dozer in version 1.0.0. This version can install it. If another app named Dozer is in /Applications, Claunes tells you to move it first.`
  `CHANGELOG.md`: `- Claunes Agents will be called Dozer from version 1.0.0. This version prepares the switch, so install it before the next one.`
- 190f, all pages of `docs/user/`, and in `getting-started.md` a section `Coming from Claunes Agents`: what came along, the website logins, the Dock or shortcut, the link `~/.claunes` that must stay, the old app data folder.
  `CHANGELOG.md`:
  - `- Claunes Agents is now Dozer, with a new logo. Your accounts, sessions, schedules and archive come along by themselves.`
  - `- Your data is now in ~/.dozer. A link named ~/.claunes stays; do not remove it, your Claude logins need it.`
  - `- Sign in again to websites in the built-in browser, and add Dozer to your Dock.`

## Files

Owned and edited files per part are in the frontmatter. Shared files: `CLAUDE.md` (190e: new names; the move as an exception to the config dir rule),
`README.md` (190e), `docs/SDK-FACTS.md` (190a, 190f), `src/shared/contracts.ts` and the ipc files (190e), `STATUS.md` (every part its own row).

## Done when

The rules of `docs/slices/README.md`, the `STATUS.md` row per part, and a `LAND` from the reviewer per part. 190e also needs a review of the allow list line by line.
The slice is done when M5 is done on waldo's Macs.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
