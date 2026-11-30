---
slice: 124
title: Windows test suite green
parts: 124
depends:
notWith:
owns.124: scripts/run-tests.mjs, tests/chatHandoverManager.test.ts, tests/probeRemote.test.ts, tests/remoteHost.test.ts, tests/remoteHostSocket.test.ts, tests/remoteHosts.test.ts, tests/remoteListFolders.test.ts, tests/remotePickByValue.test.ts, tests/remoteRoundTrip.test.ts, tests/remoteVariants.test.ts
edits.124: tests/npmScripts.test.ts, .claude/agents/claunes-reviewer.md, .claude/skills/claunes-slice/SKILL.md, docs/WINDOWS-ROADMAP.md
---

# Slice 124: Windows test suite green

`queued`. Depends on: nothing open. Decisions: 1302, 1320, 1402, slice 122 P23; 1475-1479 (P1-P5 below). Owns: `scripts/run-tests.mjs` and nine test
files (Files).

## Goal

`npm test` on Windows x64 passes again: 0 failed files, from any shell, including one whose working directory has a lowercase drive letter.
Today 9 files (37 tests) fail on Windows and in the report of the CI Windows job, and from a `c:\` working directory every one of the 564
files fails with "no tests". The Mac suite stays complete: nothing is skipped on the Mac, and `tests/windows-known-failures.txt` stays
empty (decision 1302).

Out of scope, by name: making Remote access work on Windows (slice 122 P23 leaves that to a later spec); making the CI Windows job gate Mac
CI, Release or landing (decision 1402 stays); `npx vitest` run directly instead of `npm test`; any production code under `src/`.

## Verified against the code (2026-11-30, ba1275c)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The CI Windows job reports the same 9 failed files and 37 failed tests | `gh run view 46417782499 --log` (CI Windows on 79dcc8f): `Test Files 9 failed \| 542 passed \| 13 skipped (564)`, `windows-known-failures: begin (9 files)` | Not local to one PC; the job is report-only (decision 1402), so it stayed green |
| Locally on Windows (Node 22.19.0, from `C:\`) the same 8 remote files fail with 33 tests | `npm test -- <the 9 files>` from PowerShell in `C:\_Work\...`: `Test Files 8 failed \| 1 passed (9)`, `Tests 33 failed \| 43 passed (76)` | `chatHandoverManager` passes alone and fails only under full-suite load |
| Remote access is Mac-only: "on Windows nothing of this slice shows or runs" | `docs/slices/122-remote-hosts.md:42` and P23 (`:501`); `src/main/remote/hostInstance.ts:22-25` (`shouldServe` returns false when `!remoteSupported(platform)`); `src/main/remote/clientInstance.ts:184, 264` | The 33 remote tests test code that never runs on Windows: skip them there (P1) |
| `tests/windows-known-failures.txt` may only shrink | decision 1302 (113 P5); the file's own header; it holds no file today | Skips go into the test files, not into the list |
| Mode tests stay Mac-only | decision 1320 (114 P4) | Same reading for the 0600/0700 checks of the remote files |
| The existing pattern for POSIX-only tests is a `skipIf` on win32 | `grep -rhoE "(it\|describe)\.skipIf\([^)]*\)" tests`: 22 `it.skipIf(process.platform === 'win32')`, 20 `describe.skipIf(...)`; `tests/filesFifo.test.ts:17-18` (`const itPosix = it.skipIf(process.platform === 'win32')` with a comment) | Follow it (P1) |
| `remoteHost.test.ts` fails 16 of 16 on `The socket could not be made private.` | `src/main/remote/host.ts:182` (`modeOf(dir) !== 0o700`), `:210`; test file describe at `tests/remoteHost.test.ts:80` | Skip the whole describe |
| `remoteHostSocket.test.ts` fails 6 of 6 (the same 0700 check, and `ENOENT ... host.sock`) | describe at `tests/remoteHostSocket.test.ts:29` | Skip the whole describe |
| `remoteRoundTrip.test.ts` fails 2 of 2 (the same 0700 check) | describe at `tests/remoteRoundTrip.test.ts:41` | Skip the whole describe |
| `remoteHosts.test.ts` fails 3 of 6: two `expected 438 to be 384` (0666 vs 0600), one `'\tmp\h\remote-hosts.json'` vs `'/tmp/h/remote-hosts.json'` | its at `tests/remoteHosts.test.ts:40, 49, 71` | Skip those three its |
| `remoteListFolders.test.ts` fails 2 of 7: `path.endsWith('/A')` and an `idOf` keyed on `'/A'` | its at `tests/remoteListFolders.test.ts:19, 50` (assertions at `:26`, `:55-57`) | Skip those two its |
| `remotePickByValue.test.ts` fails 1 of 4: `spawnSync /usr/bin/mkfifo ENOENT` | it at `tests/remotePickByValue.test.ts:43` (call at `:45`) | Skip that it |
| `remoteVariants.test.ts` fails 1 of 7: `expected 438 to be 384` | it at `tests/remoteVariants.test.ts:36` | Skip that it |
| `probeRemote.test.ts` fails 2 of 7: `'\tmp\claunes-probe-remote-ws-...'` vs `/^\/tmp\//`, and `the server printed no folder` after an uncaught `spawn /bin/sh ENOENT` (`mkfifo`, `nc -lU`) | its at `tests/probeRemote.test.ts:36, 81` (assertion at `:45`, timer at `:88`) | Skip those two its; the skip also ends the unhandled `/bin/sh` error |
| `chatHandoverManager.test.ts` "the IPC handlers (B22)" fails 4 of 4 on the loaded Windows runner: three `Test timed out in 30000ms`, then `Handler registered twice: sessions:list` | CI log of run 46417782499; describe at `tests/chatHandoverManager.test.ts:311`; helper `handlers(h)` at `:313-323` runs `vi.resetModules()` and a fresh `await import('../src/main/ipc/sessions')` in every test | The per-test re-import is what times out; a timed-out import leaves the shared router registered, so the next test fails |
| The router refuses a second registration and has no reset | `src/main/ipc/router.ts:24` (`Handler registered twice: ${channel}`); `createApiRouter` exports no clear | Register once per file instead of resetting (P2) |
| The handlers look up the manager and `recordStart` at call time | `src/main/ipc/sessions.ts:35-41` (`sessionManager()`, `spacesService().recordStart(...)` inside each handler); mocks at `tests/chatHandoverManager.test.ts:7-10` read `ipc.manager` and `ipc.recordStart` when called | One registration serves every test; each test only swaps `ipc.manager` and `ipc.recordStart` |
| Nothing else in the file imports or registers `ipc/sessions` | `grep -n "registerSessions\|ipc/sessions" tests/chatHandoverManager.test.ts`: only `:315`, `:320` | A `beforeAll` registration cannot collide |
| From a working directory with a lowercase drive letter every file fails with `TypeError: Cannot read properties of undefined (reading 'config')` at the first `describe`, "no tests" | `cd /c/_Work/...` in Git Bash: `node -p "process.cwd()"` prints `c:\_Work\...`; `node scripts/run-tests.mjs tests/version.test.ts` gives `Tests no tests` while vitest prints `RUN v5.1.0 C:/_Work/...` | vitest loads its runner twice under two spellings of one path |
| Spawning vitest with the drive letter uppercased fixes it | probe 2026-11-30 from the same `c:\` shell: `spawnSync(electron, ['node_modules/vitest/vitest.mjs','run','tests/version.test.ts'], { cwd: process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase()), env: {...process.env, ELECTRON_RUN_AS_NODE: '1'} })` gives `Tests 2 passed (2)` | Fix in `scripts/run-tests.mjs` (P3) |
| `testCommand` is pure and already pinned by a test | `scripts/run-tests.mjs:8-10`; `tests/npmScripts.test.ts:44-52` (`toEqual` on `{ command, args, env }`) | Adding `cwd` changes that `toEqual`: the test is updated in this slice |
| PowerShell and a `cd 'c:\...'` in Git Bash both normalise to `C:` | probe 2026-11-30: `node -p "process.cwd()"` prints `C:\...` in both | The Red evidence must start from `cd /c/...` in Git Bash, or call `testCommand` directly |
| The reviewer and the coder have no Windows check today | `.claude/agents/claunes-reviewer.md:13-26` (check list 1-6, no Windows line); `.claude/skills/claunes-slice/SKILL.md:24-28` (section "2. Red") | One line in each (P4) |

## Behaviour

1. **Remote tests skip on Windows** (P1). In each file below, a guard named `macOnly` is declared once after the imports:
   ```ts
   // Remote access is Mac-only (slice 122 P23): <reason>. Skipped on Windows only; the Mac runs it (slice 124).
   const macOnly = process.platform === 'win32'
   ```
   and the named describe or its take `.skipIf(macOnly)`. Nothing else in these files changes: no setup, call or assertion.

   | File | Guard | `<reason>` in the comment |
   |---|---|---|
   | `tests/remoteHost.test.ts` | `describe.skipIf(macOnly)('remote host (122c, B2.4-B2.8)', ...)` (`:80`) | `the host socket needs POSIX modes 0700/0600` |
   | `tests/remoteHostSocket.test.ts` | `describe.skipIf(macOnly)('remote host socket (122c, B2.3)', ...)` (`:29`) | `the host socket needs POSIX modes 0700/0600` |
   | `tests/remoteRoundTrip.test.ts` | `describe.skipIf(macOnly)('client against a real host (122d)', ...)` (`:41`) | `the host socket needs POSIX modes 0700/0600` |
   | `tests/remoteHosts.test.ts` | `it.skipIf(macOnly)` on `the file is private (0600) and holds version 1` (`:40`), `setAttached is read back; removing the attached host clears it` (`:49`), `paths.remoteHostsFile lives in CLAUNES_HOME` (`:71`) | `POSIX modes and '/' paths` |
   | `tests/remoteListFolders.test.ts` | `it.skipIf(macOnly)` on `lists the sub-folders sorted without case, hides dot folders and files, marks repos` (`:19`), `a folder whose device and inode match a refused root is refused whatever its name (item 6)` (`:50`) | `'/' paths` |
   | `tests/remotePickByValue.test.ts` | `it.skipIf(macOnly)` on `a FIFO is left out and does not block the pick (item 2)` (`:43`) | `mkfifo` |
   | `tests/remoteVariants.test.ts` | `it.skipIf(macOnly)` on `the export is saved private (0600) and its dialog carries the secrets note (decision 53, item 1)` (`:36`) | `POSIX modes` |
   | `tests/probeRemote.test.ts` | `it.skipIf(macOnly)` on `withScratch removes the folder it made when the body throws, and never removes a folder it was given` (`:36`), `the cleanup kills the server loop that still waits for a client, and its watchdog, and removes the folder` (`:81`) | `/tmp, /bin/sh, mkfifo and nc -lU` |

   Total: 3 describes (24 tests) and 9 its, 33 tests. `tests/windows-known-failures.txt` is not edited.

2. **chatHandoverManager registers once** (P2), `tests/chatHandoverManager.test.ts`, describe `the IPC handlers (B22): recordStart is for sessions only`:
   - `registerSessions` is imported statically at the top of the file (`import { registerSessions } from '../src/main/ipc/sessions'`; revised by waldo in review). A `beforeAll(() => { ipc.handlers.clear(); registerSessions() })` inside that describe runs once, synchronously.
   - `handlers(h)` becomes a plain (non-async) function: no `vi.resetModules()`, no import, no `ipc.handlers.clear()`, no `registerSessions()`. It sets `ipc.manager = h.manager`, makes `recordStart = vi.fn()`, sets `ipc.recordStart = recordStart`, and returns `{ call, recordStart }` with `call` as today.
   - The four tests keep their setup, calls and assertions; their `await handlers(h)` may stay.
   - Add `beforeAll` to the `vitest` import (`tests/chatHandoverManager.test.ts:4`); `vi` stays (`vi.fn`, `vi.mock`, `vi.hoisted`).
   - No timeout is added or changed.

3. **run-tests normalises the drive letter** (P3), `scripts/run-tests.mjs`:
   - `testCommand(electronPath, argv, env, cwd = process.cwd(), platform = process.platform)` returns `{ command, args, env, cwd }`.
   - On `win32`, `cwd` is the given folder with a lowercase drive letter at the start uppercased: `cwd.replace(/^[a-z]:/, (d) => d.toUpperCase())`. Anything else, and every other platform, returns `cwd` unchanged.
   - The main block passes `cwd` to `spawnSync(command, args, { cwd, env, stdio: 'inherit' })`.
   - The header comment gets one sentence: `On Windows the drive letter is uppercased: from a c:\ working directory vitest loaded its runner twice and every file had no tests (slice 124).`

4. **Reviewer and coder check for Windows** (P4). One line each, appended verbatim:
   - `.claude/agents/claunes-reviewer.md`, to check 4 (**Tests**), as a new sentence at its end: `A new or changed test that relies on POSIX file modes, mkfifo, /bin/sh, a unix socket or a '/'-literal path either passes on Windows or carries it.skipIf/describe.skipIf(process.platform === 'win32') with a comment saying why; tests/windows-known-failures.txt never grows (decision 1302, slice 124).`
   - `.claude/skills/claunes-slice/SKILL.md`, at the end of section "2. Red", as a new paragraph: `A test that relies on POSIX file modes, mkfifo, /bin/sh, a unix socket or a '/'-literal path passes on Windows or carries it.skipIf/describe.skipIf(process.platform === 'win32') with a comment saying why. Never add a line to tests/windows-known-failures.txt (decision 1302).`

5. **Where it is coded** (P5): on Windows x64 (this slice's evidence needs it). The coder checks `process.platform` first (`node -p process.platform`); anything but `win32` stops the run with the report `Slice 124 must be coded on Windows (P5): start /dev-loop on the Windows PC.` and changes nothing.

## Interfaces

```js
// scripts/run-tests.mjs
export function testCommand(electronPath, argv, env, cwd = process.cwd(), platform = process.platform) {
  return {
    command: electronPath,
    args: ['node_modules/vitest/vitest.mjs', 'run', ...argv],
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    cwd: platform === 'win32' ? cwd.replace(/^[a-z]:/, (d) => d.toUpperCase()) : cwd
  }
}
// main: const { command, args, env, cwd } = testCommand(electronPath, process.argv.slice(2), process.env)
//       spawnSync(command, args, { cwd, env, stdio: 'inherit' })
```

```ts
// tests/chatHandoverManager.test.ts: static import at the top (revised by waldo in review), describe 'the IPC handlers (B22): recordStart is for sessions only'
import { registerSessions } from '../src/main/ipc/sessions'
beforeAll(() => {
  ipc.handlers.clear()
  registerSessions()
})
function handlers(h: ReturnType<typeof setup>) {
  ipc.manager = h.manager
  const recordStart = vi.fn()
  ipc.recordStart = recordStart
  const call = (name: string, ...args: unknown[]) => ipc.handlers.get(`sessions:${name}`)!(...args)
  return { call, recordStart }
}
```

## Decisions

Followed: 1302 (the known-failures list only shrinks), 1320 (mode tests stay Mac-only), 1402 (the Windows job stays report-only), slice 122
P23 (Remote access is Mac-only).

- P1 = decision 1475 (waldo, 2026-11-30): the 33 remote tests that test Mac-only code get `skipIf(process.platform === 'win32')` per test, or per describe where every test fails, with a comment naming slice 122 P23. The separator-only tests are skipped too, not rewritten. Remote access on Windows stays a later spec.
- P2 = decision 1476 (waldo, 2026-11-30): `chatHandoverManager` registers the session handlers once per describe in a `beforeAll`, without `vi.resetModules()`; each test only swaps `ipc.manager` and `ipc.recordStart`. No timeout change, no Windows skip. Revised by waldo in review: static import (`import { registerSessions } from '../src/main/ipc/sessions'` at the top, a synchronous `beforeAll`), because the dynamic import in the hook timed out at 30 s under full-suite load.
- P3 = decision 1477 (waldo, 2026-11-30): the lowercase-drive-letter fix is in this slice: `scripts/run-tests.mjs` uppercases the drive letter of the spawn's `cwd` on win32.
- P4 = decision 1478 (waldo, 2026-11-30): against the next time, one line in `claunes-reviewer` (check 4) and one in `claunes-slice` (section 2): a POSIX-only test passes on Windows or skips there with a reason; the known-failures list never grows. No CI change.
- P5 = decision 1479 (waldo, 2026-11-30): the slice is coded on Windows; the coder's report carries the full Windows `npm test` from a lowercase `c:\` working directory with 0 failed files. The Mac side is Mac CI on the landed commit. A coder on another platform stops and reports.

## Tests (Red first)

Red evidence, before any change, from Git Bash on Windows after `cd /c/<repo>` (so `node -p "process.cwd()"` prints a lowercase `c:`):

- `npm test -- tests/version.test.ts` gives `Tests no tests` (the drive-letter fault).
- From PowerShell in `C:\<repo>`: `npm test -- tests/chatHandoverManager.test.ts tests/probeRemote.test.ts tests/remoteHost.test.ts tests/remoteHostSocket.test.ts tests/remoteHosts.test.ts tests/remoteListFolders.test.ts tests/remotePickByValue.test.ts tests/remoteRoundTrip.test.ts tests/remoteVariants.test.ts` gives `Test Files 8 failed | 1 passed (9)` (chatHandoverManager passes alone; its failure shows only under full load, see the CI log in the verification table).

New and changed tests:

- `tests/npmScripts.test.ts` "run-tests > runs vitest under Electron as Node and passes every argument through": `testCommand('/e', ['--exclude', 'x'], { A: '1' }, '/r', 'darwin')` equals `{ command: '/e', args: ['node_modules/vitest/vitest.mjs', 'run', '--exclude', 'x'], env: { A: '1', ELECTRON_RUN_AS_NODE: '1' }, cwd: '/r' }`.
- `tests/npmScripts.test.ts` "run-tests > uppercases a lowercase drive letter on Windows only" (new): `testCommand('e', [], {}, 'c:\\w\\r', 'win32').cwd` is `'C:\\w\\r'`; `testCommand('e', [], {}, 'C:\\w\\r', 'win32').cwd` is `'C:\\w\\r'`; `testCommand('e', [], {}, 'c:\\w\\r', 'darwin').cwd` is `'c:\\w\\r'`; `testCommand('e', [], {}, '\\\\srv\\share', 'win32').cwd` is `'\\\\srv\\share'`.
- `tests/chatHandoverManager.test.ts`, the four tests of "the IPC handlers (B22)": unchanged setup, calls and assertions; now one registration.
- The 33 skipped tests: unchanged; on the Mac they still run and pass.

Named mutation, run once and restored:

- M-a: in `scripts/run-tests.mjs` replace `cwd.replace(/^[a-z]:/, (d) => d.toUpperCase())` with `cwd`. "run-tests > uppercases a lowercase drive letter on Windows only" must fail.

## Smoke

No app launch: the slice changes tests, one test script and two workflow files. The smoke is the full suite on Windows:

1. Git Bash, `cd /c/<repo>`; `node -p "process.cwd()"` must start with `c:` (lowercase), then `npm test`. The `Test Files` and `Tests`
   summary lines must have no `failed` count (vitest prints `Test Files  N passed | M skipped (T)`).
2. The same `npm test` from PowerShell in `C:\<repo>`, same condition.

Record both pairs of summary lines in the report. `scripts/ci-windows.mjs` is not run (it also builds and smokes the app).

Any failure in a file this slice does not own is listed by name in the report and is not the coder's to fix.

## Files

Owned: `scripts/run-tests.mjs`, `tests/chatHandoverManager.test.ts`, `tests/probeRemote.test.ts`, `tests/remoteHost.test.ts`,
`tests/remoteHostSocket.test.ts`, `tests/remoteHosts.test.ts`, `tests/remoteListFolders.test.ts`, `tests/remotePickByValue.test.ts`,
`tests/remoteRoundTrip.test.ts`, `tests/remoteVariants.test.ts`.

Edits to other files, one change each: `tests/npmScripts.test.ts` (the `run-tests` describe: one test updated, one added);
`.claude/agents/claunes-reviewer.md` (one sentence in check 4); `.claude/skills/claunes-slice/SKILL.md` (one paragraph in section 2);
`docs/slices/STATUS.md` (row 124); `docs/WINDOWS-ROADMAP.md` (one line under "Known facts": `Slice 124 (2026-11-30): Remote access tests skip on Windows (122 P23); npm test uppercases the drive letter of its cwd.`).

## Done when

The coder's report shows the Red evidence, M-a failing the named test, and the Windows smoke with 0 failed files; `claunes-reviewer` says
LAND; the part lands on main; Mac CI on the landed commit is green; STATUS row 124 is `done`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
