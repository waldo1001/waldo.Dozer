---
slice: 24
title: Terminal tab and "Run" on shell code blocks
parts: 24a, 24b
depends: 14c
notWith: 17b, 21b
owns.24a: src/main/terminal/**, src/main/ipc/terminal.ts, scripts/probe-terminal.mjs, tests/terminalShellEnv.test.ts, tests/terminalShellInit.test.ts, tests/terminalShellInit.real.test.ts, tests/terminalOutput.test.ts, tests/terminalInput.test.ts, tests/terminalService.test.ts, tests/terminalIpc.test.ts, tests/terminalQuit.test.ts, tests/terminalPtyReal.test.ts, tests/fakes/fakePty.ts
edits.24a: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/main/sessions/manager.ts, src/main/index.ts, package.json, package-lock.json, electron-builder.yml, docs/SDK-FACTS.md, CLAUDE.md, docs/slices/STATUS.md
owns.24b: src/shared/runnable.ts, src/renderer/src/chat/runScript.tsx, src/renderer/src/panel/panelState.ts, src/renderer/src/panel/RightPanel.tsx, src/renderer/src/panel/panel.css, src/renderer/src/terminal/**, tests/terminalRenderer*.test.ts, tests/chatRunButton.test.ts, tests/panelState.test.ts
edits.24b: src/renderer/src/chat/Markdown.tsx, src/renderer/src/chat/AssistantMessage.tsx, src/renderer/src/chat/ChatPane.tsx, src/renderer/src/chat/chat.css, src/renderer/src/overview/SessionView.tsx, src/renderer/src/overview/overview.css, src/main/sessions/devFakeSdk.ts, README.md, docs/slices/STATUS.md
---
# Slice 24: Terminal tab and "Run" on shell code blocks

**Released by waldo 2026-11-05.** The `P<n>` choices below are decision 100 (all as recommended). Before coding, re-run the "Verified against the code" table (checked at commit `f57c8c3`,
2026-11-05; slices 17, 21 and 21b are queued and edit some of the same files).

`ready`. Two slices, in order (24b needs 24a's IPC; they never run in parallel):

- **24a** main: probes, dependencies, the terminal service (one shell per chat session), shell init files, IPC, contracts.
- **24b** renderer: the right-panel frame with a Terminal tab, the xterm view, the Run button on code blocks, the dev-fake script.

Depends on: 14c (accounts), decision 80 (no secrets in argv), decision 93-96 (waldo, this spec). Must not run in parallel with
**17b** (owns the panel in its own spec, see P1), **21b** (edits `SessionView.tsx`) or any slice that edits `Markdown.tsx`,
`ChatPane.tsx`, `AssistantMessage.tsx`. Decisions: 5, 16, 22, 26, 43, 62, 63, 65, 67, 76, 78, 80, 84, 86, 90, **93, 94, 95, 96**, and the
`P<n>` below.

waldo's request (verbatim): "I want to be able to run a script in a dedicated session (not always a new one - just like claude desktop)
from the chat window." His screenshot: an assistant message with a fenced shell block (`cd` into a worktree, `git push origin HEAD:main`,
`cd` back, `git merge --ff-only origin/main`).

## Goal

Afterwards an assistant message's shell code block (`bash`, `sh`, `zsh`, `shell`, `console`, or no language) has a **Run** button. A
click writes the block into that chat session's own interactive shell, presses Enter, and shows it in a **Terminal** tab of a right
panel beside the chat. The shell is a real pty (node-pty + xterm.js), starts in the session's folder, runs on the session's account
(`CLAUDE_CONFIG_DIR` of that account, credentials scrubbed), and is reused for every later Run and for typing (cd, env and history
persist) until the app quits or the session is marked Done.

**Out of scope, by name:** the Overview and Files tabs of slice 17 (17b adds them to this frame, P1), diff and browser tabs, more than
one shell per session, split terminals, shells for Done, history or archive sessions, a terminal without a chat session, persisting
terminal output (P9), running a block automatically, Run on inline code, Run in a user message, a "Run anyway" for a busy shell (P4),
an "Ask before Run" setting, quit-guard listing of busy shells (P11), injecting the profile's setup (plugins, shared items, MCP
servers) into a `claude` typed in the shell (P12), shell integration beyond the prompt marker (no command decorations, no cwd tracking),
Windows and Linux.

## Verified against the code (2026-11-05, commit `f57c8c3`)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The right panel does **not exist**: slice 17 is a queued, unapproved spec; no `panel` folder, no `RightPanel` in the renderer | `grep -rli panel src/renderer/src` → nothing; `docs/slices/STATUS.md` row 17 "ready (M1 done)"; `docs/slices/17-right-panel.md:1-3` | This slice builds the panel frame itself (24b), with 17b's own frame rules (P1). Blocker if waldo picks P1 (b) |
| 17 put the terminal tab out of scope and planned the frame as: header button "Panel", Cmd+\, `localStorage` `claunes.panel` `{ open, width }`, default closed, 340 px, min 260, max 640, left-edge resize, narrow rule `open && W >= 420 + width + 6` | `docs/slices/17-right-panel.md:16, 34-41` | Same key, numbers and rule here, so 17b only adds tabs |
| IPC: `API_GROUPS` is a const list; `registerGroup(group, handlers)` registers `<group>:<method>`; `emitEvent(windows, event, payload)` sends `event:<name>` to every window | `src/shared/ipc.ts:4`, `src/main/ipc/registry.ts:12-23` | Add `'terminal'` to `API_GROUPS`; `src/main/ipc/terminal.ts`; one line in `ipc/index.ts` |
| The preload is generic: `invoke` accepts any `isApiChannel` channel, `on` subscribes to any `event:<name>` | `src/preload/index.ts:8-19`, `src/shared/ipc.ts:14-17` | No preload change: new group + new events work as they are |
| The renderer API is a Proxy over `API_GROUPS` | `src/shared/ipc.ts:26-34`, `src/renderer/src/lib/api.ts:13` | `api.terminal.*` needs only the contract and the group name |
| `buildSessionEnv({ base, configDir, loginShellPath, ... })` keeps only HOME, USER, LOGNAME, SHELL, LANG, LC_ALL, LC_CTYPE, TMPDIR, TERM, SSH_AUTH_SOCK, XDG_CONFIG_HOME and PATH, sets `CLAUDE_CONFIG_DIR`, `CLAUNES_AGENTS_SESSION=1`, `CLAUNES_AGENTS_APP`, and runs `assertScrubbed` | `src/main/profiles/env.ts:55-70` | The shell env is built here and only extended with terminal names (B3); `assertScrubbed` runs on the final env |
| Scrubbed names and prefixes are exported constants | `src/main/profiles/env.ts:7-22` (`SCRUBBED_ENV_NAMES`, `SCRUBBED_ENV_PREFIXES`) | The shell init files are generated from these constants, never a second hand-written list |
| `assertNotSourceDir(configDir)` refuses `~/.claude` and anything inside it, but is module-private and compares `resolve()`d paths only | `src/main/sessions/manager.ts:138-145` | 24a adds `export` to it (one word) and also checks the `realpathSync` of the dir (B3.2) |
| The session manager resolves the account as `summary.accountId ?? profile.accountId` through `accountFor` | `src/main/sessions/manager.ts:565-570, 584` | The terminal service uses the same order (B2.3) |
| `sessionManager().list()` returns every summary (repository) | `src/main/sessions/manager.ts:170-172` | Lookup of `projectPath`, `profileId`, `accountId`, `status`, `origin` |
| `onSessionSummary(listener)` observes every published summary in main | `src/main/sessions/singleton.ts:41-44` | Done detection (B6.2) without editing `manager.ts` further |
| `getLoginShellPath()` (async, cached) is what sessions pass as `loginShellPath` | `src/main/profiles/loginShell.ts:17-20`; `src/main/sessions/singleton.ts:57` | The shell gets the same PATH as sessions |
| The project folder check message exists: `The project folder does not exist: <path>` | `src/main/ipc/sessions.ts:12-20` | Same text when the cwd is gone |
| `parseId` (≤ 200 chars) and `parseText` (≤ 1,000,000) validate renderer input | `src/main/sessions/validate.ts:13-21` | Reused for `sessionId`; terminal limits are tighter (B7) |
| Run files live in `<CLAUNES_HOME>/run/<id>/` and `sweep()` at app start deletes every folder without a live owner pid | `src/main/setups/runFiles.ts:11-16, 108-131`; `src/main/index.ts:89` | The shell init files must NOT go under `run/` (they would be swept); they go to `<CLAUNES_HOME>/terminal/init/` (B4) |
| Quit: `will-quit` closes the db and sweeps run files; `killLoginsOnQuit(app, process, ...)` uses `will-quit` + `process.on('exit')`, idempotent | `src/main/index.ts:90-95`; `src/main/auth/quit.ts:11-20` | Same pattern for the shells: `endShellsOnQuit(app, process, service)` (B6.3) |
| No custom app menu: Electron's default menu (with Edit copy/paste roles) is in use | `grep -rn 'Menu\.' src/main` → nothing | Cmd+C/Cmd+V in the terminal go through the default Edit roles; smoke checks it |
| Global shortcuts are a `window` `keydown` listener in `OverviewProvider` calling `matchShortcut` (Cmd+1..9, K, ., N) | `src/renderer/src/overview/OverviewProvider.tsx:111-135`; `src/renderer/src/overview/shortcuts.ts:12-25` | xterm must let Cmd-combinations bubble (B9.4); Cmd+\ is handled in the panel, not in `shortcuts.ts` (P2) |
| `Markdown` overrides `a` and `img`; rehype-highlight runs with `{ detect: false, ignoreMissing: true }`; memoized on `text` | `src/renderer/src/chat/Markdown.tsx:17-49` | A `pre` override reads the block; a React context carries the Run callback (memo does not block context) |
| After rehype-highlight the `pre` node's first child is `code` with `className` `['hljs','language-<lang>']` (lang case kept: `language-Bash`); an unlabelled or indented block has **no** className; the info string after the lang (`title="x"`) is not in the class; the text of all descendants is the source plus one trailing `\n` | probe: `/tmp/claunes-spec-probe/probe.mjs` rendered 10 blocks with `ELECTRON_RUN_AS_NODE=1 electron` (output in this spec's history: `language-bash` → `"cd x\ngit push\n"`, unlabelled → `cls: undefined`) | `codeBlockOf(node)` (B8.1) lowercases the lang and strips one trailing newline |
| `AssistantMessage` is memoized with `itemsEqual`, which compares every key (so `streaming` flips re-render) | `src/renderer/src/chat/AssistantMessage.tsx:43`; `src/renderer/src/chat/model.ts:201-209` | A `streaming` context set in `AssistantMessage` reaches the Run button (B8.3) |
| Markdown renders assistant text and `PlanCard` plans; user messages are not Markdown | `grep -rn '<Markdown' src/renderer/src` → `AssistantMessage.tsx:20`, `pickers/PlanCard.tsx:27` | Run appears in assistant text, subagent text and plan text of a live session only |
| `ChatPane` is used by `SessionView` (live), `ArchiveBrowser` (read-only replay) and `ChatFixtureRoute` | `grep -rn '<ChatPane' src/renderer/src` | Only `SessionView` passes `onRunScript`; replay and fixture show no Run |
| `SessionView` renders header, banner, `.sv-error`, `.sv-chat` (`flex: 1`) inside `.session-view` (column flex) | `src/renderer/src/overview/SessionView.tsx:76-161`; `overview.css:171-210` | A row wrapper `.sv-body` holds `.sv-chat` and the panel |
| Sidebar resize code to copy: pointer handlers, `document.body.classList.add('resizing')` | `src/renderer/src/shell/Layout.tsx:31-49`; `shell/sidebarWidth.ts` | Same for the panel's left edge |
| CSP: `default-src 'self'; style-src 'self' 'unsafe-inline'` | `src/renderer/index.html:5` | xterm's DOM renderer injects `<style>`: allowed; no eval or worker is needed (probe PT-6 confirms; no CSP change) |
| Dependencies are externalized by electron-vite (`require("better-sqlite3")` stays in `out/main/index.js`) | `grep -n better-sqlite3 out/main/index.js` → line 26 | `node-pty` is required at runtime from `node_modules`; nothing to configure in `electron.vite.config.ts` |
| Native modules: `postinstall` runs `electron-builder install-app-deps` (rebuild for Electron); `rebuild-native` script; tests run under `ELECTRON_RUN_AS_NODE=1 electron` | `package.json` `scripts` | node-pty is rebuilt by the same postinstall; tests load the Electron build |
| Packaging: `asarUnpack` lists `node_modules/better-sqlite3/**` and the SDK's darwin binary; hardened runtime with `allow-jit` and `allow-unsigned-executable-memory` | `electron-builder.yml`; `resources/entitlements.mac.plist` | Add `node_modules/node-pty/**` to `asarUnpack` (its `.node` and `spawn-helper` must be real files) |
| `build-app-copy.sh --adhoc` re-signs with `codesign --force --deep --sign -` and verifies `--deep --strict`; default build signs with `Dynex (92A2K3Q7NH)` | `scripts/build-app-copy.sh:88-107` | `spawn-helper` is signed by both paths; probe PT-5 checks it runs from the bundle |
| CI runs on `macos-15` with `npm ci` and `npm test` | `.github/workflows/ci.yml:10-20` | `/bin/zsh` and `/bin/bash` exist in CI; the real-pty test runs there |
| Smoke: `scripts/smoke.sh` (scratch `CLAUNES_HOME`, own `--user-data-dir`, `CLAUNES_TEST_COPY=1`, `SMOKE_KEEP=1`); `scripts/eval-window.mjs <port> '<js>'` evaluates in the window | `scripts/smoke.sh:1-41`; `scripts/eval-window.mjs:1-15` | Smoke drives the Run button and reads the terminal through `eval-window.mjs` |
| The dev fake answers by keywords in the prompt (`auth`, `usage limit`, `fail`, `plan`, `permission`, `question`, else a reply with a `ts` block) | `src/main/sessions/devFakeSdk.ts:1-15, 209-308` | 24b adds a `script` keyword with shell blocks for the smoke |
| Registry versions on 2026-11-05: `node-pty` 1.1.0 (latest; install script `node scripts/prebuild.js \|\| node-gyp rebuild`, dep `node-addon-api ^7.1.0`), `@xterm/xterm` 6.0.0, `@xterm/addon-fit` 0.11.0 | `npm view node-pty version dist-tags scripts dependencies`; `npm view @xterm/xterm version`; `npm view @xterm/addon-fit version` | Pin these exactly (B10); everything else about them is a probe (PT-1..PT-7), nothing is in `SDK-FACTS.md` yet |

## Behaviour

### B1 Where the shell lives (24a, `src/main/terminal/service.ts`)

1. One `TerminalService` per app (`terminalService()` singleton in `src/main/terminal/instance.ts`), holding a `Map<SessionId, ShellEntry>`.
   `ShellEntry = { generation, pty, shellName, output: OutputTracker, state: 'starting' | 'running' | 'exited', exitCode, endWhenIdle: boolean }`.
2. A shell is started lazily by `attach(sessionId)` (the Terminal tab mounts) or `run(sessionId, text)` (a Run click), whichever comes
   first. Later calls reuse it. `generation` is 1 for the first shell of a session in this app run and +1 for every restart.
3. The shell process is a child of the app (decision 5). Quitting the app ends it (B6.3). After a restart a resumed session gets a fresh
   shell on its first `attach`/`run` (decision 94). This is documented in CLAUDE.md (Files, one line).
4. The pty lives in the main process (P3), started with `node-pty`'s `spawn(file, args, { name: 'xterm-256color', cols, rows, cwd, env })`.
   Initial size: the last `resize` seen for that session, else 80 × 24.

### B2 Which sessions may have a shell (24a, `service.ts` `resolveTarget(sessionId)`)

1. The summary must exist in `sessionManager().list()`, else throw `Unknown session`.
2. `origin === 'claunes'` and `status !== 'done'`, else throw `This session has no terminal: it is done or not a Claunes session.`
3. Account: `summary.accountId ?? profileStore.get(summary.profileId)?.accountId`; missing or deleted → throw
   `This session has no account. Attach an account to its profile first.`
4. The project folder must be a directory (`statSync(...).isDirectory()`), else throw `The project folder does not exist: <path>`.

### B3 Environment and argv (24a, `src/main/terminal/shellEnv.ts`, decision 95, decision 80)

1. `buildShellEnv({ base, configDir, loginShellPath, initDir, shellName })` returns
   `buildSessionEnv({ base, configDir, loginShellPath })` plus exactly: `TERM=xterm-256color`, `COLORTERM=truecolor`,
   `TERM_PROGRAM=ClaunesAgents`, `CLAUNES_TERMINAL=1`, `CLAUNES_CONFIG_DIR=<configDir>`, `LANG=en_US.UTF-8` **only when** `LANG` is absent
   from the result, and for zsh `ZDOTDIR=<initDir>/zsh`. Then `assertScrubbed()` again. No other name is added.
2. Before building: `assertNotSourceDir(configDir)` and `assertNotSourceDir(realpathSync(configDir))` (a symlink to `~/.claude` is refused
   too). Message is the manager's: `Claunes does not run sessions on ~/.claude: it is the setup source for your profiles, not an account.`
3. Shell choice, `pickShell(base.SHELL)`: an absolute path whose basename is `zsh` or `bash` and that is executable (`accessSync(X_OK)`) →
   that path; anything else (fish, sh, unset, relative) → `/bin/zsh` (P6).
4. argv, `shellArgs(shellName, initDir)`: zsh `['-l']`; bash `['--rcfile', '<initDir>/bash/bashrc', '-i']`. argv holds no secret and no
   env value; a test asserts `argvExposure`-style that no env value of length ≥ 8 appears in argv (B11 T5).
5. Env values are never logged. `log()` gets only `sessionId`, `generation`, `shellName`, `pid`, exit code.

### B4 Shell init files: the account stays the session's account (24a, `src/main/terminal/shellInit.ts`, P5)

The user's rc files can `export ANTHROPIC_API_KEY=…` or `CLAUDE_CONFIG_DIR=…`, which would make a typed `claude` bill an API key or use
another account (decision 16, decision 95). The shell therefore starts with Claunes' init files, which load the user's own files first and
then re-assert the account.

1. `writeShellInit(initDir)` writes, at every `TerminalService` creation, with dirs 0700 and files 0600 (temp file + rename, overwrite):
   `<CLAUNES_HOME>/terminal/init/zsh/{.zshenv,.zprofile,.zshrc,.zlogin}` and `<CLAUNES_HOME>/terminal/init/bash/bashrc`. They hold no
   secret and no account path (the path comes from `CLAUNES_CONFIG_DIR` at run time). Nothing is ever deleted there.
2. zsh files (each starts with `# Claunes Agents terminal (decision 95). Generated; do not edit.`):
   - `.zshenv`: `typeset -rx CLAUNES_CONFIG_DIR`; `_claunes_init="$ZDOTDIR"; ZDOTDIR="$HOME"`; source `"$ZDOTDIR/.zshenv"` when readable;
     `_claunes_user="$ZDOTDIR"; ZDOTDIR="$_claunes_init"`.
   - `.zprofile`, `.zshrc`, `.zlogin`: `ZDOTDIR="$_claunes_user"`; source the user's file of the same name from there when readable;
     `_claunes_user="$ZDOTDIR"; ZDOTDIR="$_claunes_init"`.
   - `.zshrc` then defines `_claunes_enforce` and `_claunes_prompt`, appends both to `precmd_functions`, and calls `_claunes_enforce`.
   - `.zlogin` then sets `ZDOTDIR="$_claunes_user"` (the user's value for the rest of the session) and calls `_claunes_enforce`.
3. bash `bashrc`: source `/etc/profile` when readable; then the first readable of `~/.bash_profile`, `~/.bash_login`, `~/.profile`; then
   `readonly CLAUNES_CONFIG_DIR`; define `_claunes_enforce` and `_claunes_prompt`; `PROMPT_COMMAND="${PROMPT_COMMAND:+$PROMPT_COMMAND;}_claunes_enforce;_claunes_prompt"`
   (Claunes **last**: a user hook such as direnv's `_direnv_hook`, which the rc files put in `PROMPT_COMMAND`, runs first, so its exports
   are undone before the prompt, and the marker is the last thing before the prompt); call `_claunes_enforce`.
   zsh gets the same guarantee because `.zshrc` appends to `precmd_functions` after the user's `.zshrc` has added its hooks; `.zlogin`
   moves `_claunes_enforce` and `_claunes_prompt` to the end of `precmd_functions` again (remove, then append) in case `.zlogin` added a hook.
4. `_claunes_enforce` (both shells): `export CLAUDE_CONFIG_DIR="$CLAUNES_CONFIG_DIR"`; `unset` every name of `SCRUBBED_ENV_NAMES`; unset
   every variable whose name starts with a `SCRUBBED_ENV_PREFIXES` entry other than `CLAUDE_CONFIG_DIR` (zsh:
   `${(k)parameters[(I)CLAUDE_CODE_*]}` and `${(k)parameters[(I)CLAUDECODE*]}`; bash: `compgen -v CLAUDE_CODE_` and `compgen -v CLAUDECODE`).
   The names are generated from the constants in `env.ts`. It runs after the rc files and **before every prompt** (P5), so a direnv hook
   or a manual `export` is undone at the next prompt; an inline `ANTHROPIC_API_KEY=x claude` still passes (the user's explicit act).
5. `_claunes_prompt` prints the prompt marker `ESC ] 6973 ; claunes-prompt BEL` (`\033]6973;claunes-prompt\007`). xterm ignores unknown OSC.

### B5 Output, readiness and busy (24a, `src/main/terminal/output.ts`, pure)

`class OutputTracker` is fed every pty chunk (`push(chunk): void`) and knows:

1. **Buffer**: the newest output, at most `TERMINAL_BUFFER_CHARS = 524288` chars. On overflow drop the oldest chars, then cut up to and
   including the first `\n` of what is left (when there is one in the first 4096 chars). `snapshot()` returns `{ buffer, seq }`; `seq`
   counts pushed chunks (first chunk = 1).
2. **Prompt marker**: `promptSeen` turns true when `\x1b]6973;claunes-prompt\x07` appears, also split across two chunks (keep a 32-char
   tail). `waitForPrompt(timeoutMs)` resolves `true` on the first marker after the call or already seen since start, `false` after the
   timeout.
3. **Bracketed paste mode**: the last of `\x1b[?2004h` (on) and `\x1b[?2004l` (off) seen, also split across chunks; initially off.
4. **Busy** is not decided here: `service.isBusy(entry)` = `basename(entry.pty.process).replace(/^-/, '') !== entry.shellName`
   (node-pty's foreground process name; PT-3 verifies the values). Exited → not busy.
5. **Emission**: chunks are coalesced per shell for 8 ms, then one `terminal:data { sessionId, generation, seq, data }` (seq of the last
   coalesced chunk). Exit → `terminal:exit { sessionId, generation, exitCode, signal }` after flushing pending data.
6. Terminal output is never written to the event log, the database, the archive or the log file (decision 96 / P9).

### B6 Lifecycle (24a)

1. **Exit**: the shell exits on its own (`exit`, Ctrl+D) → `state: 'exited'`, buffer kept; nothing restarts it. `attach` returns it as
   exited. A `run` on an exited shell starts a new generation (fresh buffer) and runs there.
2. **Done** (`onSessionSummary`, `status === 'done'`): idle shell → `pty.kill('SIGHUP')` now. Busy shell → `endWhenIdle = true`; a 1 s
   interval kills it with SIGHUP once `isBusy` is false (P7). The entry is removed after exit. A later `attach`/`run` for that id fails
   by B2.2.
3. **Quit**: on `will-quit` the quit sequence (slice 106) ends every shell and waits for it (2 s, SIGKILL, 2 s) before other quit steps; on
   `process` `exit` (`endShellsOnQuit(proc, service)`, `src/main/terminal/quit.ts`) SIGHUP, no wait, idempotent. The quit guard is unchanged (P11).
4. **App start**: no pid files, no kill of earlier pids. A crash or SIGKILL closes the pty masters, and the kernel sends SIGHUP to each
   shell's session (PT-4 verifies; P8). A process started with `nohup`/`disown` survives by design, as in any terminal.
5. **Restart** (`terminal.restart`): SIGHUP the current shell (if running), wait for its exit up to 2000 ms (then SIGKILL), start
   generation + 1. The renderer asks before restarting a busy shell (B9.6).

### B7 IPC (24a, `src/main/ipc/terminal.ts`; every argument validated, unknown session per B2)

| Method | Validation | Effect |
|---|---|---|
| `attach(sessionId)` | `parseId` | Starts the shell if none (B1.2). Returns `TerminalSnapshot` |
| `run(sessionId, text)` | `parseId`; `text` string, after `\r\n`→`\n` and trimming trailing whitespace 1..100,000 chars; refused with `This block contains control or invisible characters. Copy it by hand if you trust it.` when it holds any of U+0000-U+0008, U+000B-U+001F, U+007F-U+009F, U+200B-U+200F, U+202A-U+202E, U+2066-U+2069, U+FEFF | B9.2 |
| `input(sessionId, data)` | `parseId`; `data` string 1..65,536 chars (keystrokes and pastes from xterm; control chars allowed) | `pty.write(data)` when running; ignored when exited |
| `resize(sessionId, cols, rows)` | integers, cols 2..1000, rows 1..500 | `pty.resize` when running; remembered for the next start |
| `restart(sessionId)` | `parseId` | B6.5; returns the new `TerminalSnapshot` |

`run` (B9.2 in main, `service.run`):

1. Shell absent or exited → start it. While it waits for its first prompt (`waitForPrompt(10000)`; on timeout log `warn` and go on) a
   second `run` returns `{ ok: false, reason: 'starting' }`.
2. Busy (B5.4) → `{ ok: false, reason: 'busy', process: <name> }`; nothing is written (P4).
3. Else write, in one `pty.write`: bracketed mode on → `\x1b[200~` + text with `\n`→`\r` + `\x1b[201~` + `\r`; off → text with `\n`→`\r`
   + `\r` (P10). Return `{ ok: true }`. The function that builds the bytes is pure: `runBytes(text, bracketed)` in `src/main/terminal/input.ts`.

### B8 Run button on code blocks (24b)

1. `src/shared/runnable.ts` (pure): `RUNNABLE_LANGS = ['bash','sh','zsh','shell','console']`;
   `isRunnableLang(lang: string | null): boolean` (null = unlabelled → true; compared lowercase);
   `commandText(lang: string | null, raw: string): string`: strips one trailing `\n`; for `console` only, when at least one line starts with
   `$ ` or `% `, returns those lines without the prefix joined by `\n` (output lines dropped); otherwise the text unchanged (P10);
   `hasBlockedChars(text): boolean` with the B7 character set (the renderer hides nothing, it only greys the button; main decides).
2. `src/renderer/src/chat/runScript.tsx`: `RunScriptContext = createContext<((text: string) => Promise<TerminalRunResult>) | null>(null)`,
   `StreamingContext = createContext<boolean>(false)`, and `codeBlockOf(node): { lang: string | null; text: string } | null` (reads the
   `code` child's `className` entry `language-*`, lowercased, and the concatenated text of all descendants).
3. `Markdown.tsx` gets a `pre` component: when `RunScriptContext` is set, `codeBlockOf` succeeds, `isRunnableLang(lang)` and
   `commandText(...)` is non-empty → `<div className="md-code"><pre>…</pre><button className="md-run">Run</button></div>`; otherwise the
   plain `<pre>`. The button: `title="Run in this session's terminal"`; disabled while `StreamingContext` is true (title
   `Wait until the message is complete`), while its own call is in flight, and when `hasBlockedChars` (title
   `Contains control or invisible characters`). A click calls the context with `commandText(lang, text)`; never on render.
4. `AssistantMessage.tsx` wraps its blocks in `<StreamingContext.Provider value={item.streaming}>`.
5. `ChatPane` gets optional prop `onRunScript?: (text: string) => Promise<TerminalRunResult>` and provides `RunScriptContext`. Only
   `SessionView` passes it.

### B9 Panel and Terminal tab (24b, `src/renderer/src/panel/**`, `src/renderer/src/terminal/**`)

1. **Frame** (`panel/RightPanel.tsx`, `panel/panelState.ts`, P1, P2): header button `Panel` (right of Done; `title="Show or hide the panel (⌘\)"`)
   and Cmd+\ toggle it. State in `localStorage` key `claunes.panel` as `{ open: boolean; width: number; tab: 'terminal' }`;
   `parsePanelState(raw)`: default `{ open: false, width: 340, tab: 'terminal' }`, unknown `tab` → `'terminal'`, bad JSON → default;
   `clampPanelWidth(n)`: 260..640, rounded. Left-edge resizer copied from `shell/Layout.tsx`. Narrow rule `panelVisible(open, width, W)` =
   `open && W >= 420 + width + 6`, `W` from a `ResizeObserver` on `.session-view`. One tab button row with the single tab `Terminal`.
   The panel exists only in `SessionView` (live sessions); `SessionView` puts `.sv-chat` and the panel in a new row `.sv-body`.
   Cmd+\ is matched by `matchPanelShortcut(e)` (`metaKey && key === '\\'`, no ctrl/alt/shift) in a `keydown` listener of `RightPanelHost`
   in `SessionView`; `shortcuts.ts` is not edited.
2. **Run click** (`SessionView` `onRunScript`): set `open: true, tab: 'terminal'` (persisted), then `api.terminal.run(id, text)`. Result
   not ok → the terminal tab's notice line: busy → `Not run: the terminal is busy (<process>). Wait for it to finish or press Ctrl+C in the terminal.`;
   starting → `Not run: the terminal is still starting. Try again in a moment.`; a thrown error → its message. When the panel is not
   visible by the narrow rule, the `.sv-error` line says `Sent to the terminal. Widen the window to see the panel.` (ok) or the notice
   text (not ok).
3. **View** (`terminal/TerminalView.tsx`): on mount, subscribe to `terminal:data` and `terminal:exit` first, then `api.terminal.attach(id)`;
   `term.write(snapshot.buffer)`; drop data events with `generation === snapshot.generation && seq <= snapshot.seq`; an event with a newer
   generation → `term.reset()` and attach again. Keystrokes `term.onData(d => api.terminal.input(id, d))`. `FitAddon.fit()` on mount and on
   `ResizeObserver` (debounced 100 ms), then `api.terminal.resize(id, cols, rows)`. Unmount: dispose the xterm and the listeners; the shell
   keeps running in main.
4. **xterm options**: `scrollback: 5000`, `fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'`, `fontSize: 12`,
   `cursorBlink: true`, `macOptionIsMeta: false`, theme colors from CSS vars read once at mount. `term.attachCustomKeyEventHandler(e => !e.metaKey)`,
   so every Cmd-combination bubbles to the app (decision 26 shortcuts, Cmd+\, Edit-menu copy/paste). Import `@xterm/xterm/css/xterm.css`
   in `TerminalView.tsx`.
5. **Toolbar** above the terminal: the shell name and the session folder basename (full path as `title`), the notice line (B9.2, cleared
   by the next Run or by its ×), and a `Restart` button.
6. **Restart**: busy → inline text `A command is running (<process>). Restarting ends it.` with `Restart anyway` and `Cancel`; not busy →
   restart at once. Busy comes from `TerminalSnapshot.busyProcess` refreshed by `attach` (no extra API).
7. **Exited**: an overlay bar `Shell exited (code <n>).` (or `Shell ended by signal <n>.`) and a `Restart shell` button.

### B10 Dependencies and packaging (24a)

1. `npm install --save-exact node-pty@1.1.0 @xterm/xterm@6.0.0 @xterm/addon-fit@0.11.0` (all in `dependencies`). `postinstall` rebuilds
   node-pty for Electron; no new script. If PT-1 shows `spawn-helper` without its execute bit after install, add to `package.json`
   `scripts.postinstall` the step `&& chmod +x node_modules/node-pty/prebuilds/darwin-*/spawn-helper node_modules/node-pty/build/Release/spawn-helper 2>/dev/null || true`
   only for the paths that exist (the probe records which) and record it in `SDK-FACTS.md`.
2. `electron-builder.yml` `asarUnpack` gains `- node_modules/node-pty/**`.
3. Nothing else changes in `build-app-copy.sh`, `release.sh` or the entitlements unless PT-5 fails; then stop and report (do not add
   entitlements on your own).

## Interfaces

`src/shared/contracts.ts` (add only):

```ts
export interface TerminalSnapshot {
  sessionId: SessionId
  /** 1 for the first shell of the session in this app run, +1 per restart. */
  generation: number
  state: 'running' | 'exited'
  /** Seq of the last chunk included in `buffer` (0: none yet). */
  seq: number
  /** The newest output, at most 524,288 chars. */
  buffer: string
  /** Basename of the shell: 'zsh' or 'bash'. */
  shell: 'zsh' | 'bash'
  exitCode: number | null
  /** The foreground process name while a command runs; null when the shell is idle or exited. */
  busyProcess: string | null
}
export type TerminalRunResult = { ok: true } | { ok: false; reason: 'busy'; process: string } | { ok: false; reason: 'starting' }

// ClaunesApi, add:
  /** Decisions 93-96: one interactive shell per live Claunes session, in its folder, on its account. */
  terminal: {
    attach(sessionId: SessionId): Promise<TerminalSnapshot>
    run(sessionId: SessionId, text: string): Promise<TerminalRunResult>
    input(sessionId: SessionId, data: string): Promise<void>
    resize(sessionId: SessionId, cols: number, rows: number): Promise<void>
    restart(sessionId: SessionId): Promise<TerminalSnapshot>
  }

// ClaunesEvents, add:
  'terminal:data': { sessionId: SessionId; generation: number; seq: number; data: string }
  'terminal:exit': { sessionId: SessionId; generation: number; exitCode: number | null; signal: number | null }
```

`src/shared/ipc.ts`: `API_GROUPS = ['diagnostics', 'accounts', 'profiles', 'sessions', 'archive', 'terminal']`.

Main (24a):

```ts
// src/main/terminal/ptyHost.ts — the seam; tests inject a fake
export interface PtyLike {
  readonly pid: number
  readonly process: string
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(signal?: string): void
  onData(cb: (data: string) => void): { dispose(): void }
  onExit(cb: (e: { exitCode: number; signal?: number }) => void): { dispose(): void }
}
export type SpawnPty = (file: string, args: string[], opts: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string> }) => PtyLike
export const realSpawnPty: SpawnPty // wraps require('node-pty').spawn; the only import of node-pty in the app

// src/main/terminal/service.ts
export interface TerminalServiceDeps {
  spawnPty: SpawnPty
  sessions: () => SessionSummary[]
  profileAccountId: (profileId: ProfileId) => AccountId | undefined
  getAccount: (id: AccountId) => Account | undefined
  loginShellPath: () => Promise<string | undefined>
  base: NodeJS.ProcessEnv
  initDir: string                       // <CLAUNES_HOME>/terminal/init
  emit: <E extends 'terminal:data' | 'terminal:exit'>(event: E, payload: ClaunesEvents[E]) => void
  now?: () => number
  setTimer?: typeof setTimeout; clearTimer?: typeof clearTimeout; setInterval?: typeof setInterval; clearInterval?: typeof clearInterval
}
export function createTerminalService(deps: TerminalServiceDeps): TerminalService
export interface TerminalService {
  attach(id: SessionId): Promise<TerminalSnapshot>
  run(id: SessionId, text: string): Promise<TerminalRunResult>
  input(id: SessionId, data: string): void
  resize(id: SessionId, cols: number, rows: number): void
  restart(id: SessionId): Promise<TerminalSnapshot>
  onSummary(summary: SessionSummary): void   // B6.2
  endAll(): void                             // B6.3
}

// src/main/terminal/shellEnv.ts
export function pickShell(shell: string | undefined, isExecutable?: (p: string) => boolean): { path: string; name: 'zsh' | 'bash' }
export function shellArgs(name: 'zsh' | 'bash', initDir: string): string[]
export function buildShellEnv(input: { base: NodeJS.ProcessEnv; configDir: string; loginShellPath?: string; initDir: string; shellName: 'zsh' | 'bash' }): Record<string, string>
// src/main/terminal/shellInit.ts
export function shellInitFiles(): Record<string, string>   // relative path -> content
export function writeShellInit(initDir: string): void
// src/main/terminal/output.ts
export const TERMINAL_BUFFER_CHARS = 524288
export const PROMPT_MARKER = '\x1b]6973;claunes-prompt\x07'
export class OutputTracker { push(chunk: string): void; snapshot(): { buffer: string; seq: number }; get bracketedPaste(): boolean; get promptSeen(): boolean; waitForPrompt(timeoutMs: number): Promise<boolean> }
// src/main/terminal/input.ts
export function validateRunText(text: unknown): string   // B7 row `run`; throws the exact messages
export function runBytes(text: string, bracketed: boolean): string
// src/main/terminal/quit.ts
export function endShellsOnQuit(app: Pick<NodeJS.EventEmitter, 'on'>, proc: Pick<NodeJS.EventEmitter, 'on'>, service: () => Pick<TerminalService, 'endAll'> | null): void
```

Renderer (24b): `src/shared/runnable.ts` (B8.1), `src/renderer/src/chat/runScript.tsx` (B8.2), `src/renderer/src/panel/panelState.ts`
(`parsePanelState`, `clampPanelWidth`, `panelVisible`, `matchPanelShortcut`, `PANEL_STORAGE_KEY = 'claunes.panel'`),
`panel/RightPanel.tsx`, `panel/panel.css`, `terminal/TerminalView.tsx`, `terminal/terminal.css`, `terminal/notice.ts`
(`noticeText(result: TerminalRunResult | Error): string | null`, the B9.2 strings).

## Decisions

Numbered by waldo for this slice (`DECISIONS.md`, 2026-11-05): **93** surface (Terminal tab in the right panel, node-pty + xterm.js, user can
type), **94** one shell per chat session, lazy, reused, ends at quit, fresh after restart, **95** env via `buildSessionEnv()` of the
session's account, never `~/.claude`, **96** Run immediately, panel switches to Terminal, Run only on shell-language and unlabelled blocks.

Also followed: 5, 16, 26, 62, 65, 78, 80, 84, 86.

Choices this spec makes (proposed by Claude; released by waldo as decision 100, all as recommended):

| Id | Choice (recommended first) | Why |
|---|---|---|
| P1 | **(a, recommended)** 24b builds the panel frame with 17b's own frame rules (button "Panel", Cmd+\, `claunes.panel`, 340/260/640, narrow rule) and only the Terminal tab; at 17's release its spec drops the frame and adds Overview/Files tabs to `panel/RightPanel.tsx` and `tab`. (b) Wait for 17b to land first, then add the tab. (c) A separate terminal drawer under the chat. | (a) delivers waldo's request now without inventing a second panel design; (b) blocks on an unapproved spec with three slices; (c) contradicts decision 93. |
| P2 | Cmd+\ toggles the panel (17's P6), handled inside the panel host, not in `shortcuts.ts`. | Verified free; keeps `shortcuts.ts`/`OverviewProvider.tsx` untouched while 21b is queued. |
| P3 | node-pty in the main process (not a utility process). | Decision 5 style, least code; a native crash in node-pty would take the app down; revisit if it ever happens. |
| P4 | Busy shell: Run is refused with the busy notice; no "Run anyway", no queue. | Writing into a running program sends the script to its stdin (a password prompt, `git` asking). Refusing is safe and reversible. |
| P5 | The shell starts with Claunes init files (zsh `ZDOTDIR`, bash `--rcfile`) that load the user's own rc files and then re-assert `CLAUDE_CONFIG_DIR` and unset the scrubbed credentials, after rc and before every prompt. | Otherwise a `export ANTHROPIC_API_KEY` in `~/.zshrc` (or direnv) makes a typed `claude` bill an API key or a `CLAUDE_CONFIG_DIR` export points at `~/.claude`: decisions 16, 65, 95. Cost: a manual `export` is undone at the next prompt. |
| P6 | Shells: the user's `SHELL` when it is zsh or bash, else `/bin/zsh`. | P5 needs a known rc mechanism; fish and others would bypass it. |
| P7 | Done ends an idle shell at once and a busy shell when its command finishes. | Done must not kill a running `git push`; a Done session has no panel, so the shell must not live on idle. |
| P8 | No pid files and no kill at app start; the kernel's hangup on a closed pty master ends shells after a crash (PT-4 verifies). | Killing remembered pids after a restart can hit a reused pid. |
| P9 | Terminal output is never persisted (not in the event log, archive, database or log); scrollback is 5,000 lines in the view and 512 KB per shell in main for re-attach. | waldo's default; output can hold secrets. |
| P10 | Multi-line: bracketed paste when the shell has enabled it (zsh), so the whole block is one edit and no line is eaten as stdin of an earlier one; else lines sent as typed. `console` blocks with `$ `/`% ` prompts run only the prompt lines, prefix stripped; other languages are sent as written. | Matches how terminals paste; `console` is by convention a transcript. |
| P11 | The quit guard does not list busy shells in this slice. | Keeps `overview/quitGuard.ts` untouched; follow-up if waldo wants it. |
| P12 | A `claude` typed in the shell is whatever `claude` the login-shell PATH finds, on the session's account dir, without the profile's injected setup (plugins, shared items, MCP servers, settings). | The setup is per SDK query (decision 63); injecting it into a CLI would need argv or files per shell. Documented in README only. |
| P13 | Blocks with control or invisible characters (B7) are refused, not cleaned. | Cleaning would run something other than what was shown; the block is model output. |
| P14 | Run is disabled while the message streams. | A half-streamed block is not the command the model meant. |

## Tests (Red first)

24a (`tests/terminal*.test.ts`; temp `CLAUNES_HOME`; fake `SpawnPty` unless the line says real):

- T1 `terminalShellEnv.test.ts`: `buildShellEnv` with `base` holding `ANTHROPIC_API_KEY`, `CLAUDE_CODE_X`, `CLAUDE_CONFIG_DIR=/x` → result has none of them, `CLAUDE_CONFIG_DIR` = the given dir, `CLAUNES_CONFIG_DIR` same, `TERM=xterm-256color`, `CLAUNES_AGENTS_SESSION=1`, `ZDOTDIR=<init>/zsh` for zsh and absent for bash.
- T2 same file: `buildShellEnv` with `configDir` = `paths.defaultClaudeDir()`, a subfolder of it, and a temp symlink pointing at a temp dir passed as `sourceDir`-equivalent → throws the `~/.claude` message. The test sets `process.env.HOME` to a temp dir for its duration (`os.homedir()` reads `HOME` on macOS, so `paths.defaultClaudeDir()` is `<temp>/.claude`); the real folder is never named or touched.
- T3 same file: `pickShell('/bin/zsh')` → zsh; `'/bin/bash'` → bash; `'/opt/homebrew/bin/fish'`, `undefined`, `'zsh'` → `/bin/zsh`; a non-executable path → `/bin/zsh`.
- T4 same file: `shellArgs('zsh', d)` = `['-l']`; `shellArgs('bash', d)` = `['--rcfile', d + '/bash/bashrc', '-i']`.
- T5 `terminalService.test.ts`: `attach` with an env holding a 40-char fake secret in `base.SSH_AUTH_SOCK`-like kept var → the fake spawn's `args` contain no env value of length ≥ 8.
- T6 `terminalShellInit.test.ts`: `shellInitFiles()` `.zshrc` contains `unset` of every `SCRUBBED_ENV_NAMES` entry, `precmd_functions+=`, the marker printf; `bashrc` contains `PROMPT_COMMAND=` and every name; `writeShellInit(tmp)` makes dirs 0700 and files 0600 and overwrites on a second call.
- T7 `terminalShellInit.real.test.ts` (**real**, `/bin/zsh`, node-pty): temp HOME with `.zshrc` exporting `ANTHROPIC_API_KEY=leak-1234` and `CLAUDE_CONFIG_DIR=/tmp/other`; start through the service, wait for the prompt marker, `run` `printenv ANTHROPIC_API_KEY; echo "cfg=$CLAUDE_CONFIG_DIR"` → output lacks `leak-1234` and contains `cfg=<account dir>`; `export ANTHROPIC_API_KEY=x2` then one more prompt → `printenv` prints nothing. Timeout 15 s.
- T8 same file (**real**, `/bin/bash`): same with `.bash_profile`; `cfg=<account dir>`. The `.bash_profile` also sets
  `PROMPT_COMMAND='export ANTHROPIC_API_KEY=hook-5678'` (a direnv-style hook): after one more prompt, `printenv ANTHROPIC_API_KEY` prints nothing.
- T9 `terminalOutput.test.ts`: buffer cap: push 600,000 chars in lines → `buffer.length <= 524288`, starts after a `\n`; `seq` counts chunks.
- T10 same file: marker split `'\x1b]6973;claunes-'` + `'prompt\x07'` → `promptSeen`; `waitForPrompt(50)` with no marker → `false` (fake timers).
- T11 same file: `\x1b[?2004h` then `\x1b[?20` + `04l` → bracketed off; on again after `\x1b[?2004h`.
- T12 `terminalInput.test.ts`: `runBytes('a\nb', true)` = `'\x1b[200~a\rb\x1b[201~\r'`; `runBytes('a\nb', false)` = `'a\rb\r'`.
- T13 same file: `validateRunText` trims trailing whitespace, maps `\r\n`; throws the B7 message for `\x1b[201~`, `‮`, `​`, `\x07`; throws `Invalid text` for empty, non-string and 100,001 chars; accepts `\t`.
- T14 `terminalService.test.ts`: `run` on a new session → spawn once with `cwd` = projectPath; before the fake emits the marker a second `run` → `{ ok:false, reason:'starting' }`; after the marker the first resolves `{ ok: true }` and the fake got one write.
- T15 same: `run` while `fake.process = 'git'` → `{ ok:false, reason:'busy', process:'git' }`, no write; `process = '-zsh'` → not busy.
- T16 same: two `attach` calls → one spawn; `attach` after the fake exits → `state: 'exited'`, no spawn; `run` then → spawn with `generation: 2`.
- T17 same: unknown id → `Unknown session`; a `done` summary and an `origin: 'import'` summary → the B2.2 message; missing project folder → B2.4 message; profile without account → B2.3 message. No spawn in any case.
- T18 same: `onSummary({ status: 'done' })` idle → `kill('SIGHUP')`; busy → no kill, then `process` becomes `zsh` and one 1 s tick → kill (fake timers).
- T19 same: data chunks within 8 ms → one `terminal:data` with the concatenation and the last seq; exit → pending data emitted before `terminal:exit`.
- T20 same: `restart` while running → `SIGHUP`, then after the fake exit a new spawn, snapshot `generation` + 1 and empty buffer; no exit within 2000 ms → `SIGKILL`.
- T21 `terminalIpc.test.ts`: `resize` with `0`, `1001`, `2.5`, `'80'` throws `Invalid size`; `input` with 65,537 chars throws `Invalid input`; `API_GROUPS` contains `'terminal'`.
- T22 `terminalQuit.test.ts`: `endShellsOnQuit` calls `endAll` once for `will-quit` + `exit`; `endAll` sends SIGHUP to each running fake.
- T23 `terminalPtyReal.test.ts` (**real**, node-pty, `/bin/sh` via `realSpawnPty` directly, temp cwd): write `echo pty-ok\r` → data contains `pty-ok`; `resize(100, 30)` does not throw; `kill()` → `onExit` within 2 s.

24b (`tests/terminalRenderer*.test.ts`, `tests/chatRunButton.test.ts`, node env, `renderToStaticMarkup`):

- T24 `runnable` tests: `isRunnableLang` true for `bash`, `Bash`, `sh`, `zsh`, `shell`, `console`, `null`; false for `ts`, `python`, `powershell`, `text`.
- T25 `commandText('console', '$ ls\nfoo\n$ pwd\n')` = `'ls\npwd'`; `('console', 'ls\n')` = `'ls'`; `('bash', '$ ls\n')` = `'$ ls'`.
- T26 `chatRunButton.test.ts`: `Markdown` inside a `RunScriptContext.Provider` with a function: ` ```bash ` block → markup contains `class="md-run"` once; ` ```ts ` → none; unlabelled → one; inline code → none; without a provider → none.
- T27 same: inside `StreamingContext.Provider value={true}` → the button has `disabled`.
- T28 same: a block containing `‮` → button `disabled` with the blocked-chars title.
- T29 `panelState` tests: `parsePanelState(null)` = default; `'{"open":true,"width":9999,"tab":"files"}'` → width 640, tab `terminal`; bad JSON → default; `panelVisible(true, 340, 765)` false, `766` true; `matchPanelShortcut` Cmd+\ → true, Cmd+Shift+\ → false, Ctrl+\ → false.
- T30 `notice` tests: each `TerminalRunResult` and an `Error` map to the exact B9.2 strings; `{ ok: true }` → null.

**Mutations** (one per slice, named in the commit body):

- 24a: in `shellInit.ts` drop `ANTHROPIC_API_KEY` from the generated `unset` (generate from `SCRUBBED_ENV_NAMES.slice(1)`) → **T7** and **T6** fail.
- 24b: in `runnable.ts` `isRunnableLang` return `true` for any lang → **T24** and **T26** (`ts` block) fail.

## Probes (24a step 1, before any code; results appended to `docs/SDK-FACTS.md` under "Terminal (slice 24a)")

Script `scripts/probe-terminal.mjs`, run with `ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/probe-terminal.mjs`, in temp dirs
(temp HOME with fixture rc files, temp cwd). It never reads `~/.claude`. Stop and report to the session when a probe contradicts this spec.

| Id | Question | Consequence |
|---|---|---|
| PT-1 | After `npm install --save-exact` (B10.1) and the postinstall, does `require('node-pty')` load under `ELECTRON_RUN_AS_NODE=1 electron` and in `npm run dev` main? Prebuilt or compiled? Does `spawn-helper` have its execute bit (`ls -l`)? | Load fails → stop. No exec bit → B10.1 chmod step. |
| PT-2 | Which env does node-pty pass: exactly `opts.env`, or does it add/override `TERM` from `name`? | Additions other than `TERM` → report (B3.1 says "no other name"). |
| PT-3 | `pty.process` on macOS: value for an idle `zsh -l` (`zsh` or `-zsh`), idle `bash`, and during `sleep 2` (`sleep`)? | Other values → adjust B5.4 and T15. |
| PT-4 | Spawn a probe child process that opens a pty with `zsh -l` running `sleep 100` in the foreground, `SIGKILL` the child: are the shell and `sleep` gone within 2 s? | Not gone → report; P8 needs a pid file and a start-time sweep instead. |
| PT-5 | Packaged: `scripts/build-app-copy.sh --adhoc`, then `codesign -dv` on `.../app.asar.unpacked/node_modules/node-pty/**/spawn-helper` and the `.node`; the smoke (below) opens a shell. | Failure → stop and report; no entitlement change without waldo. |
| PT-6 | xterm 6.0.0 with `@xterm/addon-fit` 0.11.0: no peer warning in `npm ls`; in the test copy the terminal renders (`node scripts/eval-window.mjs 9341 "document.querySelectorAll('.xterm-rows').length"` = 1) and `npm run dev`'s DevTools console shows no `Content Security Policy` error while it renders. | CSP violation → stop and report (a CSP change is waldo's). |
| PT-7 | zsh 5.9 (`/bin/zsh`): `\x1b[?2004h` appears before each prompt; a bracketed multi-line paste where line 1 is `read x` does not feed line 2 to `read`. `/bin/bash` 3.2: no `?2004h`, `PROMPT_COMMAND` marker appears. | Different → adjust P10 and T7/T8. |

## Smoke

24a: no UI; `npm test` (T7, T8, T23 are the real-pty checks), `npm run typecheck`, `npm run build`, PT-5's `codesign` lines.

24b, on a test copy only (decision 67; never the running app, never `dist-next/`):

```sh
export CLAUNES_HOME=$(mktemp -d)
scripts/build-app-copy.sh --adhoc                      # prints the bundle path
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<printed .app path>" scripts/smoke.sh 9341
```

Then through `node scripts/eval-window.mjs 9341 '<js>'` (or by hand in the hidden test copy): create account `Test-Term` (no login needed:
the fake SDK never runs `claude`) and profile `Test-Term`, start a session in a scratch folder `$CLAUNES_HOME/proj`, send `script`.
The dev fake (24b adds the `script` keyword) answers with a `bash` block `echo claunes-run-ok "$CLAUNES_AGENTS_SESSION" && pwd && echo "cfg=$CLAUDE_CONFIG_DIR"`,
a `console` block `$ echo console-ok\nconsole-ok`, a `bash` block `sleep 5`, and a `ts` block. Check:

1. Run buttons on the two `bash` blocks and the `console` block, none on `ts`; the yellow TEST COPY banner is visible.
2. Run the first block → panel opens on Terminal; `.xterm-rows` text contains `claunes-run-ok 1`, the scratch project path, and
   `cfg=$CLAUNES_HOME/accounts/<id>/claude` (never `~/.claude`).
3. Run `console` → `console-ok` appears once as a command and once as output.
4. Run `sleep 5`, then at once the first block → notice `Not run: the terminal is busy (sleep). …`; after 5 s Run works.
5. Type `cd /tmp` + Enter in the terminal, Run the first block → `pwd` prints `/private/tmp` or `/tmp` (the shell was reused).
6. Close the panel (Cmd+\), reopen → the earlier output is back (re-attach).
7. Cmd+K with focus in the terminal opens the switcher (Cmd bubbles).
8. Restart → a fresh prompt; Mark Done → `ps -o pid= -p <shell pid from the log line>` shows nothing within 2 s.
9. Kill the test copy by its own pid (smoke does it); `ps -o pid= -p <shell pid>` is empty.

Rc files: the shell sources waldo's own `~/.zshrc` in this smoke (HOME is not changed); the commands above only echo. A test copy writes no shell history (the generated rc files set `HISTFILE=/dev/null` and `SAVEHIST=0` after the user's files when `isTestCopy`: `CLAUNES_TEST_COPY=1` or the fake SDK), so the smoke leaves `~/.zsh_history` untouched. Nothing touches
`~/.claude`, `~/.clauth`, a real account or `/Applications`.

**Manual steps for waldo:** (M1) in his real app after release, Run a block in a session on a logged-in account and type `claude auth status`
in the terminal: it must show that session's account, not `~/.claude`'s; (M2) a Developer ID build (`scripts/build-app-copy.sh` without
`--adhoc`) opens a terminal (hardened runtime with `spawn-helper`); (M3) tell whether his `~/.zshrc` prompt, aliases and direnv still work
inside the Terminal tab.

## Files

**24a owns:** `src/main/terminal/**` (`ptyHost.ts`, `service.ts`, `instance.ts`, `shellEnv.ts`, `shellInit.ts`, `output.ts`, `input.ts`,
`quit.ts`), `src/main/ipc/terminal.ts`, `scripts/probe-terminal.mjs`, `tests/terminal{ShellEnv,ShellInit,ShellInit.real,Output,Input,Service,Ipc,Quit,PtyReal}.test.ts`,
`tests/fakes/fakePty.ts`.

**24b owns:** `src/shared/runnable.ts`, `src/renderer/src/chat/runScript.tsx`, `src/renderer/src/panel/{panelState.ts,RightPanel.tsx,panel.css}`,
`src/renderer/src/terminal/**`, `tests/terminalRenderer*.test.ts`, `tests/chatRunButton.test.ts`, `tests/panelState.test.ts`.

**Allowed edits elsewhere (one concern each):**

- 24a: `src/shared/contracts.ts` (add the B-Interfaces types, group and events); `src/shared/ipc.ts` (`'terminal'` in `API_GROUPS`);
  `src/main/ipc/index.ts` (one import, one `registerTerminal()` call after `registerArchive()`); `src/main/sessions/manager.ts` (`export`
  on `assertNotSourceDir`, nothing else); `src/main/index.ts` (create the service after `startOverview`, subscribe it with
  `onSessionSummary`, `endShellsOnQuit(app, process, ...)`); `package.json` + `package-lock.json` (the three pinned deps, B10.1);
  `electron-builder.yml` (one `asarUnpack` line); `docs/SDK-FACTS.md` (append PT results); `CLAUDE.md` (one line under "Working on
  Claunes from inside Claunes": "Terminal tab shells (slice 24) are children of the app: quitting it ends them, and they run on the
  session's account dir with credentials scrubbed.").
- 24b: `src/renderer/src/chat/Markdown.tsx` (`pre` component), `AssistantMessage.tsx` (`StreamingContext.Provider`), `ChatPane.tsx`
  (`onRunScript` prop + provider), `chat.css` (`.md-code`, `.md-run`); `src/renderer/src/overview/SessionView.tsx` (`.sv-body` row, panel
  host, `Panel` button, `onRunScript`); `overview.css` (`.sv-body`); `src/main/sessions/devFakeSdk.ts` (the `script` keyword, header comment
  line); `README.md` (Terminal tab, P12 note).
- Both: `docs/slices/STATUS.md` rows 24a/24b only.

## Done when

README rules 1-5 per slice; `STATUS.md` rows 24a and 24b; 24a's report lists PT-1..PT-7 answers and stops for the session if one
contradicts the spec; each slice reviewed by `claunes-reviewer` (LAND) before landing on `main` (decision 86); 24b's report lists M1-M3.

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (PT-1..PT-7).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
