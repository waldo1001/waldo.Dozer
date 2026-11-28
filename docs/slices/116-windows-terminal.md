---
slice: 116
title: Windows terminal: PowerShell
parts: 116a, 116b
depends: 113, 114a
owns.116a: src/main/terminal/powershellInit.ts, src/main/terminal/ptyEnd.ts, tests/terminalPowershellInit.test.ts, tests/terminalWindowsShell.test.ts, tests/terminalWindowsBusy.test.ts, tests/profilesLoginShellWindows.test.ts, scripts/probe-terminal-windows.cjs
edits.116a: src/main/terminal/shellEnv.ts, src/main/terminal/service.ts, src/main/terminal/output.ts, src/main/terminal/ptyHost.ts, src/main/profiles/loginShell.ts, docs/SDK-FACTS.md, docs/WINDOWS-ROADMAP.md, docs/slices/STATUS.md, README.md
owns.116b: tests/runnableWindows.test.ts
edits.116b: src/shared/runnable.ts, src/renderer/src/chat/Markdown.tsx, docs/slices/STATUS.md
---

# Slice 116: Windows terminal: PowerShell

`queued`, released by Gunter for waldo 2026-11-26. Depends on: 113 (Windows install, the Claude binary, the Windows CI job) and 114a (private home). Decisions: 65, 80, 93-96 (terminal), 100, 106,
113, 1298-1314, 1317-1327 stand; 1328-1339 (P1-P12 below, in order) add to them (P3 revises slice 24's argv rule for Windows only). Owns: see the frontmatter. Parts 116a (main),
then 116b (renderer). Third slice of the Windows port (`docs/WINDOWS-ROADMAP.md`, row c).

## Goal

On Windows the Terminal tab of a Claude session starts PowerShell (7 when installed, else the built-in 5.1) with the user's profile, the account put back
and the credentials scrubbed before every prompt, UTF-8 output, and the prompt and exit-status markers Run needs; Run and Sign in work, the busy check
works without a process name, and shells end without POSIX signals. Code blocks get Run on Windows only for PowerShell and neutral languages.

Out of scope, by name: Codex and Copilot terminals on Windows (those accounts refuse Windows, 113 P3); Git Bash and cmd as shells; reading PATH from the
registry (P7); packaging (row d, which must ship `node-pty/build/Release/conpty/` unpacked, P12); the Mac's zsh/bash behaviour (unchanged).

## Verified against the code (2026-11-26, main at 7f7f96f)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The shell is `SHELL` when it is an absolute zsh/bash, else `/bin/zsh`; args `-l` (zsh) or `--rcfile <init>/bash/bashrc -i` | `src/main/terminal/shellEnv.ts:10-33` | Add the Windows branch (B1, B2); `ShellName` gets `'pwsh' \| 'powershell'`. |
| The shell env is the account's session env plus `TERM`, `COLORTERM`, `TERM_PROGRAM`, `CLAUNES_TERMINAL`, `CLAUNES_CONFIG_DIR`, `LANG`, and `ZDOTDIR` for zsh | `src/main/terminal/shellEnv.ts:68-106` | Unchanged for PowerShell except no `ZDOTDIR` (already zsh-only). |
| zsh/bash init: load the user's rc files, then `_claunes_enforce` (CLAUDE_CONFIG_DIR from CLAUNES_CONFIG_DIR, unset `SCRUBBED_ENV_NAMES` and prefixes) before every prompt; then status OSC and prompt marker | `src/main/terminal/shellInit.ts:83-116,131-199` | B3 builds the same for PowerShell. |
| `SCRUBBED_ENV_NAMES` (11 names) and `SCRUBBED_ENV_PREFIXES` (`CLAUDECODE`, `CLAUDE_CODE_`, `CLAUDE_CONFIG_DIR`) | `src/main/profiles/env.ts:7-22` | The PowerShell init takes them from the same constants. |
| The service writes the init at creation and spawns `pickShell(base.SHELL)` | `src/main/terminal/service.ts:102,205-210` | Windows spawns PowerShell with `-EncodedCommand` (B2) and writes no init files (B3.6). |
| Busy = `basename(pty.process)` is not the shell's name | `src/main/terminal/service.ts:123-131` | On Windows `pty.process` is the `name` option: `get process() { return this._name; }` (`node_modules/node-pty/lib/windowsTerminal.js:181-185`), always `xterm-256color` → always busy. B4 replaces it on Windows. |
| `kill(signal)` on Windows throws `Signals not supported on windows.` (deferred) | `node_modules/node-pty/lib/windowsTerminal.js:147-156` | Every `kill('SIGHUP')`/`kill('SIGKILL')` (`service.ts:299,309,324,345,425,427,465`) goes through `endPty` (B5). |
| The prompt marker is seen in `output.ts` | `src/main/terminal/output.ts:5,37` | B4 hooks the busy flag there. |
| The refusal notice reads ``Not run: the terminal is busy (${result.process}). …`` | `src/renderer/src/terminal/notice.ts:7` | Windows sends process `a command is running` (P5); no renderer change. |
| The login PATH runs `SHELL -ilc 'echo -n "$PATH"'` with `SHELL` defaulting to `/bin/zsh` | `src/main/profiles/loginShell.ts:7-14` | On Windows it fails silently today; B6 skips it there. |
| Run languages and console prompts | `src/shared/runnable.ts:3-24`; used only in `src/renderer/src/chat/Markdown.tsx:40` | 116b. |
| Probe on Gunter's PC (2026-11-26, Windows 10.0.26300, Electron 45.2.3 as node, node-pty 1.1.0): a PowerShell 5.1 `prompt` function that prints `ESC]6973;claunes-status;<rc>BEL ESC]6973;claunes-prompt BEL` passes both markers through ConPTY, with the system ConPTY and with the bundled `conpty.dll` (`useConptyDll: true`); `cmd /c exit 3` gives status `3`; `pty.process` during `ping` is `"xterm-256color"` | `scratchpad/probe-conpty.cjs` | B3 and B4 hold on Windows. |
| Same probe: closing the shell prints `Error: AttachConsole failed` from `node-pty/lib/conpty_console_list_agent.js:13` (a helper process node-pty forks on kill) | same | Noise only; recorded in SDK-FACTS, not fixed. |
| Probe: `powershell.exe -NoLogo -NoProfile -NoExit -EncodedCommand <base64 UTF-16LE>` runs the init (a global set there is visible at the prompt); PSReadLine `2.0.0`, PowerShell `5.1.26100.9818`; no `ESC[?2004h` (no bracketed paste); `$a = 1\r$a + 41\r` prints `42`; after `[Console]::OutputEncoding = UTF8 (no BOM)`, `"hé ──"` prints `hé ──` | `scratchpad/probe-ps.cjs` | B2, B3 and Run (line by line) hold on 5.1. |
| This PC has `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe` and no `pwsh` | `where pwsh powershell` | pwsh is probed by the coder in step 1 on the Windows CI runner, which has PowerShell 7 (B8). |
| Execution policy here: CurrentUser `RemoteSigned`, others Undefined (a default client is `Restricted`) | `Get-ExecutionPolicy -List` | Why the init goes in as a command, not a file (P3). |

## Behaviour

### 116a: main

**B1. Which shell** (`pickShell` in `shellEnv.ts`, new signature below). On `win32`: the first `pwsh.exe` found in the directories of `PATH` (split on `;`,
each joined with `pwsh.exe`, first that `existsSync`), else `<SystemRoot>\System32\WindowsPowerShell\v1.0\powershell.exe` (`SystemRoot` from the env, default
`C:\Windows`); name `'pwsh'` or `'powershell'` (P1). Other platforms unchanged.

**B2. How it starts** (`shellArgs`). PowerShell gets exactly `['-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand', <base64 of the UTF-16LE init text of B3>]`
(P3). The init holds no secret, no path and no env value: everything account-specific comes from the env at run time. zsh/bash args unchanged.

**B3. The init** (`powershellInitScript(options)` in `src/main/terminal/powershellInit.ts`), in this order:
1. Capture before anything else: `Set-Variable -Name ClaunesConfigDir -Scope Global -Option Constant -Value $env:CLAUNES_CONFIG_DIR` (the rc-proof copy, like
   zsh's `typeset -r`).
2. The user's profile (P2): for each of `$PROFILE.AllUsersAllHosts`, `$PROFILE.AllUsersCurrentHost`, `$PROFILE.CurrentUserAllHosts`,
   `$PROFILE.CurrentUserCurrentHost`, when `Test-Path` is true, dot-source it inside `try { . $p } catch { Write-Warning "Claunes: profile $p failed: $_" }`.
   The user's execution policy applies to these files as in their own PowerShell window.
3. UTF-8 (P8): `[Console]::InputEncoding = [Console]::OutputEncoding = $global:OutputEncoding = New-Object System.Text.UTF8Encoding $false`.
4. Test copy only (`options.noHistory`, from `isTestCopy`): `if (Get-Module PSReadLine) { Set-PSReadLineOption -HistorySaveStyle SaveNothing }`.
5. `function global:_claunes_enforce`: `$env:CLAUDE_CONFIG_DIR = $global:ClaunesConfigDir` when it is not empty, else `Remove-Item Env:CLAUDE_CONFIG_DIR`;
   `Remove-Item Env:<name>` for each of `SCRUBBED_ENV_NAMES`; and for each env var whose name starts (case-insensitively) with a prefix of
   `SCRUBBED_ENV_PREFIXES` other than `CLAUDE_CONFIG_DIR`, `Remove-Item`. Every `Remove-Item` with `-ErrorAction SilentlyContinue`.
6. The prompt: `$global:_claunes_user_prompt = $function:prompt` (the user's, after the profile), then `function global:prompt` whose FIRST statement is
   `$ok = $?`, then `$rc = 1`, then `try { $rc = if ($ok) { 0 } elseif ((Test-Path variable:global:LASTEXITCODE) -and $global:LASTEXITCODE) { $global:LASTEXITCODE } else { 1 } } catch { $rc = 1 } finally { _claunes_enforce }`
   (a strict-mode profile makes an unset `$global:LASTEXITCODE` throw; the account must go back whatever happens), then `$up = try { & $global:_claunes_user_prompt } catch { "PS $($executionContext.SessionState.Path.CurrentLocation)> " }`
   (a throwing user prompt must not drop the markers), then returns `"$([char]27)]6973;claunes-status;$rc$([char]7)$([char]27)]6973;claunes-prompt$([char]7)" + $up`. Order: status OSC, marker, user prompt. Never restore the single expression `... + (& $global:_claunes_user_prompt)` or the bare `$global:LASTEXITCODE` read (round 1 and 2 of the review).
7. `_claunes_enforce` runs once at the end of the init.
On Windows `writeShellInit` is not called (nothing reads those files there; the Mac keeps writing them).

**B4. Busy on Windows** (P4, P5; `service.ts`, `output.ts`). Each `ShellEntry` gets `awaitingPrompt: boolean` (false at spawn). On Windows:
- `input(id, data)` and every Run/Sign in write set it to `true` when the written text contains `\r`;
- `Output` reports each prompt marker (a callback or a counter the service reads), which sets it to `false`;
- `busyName(entry)` returns `'a command is running'` while it is `true`, else `null`.
A multi-line Run clears it at the first line's prompt (PSReadLine has no bracketed paste); accepted (P4). On other platforms `busyName` is unchanged.

**B5. Ending shells** (`endPty(pty, platform, signal)` in `src/main/terminal/ptyEnd.ts`). On `win32` it calls `pty.kill()` with no argument (and nothing more for a
`SIGKILL` request after an earlier end); elsewhere `pty.kill(signal)`. Every `kill('SIGHUP')` and `kill('SIGKILL')` in `service.ts` goes through it. Slice 106's
wait sequence is unchanged; on Windows the first step already ends the shell, so the `SIGKILL` step finds it gone.

**B6. PATH** (P7, `loginShell.ts`). On `win32`, `captureLoginShellPath` resolves `undefined` at once without running anything, so every caller uses the
app's own `PATH` (as it does today after the silent failure).

**B7. Docs.** `docs/SDK-FACTS.md` gets "Terminal on Windows (slice 116)" with the probe rows of the table and B8's results; `docs/WINDOWS-ROADMAP.md` row c
gets "slice 116"; `README.md` one line: the Windows terminal is PowerShell.

**B8. Probe step 1** (`scripts/probe-terminal-windows.cjs`, run on the Windows CI runner through `gh workflow run ci.yml --ref <branch>` with a temporary
step that the coder removes before review, or by Gunter on Windows as M1 when the runner cannot): with `pwsh.exe` (the runner has PowerShell 7) repeat
both probes of the table (markers and status `3`, `-EncodedCommand` init, PSReadLine version, bracketed paste on or off, UTF-8). Stop and report if pwsh
behaves differently from 5.1 in a way B3 does not cover.

### 116b: renderer

**B9. Run on Windows** (P6, `src/shared/runnable.ts`). `isRunnableLang(lang, platform)` takes the platform: on `'win32'` the list is
`['console', 'powershell', 'pwsh', 'ps1', 'ps']` plus unlabelled; elsewhere today's `['bash', 'sh', 'zsh', 'shell', 'console']` plus unlabelled.
`Markdown.tsx` passes `runPlatform()`: `'win32'` when `navigator.userAgent` contains `Windows`, else `'other'`.

**B10. PowerShell prompts in console blocks** (P9, every platform). In `commandText` for `console`, a line counts as a prompt line when it starts with
`$ `, `% `, `PS> ` or matches `^PS [^>\n]*> `; its prefix (up to and including that `> ` or the `$ `/`% `) is removed.

## Interfaces

```ts
// src/main/terminal/shellEnv.ts
export type ShellName = 'zsh' | 'bash' | 'pwsh' | 'powershell'
export function pickShell(shell: string | undefined, executable?: (path: string) => boolean, platform?: NodeJS.Platform, env?: NodeJS.ProcessEnv, exists?: (path: string) => boolean): { path: string; name: ShellName }
export function shellArgs(name: ShellName, initDir: string, options?: { noHistory?: boolean }): string[]
// src/main/terminal/powershellInit.ts
export function powershellInitScript(options?: { noHistory?: boolean }): string
export function encodePowershellCommand(script: string): string // Buffer.from(script, 'utf16le').toString('base64')
// src/main/terminal/ptyEnd.ts
export function endPty(pty: Pick<PtyLike, 'kill'>, platform: NodeJS.Platform, signal: 'SIGHUP' | 'SIGKILL'): void
// src/main/profiles/loginShell.ts
export function captureLoginShellPath(shell?: string, platform?: NodeJS.Platform): Promise<string | undefined>
// src/shared/runnable.ts
export type RunPlatform = 'win32' | 'other'
export function isRunnableLang(lang: string | null, platform?: RunPlatform): boolean // default 'other'
export function runPlatform(userAgent?: string): RunPlatform
```

The service gets the platform from a new optional dep `platform?: NodeJS.Platform` (default `process.platform`), so tests run the Windows paths on the Mac.

## Decisions

Followed: 65, 80, 93-96, 100, 106, 113, 1298-1314, 1317-1327. Answers by Gunter for waldo (decision 1298), 2026-11-26:

- **P1** Shell: PowerShell 7 (`pwsh.exe` on PATH) when installed, else the built-in Windows PowerShell 5.1.
- **P2** The user's PowerShell profiles load first (with their own execution policy), then Claunes puts the account back, again before every prompt.
- **P3** The init goes in as `-NoExit -EncodedCommand`; on Windows slice 24's rule "argv holds only the init location" becomes "argv holds no secret and no env value".
- **P4** Busy on Windows: from a sent Enter until the next Claunes prompt marker.
- **P5** The busy notice names `a command is running` on Windows.
- **P6** On Windows Run shows on unlabelled, console, powershell, pwsh, ps1 and ps blocks; not on bash, sh, zsh or shell. The Mac keeps today's list.
- **P7** PATH on Windows: the app's own PATH; the login-shell capture is skipped there, and nothing is read from the registry.
- **P8** The Windows terminal switches to UTF-8 (input, output, `$OutputEncoding`) after the profile.
- **P9** `PS> ` and `PS <path>> ` count as console prompts on every platform.
- **P10** Two parts: 116a (main), then 116b (renderer).
- **P11** Depends on 113 and 114a.
- **P12** The terminal uses node-pty's bundled ConPTY (`useConptyDll: true`) on Windows; the packaging slice ships `build/Release/conpty/` unpacked.

## Tests (Red first)

116a, all on the Mac with fakes (`platform: 'win32'` passed in):
- `tests/terminalWindowsShell.test.ts`: `pickShell(undefined, x, 'win32', { PATH: 'C:\\a;C:\\p7', SystemRoot: 'C:\\Windows' }, (p) => p === 'C:\\p7\\pwsh.exe')` → `{ path: 'C:\\p7\\pwsh.exe', name: 'pwsh' }`.
- same, `exists` always false → `{ path: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', name: 'powershell' }`; with `SystemRoot: 'D:\\W'` → under `D:\\W`.
- `pickShell('/bin/bash', () => true, 'darwin')` → bash, as today.
- `shellArgs('powershell', '/init')` → length 5, first four `['-NoLogo','-NoProfile','-NoExit','-EncodedCommand']`, and the 5th decodes (base64 → UTF-16LE) to `powershellInitScript({})`.
- `shellArgs('pwsh', '/init')` → same shape; and no element contains `CLAUNES_CONFIG_DIR`'s value or a path (B2) for an env with `CLAUNES_CONFIG_DIR=C:\\acct`.
- `tests/terminalPowershellInit.test.ts`: the script's first statement creates the constant `ClaunesConfigDir` from `$env:CLAUNES_CONFIG_DIR`, before the first `$PROFILE` line.
- the four profile paths appear in the order of B3.2, each in a `try`/`catch` with `Write-Warning`.
- the script removes every name of `SCRUBBED_ENV_NAMES` and loops over the prefixes `CLAUDECODE` and `CLAUDE_CODE_`, and never removes by the prefix `CLAUDE_CONFIG_DIR`.
- the `prompt` function's first statement is `$ok = $?`, and it returns the status OSC, then the prompt marker, then the user's prompt (string order).
- `{ noHistory: true }` contains `-HistorySaveStyle SaveNothing`; `{}` does not.
- the script sets `[Console]::OutputEncoding` and `$global:OutputEncoding` to UTF-8 without BOM, after the profile lines.
- the script contains no `C:\\`, no `/Users/` and no `$env:` value other than `CLAUNES_CONFIG_DIR` read at run time.
- `tests/terminalWindowsBusy.test.ts`: a fake pty (`process` always `'xterm-256color'`), `platform: 'win32'`: after spawn and the first marker, a Run is accepted; `input(id, 'sleep 5\r')` → the next Run is refused with `{ ok: false, reason: 'busy', process: 'a command is running' }`; after a chunk with the prompt marker → accepted again.
- same file: `input(id, 'abc')` (no `\r`) → not busy.
- same file: ending a session's shell on `win32` calls the fake's `kill` with no argument, never with `'SIGHUP'`; on `darwin` with `'SIGHUP'` as today.
- same file: `endAllAndWait` on `win32` → every fake `kill` called once with no argument, none with `'SIGKILL'`.
- `tests/profilesLoginShellWindows.test.ts`: `captureLoginShellPath(undefined, 'win32')` resolves `undefined` and the injected/mocked `execFile` was not called.

116b, `tests/runnableWindows.test.ts`:
- `isRunnableLang('powershell', 'win32')`, `'pwsh'`, `'ps1'`, `'PS'`, `'console'`, `null` → true; `'bash'`, `'sh'`, `'zsh'`, `'shell'` on `win32` → false.
- `isRunnableLang('bash')` and `isRunnableLang('bash', 'other')` → true; `isRunnableLang('powershell', 'other')` → false.
- `runPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) … Electron/45.2.3')` → `'win32'`; a Mac user agent → `'other'`.
- `commandText('console', 'PS> git status\nOn branch main\nPS C:\\repo> npm test')` → `'git status\nnpm test'`.
- `commandText('console', '$ ls\nfoo')` → `'ls'` (unchanged behaviour).

**Mutations.** 116a M1: in `powershellInitScript`, move `$ok = $?` after `_claunes_enforce` in the prompt; the "first statement is `$ok = $?`" test must fail.
116b M2: remove `'pwsh'` from the Windows list; the `pwsh` case must fail.

## Smoke

On the Mac (each part): `scripts/smoke.sh` as in every slice (scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`, fake SDK); open the
Terminal tab of a fake session: zsh starts, a Run of `echo hi` in a bash block works, as before (no Mac regression). 116b: a `powershell` block has no Run
button on the Mac. Windows: B8 on the CI runner.

## Manual steps for Gunter

- **M1** (after 116a and 116b, not blocking): on Windows, a test copy on a scratch `CLAUNES_HOME` with `CLAUNES_FAKE_SDK=1`: open a session's Terminal tab →
  PowerShell starts with your profile; `$env:CLAUDE_CONFIG_DIR` is the session's account dir; `$env:ANTHROPIC_API_KEY = 'x'` then Enter → gone at the next
  prompt; `"hé ──"` prints right; a `powershell` block's Run works and a `bash` block has no Run; while `Start-Sleep 10` runs, Run is refused with
  "a command is running"; closing the session ends the shell without an error dialog.
  Also on Windows (116b): (1) a `console` block of bash commands (`$ rm -rf build`, `export FOO=1`) is runnable once `$ ` is stripped, and PowerShell
  reports an error for it rather than doing something else; (2) known limits of B10: PowerShell `>> ` continuation lines are dropped (the terminal then
  waits at a continuation prompt), and an output line like `PS output > x` is treated as a prompt. The rendered-session smoke (a `bash` block has Run
  and a `powershell` block has none on a Mac test copy) is covered by M1 instead of the Mac smoke.

## Files

116a owns `src/main/terminal/powershellInit.ts`, `src/main/terminal/ptyEnd.ts`, `scripts/probe-terminal-windows.cjs`, `tests/terminalPowershellInit.test.ts`,
`tests/terminalWindowsShell.test.ts`, `tests/terminalWindowsBusy.test.ts`, `tests/profilesLoginShellWindows.test.ts`; one-concern edits: `shellEnv.ts`
(`pickShell`, `shellArgs`, `ShellName`), `service.ts` (platform dep, Windows spawn without `writeShellInit`, `awaitingPrompt`, `busyName`, `endPty`),
`output.ts` (report each prompt marker), `ptyHost.ts` (pass `useConptyDll: true` on win32, P12), `loginShell.ts` (B6), `docs/SDK-FACTS.md`, `docs/WINDOWS-ROADMAP.md`
(row c), `README.md` (one line), `docs/slices/STATUS.md` (row 116a).
116b owns `tests/runnableWindows.test.ts`; one-concern edits: `src/shared/runnable.ts` (B9, B10), `src/renderer/src/chat/Markdown.tsx` (pass `runPlatform()`),
`docs/slices/STATUS.md` (row 116b).

## Done when

Each part: tests green on the Mac, its mutation fails its named test, the Mac smoke passes, B8 ran (116a), `STATUS.md` row `review (branch <name>)`,
`claunes-reviewer` returned LAND, then the coder lands and sets the row to `done`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions. (Gunter for waldo, decision 1298.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (PowerShell 5.1
  and ConPTY were probed on Windows for this spec; pwsh is B8, step 1.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
