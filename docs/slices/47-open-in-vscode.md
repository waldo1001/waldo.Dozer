---
slice: 47
title: Open the folder in VS Code
depends: 17b, 45
owns.47: src/main/files/vscode.ts, tests/filesVsCode.test.ts, tests/panelOverviewVsCode.test.ts
edits.47: src/main/files/service.ts, src/main/files/instance.ts, src/main/ipc/files.ts, src/shared/contracts.ts, src/renderer/src/panel/overview/OverviewTab.tsx, tests/filesIpc.test.ts
---

# Slice 47: Open the folder in VS Code

`now`, released by waldo 2026-11-06. Depends on: 17b (the Overview tab, the files service), 45 (the chat guard), both done. Decisions: 80, 133, 134, 291; 358-365 (P1-P8 below, in order). Owns: `src/main/files/vscode.ts`, `tests/filesVsCode.test.ts`, `tests/panelOverviewVsCode.test.ts`.

## Goal

In the Folder row of the right panel's Overview tab, next to Reveal, a button **VS Code** opens the session's project folder in VS Code. Out of scope: a VS Code button in the Files tab's file preview, other editors, VS Code Insiders, a setting for the editor, opening at a line, and detecting beforehand whether VS Code is installed.

## Verified against the code (2026-11-06, commit 9f1c484)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Folder row holds the name and one button, Reveal, which clears `error` and shows a failure in `.po-error` | `src/renderer/src/panel/overview/OverviewTab.tsx:62-76`, `:94` | The new button follows the same pattern, directly after Reveal |
| The Environment section, with that row, is not drawn for a chat | `OverviewTab.tsx:58` | A chat has no button without further work |
| `.po-env dd` is a flex row with an 8 px gap; `.po-value` truncates, `.po-button` is `flex: none` | `src/renderer/src/panel/panel.css:74-95` | No CSS change: a third item fits, and the folder name gives way |
| Reveal is the only other button on this row; the Files tab has its own Open and Reveal | `OverviewTab.tsx:74`, `src/renderer/src/panel/files/FilesTab.tsx:254-259` | `FilesTab.tsx` is not edited (P1) |
| `FilesService.reveal` runs `assertNotChat`, then `access(sessionId, path, true)`, then checks existence | `src/main/files/service.ts:337-342` | `openInVsCode` uses the same guards, with `allowGranted` false |
| `access` resolves a path, realpaths it, classifies it against the project and refused roots, and throws `not part of this session` | `service.ts:186-199` | A project in a refused location is refused here too |
| `realpathLoose` works on a deleted path, so `access` does not throw for a missing project | `service.ts:79-85` | The directory check runs after `access` |
| `statOf` returns stats or null | `service.ts:201-207` | Use it for the directory check |
| `sessionOf` throws `Unknown session`; `assertNotChat` throws `A chat has no files.` | `service.ts:141-150` | Both errors reach this method unchanged |
| `FilesServiceDeps` already has an optional dep, `isChat?` | `service.ts:27` | The new dep is optional too: 9 test files call `createFilesService` with literal deps, and `tests` is in `tsconfig.json` |
| `FilesShell` is Electron's `shell`, passed whole | `src/main/files/instance.ts:24` | The launch does not go through `FilesShell`, which has no way to run `open -b` |
| IPC needs no registration for a new method in an existing group | `src/shared/ipc.ts:26` | Only `filesHandlers` and the contract change |
| Arguments from the renderer are validated in `filesHandlers` with `parseId` | `src/main/ipc/files.ts:16-24` | The new handler takes `sessionId` only, through `parseId` |
| Precedent for a child with an empty environment | `src/main/platform/diagnostics.ts:31` | `env: {}` is established here |
| `open` passes the caller's environment | decision 291 | The empty environment is what keeps the app's environment out of VS Code |
| `log` accepts paths and error messages, not content | `src/main/platform/log.ts:7-12` | The warning below is allowed; the path is still replaced (P7) |
| VS Code's bundle id is `com.microsoft.VSCode` | `osascript -e 'id of app "Visual Studio Code"'` on waldo's Mac | The literal bundle id |
| `open -b` launches with an empty environment and takes a folder | `env -i /usr/bin/open -g -b com.microsoft.VSCode /tmp/claunes-vscode-probe`: exit 0, 2026-11-06 | No probe step needed |
| Unknown bundle id: exit 1, stderr `LSCopyApplicationURLsForBundleIdentifier() failed while trying to determine the application with bundle identifier ...` | `env -i /usr/bin/open -b com.example.nope.claunes /tmp` | The match for "not installed" |
| Missing path: exit 1, stderr `The file <path> does not exist.` | `env -i /usr/bin/open -b com.microsoft.VSCode /nonexistent-claunes-probe` | Why stderr can hold the path, so it is replaced before logging |
| No other caller and no test renders `OverviewTab` except `SessionView` | `grep -rln OverviewTab tests src` | The new test mocks `lib/api`, which reads `window` when imported (`src/renderer/src/lib/api.ts:13-14`) |

## Behaviour

1. **Button (`OverviewTab.tsx`).** Directly after Reveal, in the Folder row: `<button className="po-button" title="Open this folder in VS Code">VS Code</button>`. A click runs `setError(null)`, then `api.files.openInVsCode(sessionId)`; a rejection goes to `setError(message(e))`, like Reveal. It is always shown when the Environment section is shown, and has no disabled or busy state. Not drawn for a chat (already so, line 58). Reveal is unchanged.
2. **Service (`FilesService.openInVsCode` in `service.ts`).** In this order:
   1. `assertNotChat(sessionId)`: throws `A chat has no files.`
   2. `const { real } = await access(sessionId, sessionOf(sessionId).projectPath, false)`: throws `not part of this session` for a refused location. The path is always the session's own project path; the renderer sends none.
   3. `if (!statOf(real)?.isDirectory()) throw new Error('That folder no longer exists')`.
   4. If `deps.openFolderInVsCode` is undefined, throw `VS Code could not be opened.`; otherwise `await deps.openFolderInVsCode(real)`.
3. **Launch (`openFolderInVsCode` in `src/main/files/vscode.ts`).** `execFile('/usr/bin/open', ['-b', 'com.microsoft.VSCode', folder], { env: {}, timeout: 10_000 }, callback)`, with no shell. No `-g`, so VS Code comes to the front. No `-n`: VS Code itself decides whether that is a new window or an existing one. `folder` is an absolute real path, so it cannot be read as a flag.
4. **Results of the launch.**

   | `open` | Rejects with | Logged |
   |---|---|---|
   | exit 0 | nothing (resolves) | nothing |
   | stderr contains `LSCopyApplicationURLsForBundleIdentifier` | `VS Code is not installed.` | nothing |
   | any other failure, also the 10 s timeout | `VS Code could not be opened.` | `log('warn', 'files', 'VS Code could not be opened', { code, killed, stderr })` |

   In that log line, `code` is `error.code`, `killed` is `error.killed`, and `stderr` has every occurrence of `folder` replaced by `<folder>`. The rejection text never holds stderr or the path.
5. **IPC (`ipc/files.ts`).** `openInVsCode: async (sessionId) => service().openInVsCode(parseId(sessionId, 'id'))`.
6. **Wiring (`instance.ts`).** `openFolderInVsCode` is passed to `createFilesService` beside `shell`, using the default runner.

Claunes itself still writes nothing into a project folder (decisions 133, 134). What the developer does in VS Code is outside the app.

## Interfaces

```ts
// src/shared/contracts.ts, ClaunesApi['files'], added after reveal
/** Slice 47: opens the session's own project folder in VS Code. Main takes no path from the renderer. */
openInVsCode(sessionId: SessionId): Promise<void>

// src/main/files/service.ts
export interface FilesServiceDeps {
  // ...
  /** Slice 47: launches VS Code on a folder; rejects with a text for the user. Optional, like `isChat`, so existing test deps stay valid. */
  openFolderInVsCode?: (folder: string) => Promise<void>
}
export interface FilesService {
  // ...
  openInVsCode(sessionId: SessionId): Promise<void>
}

// src/main/files/vscode.ts (new)
import { execFile, type ExecFileException } from 'node:child_process'

export type OpenRunner = (
  file: string,
  args: readonly string[],
  options: { env: NodeJS.ProcessEnv; timeout: number },
  callback: (error: ExecFileException | null, stdout: string, stderr: string) => void
) => void

export function openFolderInVsCode(folder: string, run: OpenRunner = execFile): Promise<void>
```

If the `execFile` overloads do not fit `OpenRunner` directly, wrap them in a small default function in the same file. Do not widen the type.

## Decisions

Numbered decisions this spec follows: 80 (no secret in process arguments: only the folder path is passed), 133 (Claunes writes nothing into project folders), 134 (main validates; here the renderer sends no path at all), 291 (`open` passes the caller's environment).

| | Decision | Answer |
|---|---|---|
| P1 (358) | Placement | The Overview tab's Folder row only. Main takes the session id and opens that session's project folder. waldo, 2026-11-06. |
| P2 (359) | Label | `VS Code`, tooltip `Open this folder in VS Code`. waldo, 2026-11-06. |
| P3 (360) | Launch | `/usr/bin/open -b com.microsoft.VSCode <folder>`, empty environment, no shell. Stable VS Code only. waldo, 2026-11-06. |
| P4 (361) | VS Code not installed | The button is always shown; a click shows `VS Code is not installed.` No detection. waldo, 2026-11-06. |
| P5 (362) | Focus | VS Code comes to the front (no `-g`). VS Code decides on the window. waldo, 2026-11-06. |
| P6 (363) | Folder gone | Checked first, as a directory; shows `That folder no longer exists`. Reveal keeps its own text. waldo, 2026-11-06. |
| P7 (364) | Other failures | 10 s timeout; shows `VS Code could not be opened.`; stderr goes to the log with the path replaced. waldo, 2026-11-06. |
| P8 (365) | Parts | One part. waldo, 2026-11-06. |

## Tests (Red first)

`tests/filesVsCode.test.ts`, with a temp `CLAUNES_HOME`-style project folder and a recording `OpenRunner`; no test starts `/usr/bin/open`:

- Runner calls back with no error: `openFolderInVsCode('/p', run)` resolves, and `run` got exactly `'/usr/bin/open'`, `['-b', 'com.microsoft.VSCode', '/p']`.
- **empty environment:** same call: the options equal `{ env: {}, timeout: 10_000 }`, with `process.env.CLAUNES_PROBE_SECRET` set in the test and absent from the options.
- Runner fails with stderr `LSCopyApplicationURLsForBundleIdentifier() failed ...`: rejects with exactly `VS Code is not installed.`
- Runner fails with stderr `some failure in /p`: rejects with exactly `VS Code could not be opened.`, and the message does not contain `/p`.
- Runner fails with `{ killed: true }` and empty stderr (the timeout): rejects with exactly `VS Code could not be opened.`
- Service with a recording `openFolderInVsCode` and a session on a temp project: `openInVsCode('s1')` records the project's real path, once.
- Service, project path is a symlink to a temp folder: records the real path, not the link.
- Service, project folder renamed away after the session is set up: rejects with exactly `That folder no longer exists`, nothing recorded.
- Service, project path is a regular file: rejects with exactly `That folder no longer exists`, nothing recorded.
- Service, project in a refused location (a folder under the deps' `claunesHome/accounts`): rejects with `not part of this session`, nothing recorded.
- Service, chat summary with `isChat` true: rejects with exactly `A chat has no files.`, nothing recorded.
- Service, unknown session id: rejects with `Unknown session`, nothing recorded.
- Service, deps without `openFolderInVsCode`: rejects with exactly `VS Code could not be opened.`

`tests/filesIpc.test.ts` (edit): add `openInVsCode: vi.fn(async () => undefined)` to the fake service; `['openInVsCode', ['']]` and `['openInVsCode', [7]]` in the throws table; a valid `handlers.openInVsCode('s1')` reaches the service with `'s1'`.

`tests/panelOverviewVsCode.test.ts`, with `vi.mock` on `src/renderer/src/lib/api` and `renderToStaticMarkup` of `OverviewTab`:

- `chat` unset: the markup contains `title="Open this folder in VS Code"` and `>VS Code</button>`, after `>Reveal</button>`.
- `chat: true`: the markup contains neither `VS Code` nor `Reveal`.

**Mutation:** drop `env: {}` from the `execFile` options in `vscode.ts`. The test **empty environment** must fail. Restore it and record the result.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app (`CLAUNES_AGENTS_APP`). Build a copy first with `scripts/build-app-copy.sh --adhoc`. Set `CLAUNES_HOME` on the launch command itself.

The smoke never calls `openInVsCode` on an existing folder, so it never starts VS Code.

```sh
SCRATCH=$(mktemp -d); mkdir -p "$SCRATCH/alpha"
CLAUNES_HOME="$SCRATCH" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9347   # prints "app left running, pid N"
E() { node scripts/eval-window.mjs 9347 "$1"; }
E "window.claunes.accounts.create({label:'Test-VsCode-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-VsCode', color:'#336699', icon:'T', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$SCRATCH/alpha'}).then(s => (window.__s = s.id))"
# Select that session in the sidebar and show the Overview tab of the right panel, then:
E "[...document.querySelectorAll('.po-env .po-button')].map(b => b.textContent + '|' + (b.title || ''))"
#   S1: ["Reveal|", "VS Code|Open this folder in VS Code"]
mv "$SCRATCH/alpha" "$SCRATCH/alpha-moved"
E "window.claunes.files.openInVsCode(window.__s).catch(e => e.message)"
#   S2: the text ends in "That folder no longer exists", and no VS Code window appeared
E "window.claunes.files.openInVsCode('no-such-session').catch(e => e.message)"
#   S3: the text ends in "Unknown session"
kill <pid>
```

### Manual steps for waldo (not blocking)

- **M1.** In the installed release, click **VS Code** on a session: the project folder opens in VS Code, which comes to the front. The launch command itself was run on 2026-11-06 with an empty environment (exit 0); this checks the whole path through the button.

## Files

Created: `src/main/files/vscode.ts`, `tests/filesVsCode.test.ts`, `tests/panelOverviewVsCode.test.ts`.

Edited, one concern each:

- `src/main/files/service.ts`: the optional dep, the interface method, the `openInVsCode` implementation after `reveal`.
- `src/main/files/instance.ts`: one import, one dep.
- `src/main/ipc/files.ts`: one handler line.
- `src/shared/contracts.ts`: one added method (add-only).
- `src/renderer/src/panel/overview/OverviewTab.tsx`: one button.
- `tests/filesIpc.test.ts`: the additions listed above.
- `docs/slices/STATUS.md`: this slice's row. `README.md`: one line about the button, if the right panel's actions are listed there.

## Done when

The README rules hold: `npm test`, `npm run typecheck` and `npm run build` pass, the mutation is recorded, smoke S1-S3 pass, the `STATUS.md` row is done, `claunes-reviewer` returns LAND, then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (The `open` behaviour was run on 2026-11-06 and is in the table; no SDK or Electron behaviour is involved.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
