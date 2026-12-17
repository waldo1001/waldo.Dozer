---
slice: 154
title: MCP login commands for servers with headers
parts: 154a, 154b, 154c
depends: 96
owns.154a: src/main/mcp/loginCommands.ts, scripts/probe-mcp-login-headers.ts, tests/mcpLoginCommands.test.ts, tests/panelLoginCommands.test.ts
edits.154a: src/main/sessions/manager.ts, src/main/setups/runFiles.ts, src/main/ipc/panel.ts, src/main/ipc/extensions.ts, src/main/sessions/mcpSignInNote.ts, tests/mcpSignInNote.test.ts, tests/runFiles.test.ts
owns.154b: src/renderer/src/accounts/copyLogin.ts, src/renderer/src/accounts/CopyLoginButton.tsx, tests/connectorsCopyLogin.test.ts
edits.154b: src/renderer/src/accounts/extensions.ts, src/renderer/src/accounts/ExtensionsCard.tsx, src/renderer/src/panel/overview/ConnectorsModel.ts, src/renderer/src/panel/overview/Connectors.tsx, tests/accountExtensionsUi.test.ts, tests/panelInfoHint.test.ts, tests/connectorsSignIn.test.ts, docs/user/connectors.md, CHANGELOG.md
owns.154c: scripts/probe-mcp-login-windows.ts, tests/mcpLoginCommandsWindows.test.ts
edits.154c: src/main/mcp/loginCommands.ts, src/main/sessions/manager.ts, src/main/ipc/extensions.ts, src/renderer/src/accounts/copyLogin.ts, src/renderer/src/panel/overview/ConnectorsModel.ts, src/renderer/src/accounts/ExtensionsCard.tsx, tests/mcpLoginCommands.test.ts, tests/panelLoginCommands.test.ts, tests/connectorsCopyLogin.test.ts, tests/accountExtensionsUi.test.ts, tests/panelInfoHint.test.ts, tests/connectorsSignIn.test.ts, docs/user/connectors.md, CHANGELOG.md
---

# Slice 154: MCP login commands for servers with headers

`queued`, released (decisions 1756-1771); 154c revised 2026-12-17 after the Windows probe W1-W4 (P17-P21 = decisions 2174-2178, P22 = decision 2180, below). Depends on: 96 (MCP sign-in, done), and through it 17c, 19b. Decisions: 80, 113, 155, 196, 1115-1125 (P1-P16 below). Owns:
`src/main/mcp/loginCommands.ts`, `scripts/probe-mcp-login-headers.ts`, `src/renderer/src/accounts/{copyLogin.ts,CopyLoginButton.tsx}` and the
tests named in the frontmatter.

**Who codes 154c (routing).** Gunter claims and codes 154c on his Windows PC: step 1 (probe W5), T-W5 to T-W7 and the smoke need Windows,
so a Mac coder cannot do it. waldo's Mac dev loop does not take it: the part stays `blocked` in `claims.md` on the branch `slice-claims`
until Gunter runs `node scripts/slice-queue.mjs unblock 154c` and then `node scripts/slice-queue.mjs claim 154c` from his Windows PC. Nobody
else runs that unblock or that claim.

## Goal

Signing in to an MCP server that has headers (Business Central: `TenantId`, `EnvironmentName`, `Company`, `ConfigurationName`, plus an `oauth`
block) works from Claunes. A **Copy login commands** button puts a ready block on the clipboard that registers the server on the account
exactly as the session gets it, then runs `claude mcp login`. Today's hint tells the user to register `{"type","url"}` without headers, and that
login never applies to the session (found on 2026-12-07 in claunes://session/51462aa6-38d4-4dcb-883a-b26320f51d37).

Out of scope: a Claunes-run login or Authenticate (decisions 114, 196), running the block in the Terminal tab (P7), project/local rows (Sign in
of slice 96 stays), plugin rows (decision 1124), Codex and Copilot sessions, and, in 154a and 154b, the Windows block (part 154c, B7, adds it).

## Verified against the code (2026-12-07, origin/main 07d946d)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The CLI keys an MCP login on `name|sha256({type,url,headers||{}})[:16]` | Bundled CLI `node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude`, function `Vc(e,n)` at byte offset ~286232099: `let a=_({type:n.type,url:n.url,headers:n.headers||{}}),o=jn("sha256").update(a).digest("hex").substring(0,16);return`${e}|${o}`` | A login on a registration without headers is stored under another key than the session's config with headers. The registration must be the session's exact `type`, `url` and `headers`. |
| The bug happened | `~/Library/Caches/claude-cli-nodejs/-Users-waldo-Temp-iFactoAI/mcp-logs-businesscentralifacto/2026-12-07T12-40-13-999Z.jsonl`: right after the login of 12:39:56, a connect without headers found tokens and connected; every session with the 4 headers afterwards logged `No access token in storage` | Reproduced by probe step H-2. |
| `mcp login` sends the configured headers on discovery | Same CLI, function `ie(e,n,o,i)` near offset 335287292 adds the server's headers to every same-origin request; the login builds its fetch with `ie(e,n,LHr(n))` | A login on a registration with headers discovers the same authorization server as the session. |
| Business Central gives another authorization server with `TenantId` | `curl -s https://mcp.businesscentral.dynamics.com/.well-known/oauth-protected-resource` gives `login.microsoftonline.com/common/v2.0`; with `-H "TenantId: ff45..."` it gives `login.microsoftonline.com/ff451c7f-.../v2.0` | The probe fixture mimics this (H-1). |
| `add-json <name> -` reads the JSON from stdin | `claude mcp add-json --help`: "with a JSON string, or - to read it from stdin"; observed with a heredoc under scratch `HOME`/`CLAUDE_CONFIG_DIR`: `Added http MCP server srv to user config`, `.claude.json` keeps the header order as given | No header value in argv (decision 80), through a quoted heredoc. |
| stdin is refused inside a Claude Code child session | Same scratch run with `CLAUDE_CODE_CHILD_SESSION=1`: `Reading the JSON from stdin is refused inside a Claude Code session, because its permission prompt would not show the server. Run the command outside the session.`; `CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT`, `CLAUDE_CODE_SESSION_ID` alone do not refuse | The Terminal tab scrubs `CLAUDE_CODE_*` (`src/main/profiles/env.ts:24`, `src/main/terminal/shellEnv.ts:111`), so the block works there and in Terminal.app. |
| A second `add-json` of an existing name fails | Scratch run: `MCP server srv already exists in user config`, exit 1 | The block removes first (P5). |
| `mcp remove` of an absent name | Scratch run: `No MCP server named "nope" in user scope`, exit 1 | `2>/dev/null` on the remove line; the heredoc line still runs (lines are separate commands). |
| Today's hint | `src/renderer/src/accounts/extensions.ts:151-163` `needsAuthHint`: `jsonNote` says `(no headers or environment variables, ...)` | Replaced by the button. |
| Who shows it | `src/renderer/src/panel/overview/ConnectorsModel.ts:49-57` `connectorHint` (sources `this account`, `dynamic`); `Connectors.tsx:22-30`; `ExtensionsCard.tsx:107,140-147` | Both places change in 154b. |
| The renderer never gets a server config | `src/main/sessions/panelInfo.ts:4-7`, `src/shared/contracts.ts` `ConnectorView` comment "The server's `config` (env values, headers) is not carried" | Main builds the block and writes the clipboard itself (P1). |
| The session's exact configs are in its run file | `src/main/setups/runFiles.ts:97`: `mcp.json` = `JSON.stringify({ mcpServers })`, 0600, id = session id (`manager.ts:2302-2308`), removed when the process ends (`manager.ts:2361`) | Main reads `mcpServers[name]` from it (new `readMcpServers`). |
| The session's servers are the profile's plus the account's, account wins | `src/main/setups/options.ts:276-284` | The run file already holds the winner. |
| Account servers file | `src/main/mcp/accountServers.ts:190` `readAccountServerConfigs(file)`; path `paths.accountMcpFile(id, env)` (`src/main/platform/paths.ts:37`); `accountOf` in `src/main/ipc/extensions.ts:25-30` | The account card's copy reads it. |
| Secret heuristic | `src/main/mcp/secrets.ts` `serverHasSecrets(config)` | Gives `secrets` in the result (P2, P16). |
| Panel IPC is validated per method | `src/main/ipc/panel.ts:11-18` (`parseId` on every argument), registered one method at a time | New method `copyLoginCommands` added there. |
| Shell quoting in main | `src/main/sessions/mcpSignInNote.ts:6-8` `quoteWord` | Used for the dir and the name. |
| Copy feedback timing | `src/renderer/src/sessionLinks/CopyLinkItem.tsx:5` `COPIED_MS = 800` | The button shows `Copied` / `Could not copy` for `COPIED_MS` (the question said "2 s, as Copy path does"; Copy path uses 800 ms, so 800 ms it is). |
| Windows detection in the renderer | `src/renderer/src/lib/platformKeys.ts:5` `isWindowsRenderer()` | Hides the button on Windows until 154c. |
| Session note | `src/main/sessions/mcpSignInNote.ts:11-13`, literal in `tests/mcpSignInNote.test.ts:7-8` | Changed in 154a (P15). |
| Fake SDK rows | `src/main/sessions/devFakeSdk.ts:123-131`: `fake-profile` (dynamic) needs a login | Smoke uses an account server named `fake-profile`, so the run file has it and the row is `this account`. |
| Windows W1-W4 are probed | `docs/SDK-FACTS.md:1289-1301` (Gunter's Windows 11 x64, bundled `claude.exe` 2.1.327, Windows PowerShell 5.1.26100.9818 and pwsh 7.7.1, console and Terminal tab, 8 runs) | W1 the here-string pipe works; W2 a non-ASCII header is intact in pwsh 7 and stored as `Caf? ?rhus` in 5.1 unless `$OutputEncoding` is UTF-8 without BOM; W3 `try { $env:CLAUDE_CONFIG_DIR = $dir; ... } finally { restore }` works; W4 the login connects the session only when the stored header equals the session's. |
| What the probe did NOT cover | `docs/SDK-FACTS.md:1301` | Pasting the block by hand into an interactive PowerShell, `mcp remove` of an absent name with `2>$null` under 5.1, `CLAUDE_CONFIG_DIR` that was unset before, and the redirect URL pasted by hand (W4 ran `mcp login --no-browser` and hit the callback port from the script). The coder's probe W5 (B7.7) covers them first. |
| How `claude.exe` opens a browser on Windows | Not in `docs/SDK-FACTS.md` (the Mac probe used a stub `open`, `scripts/probe-mcp-login-headers.ts:86`; W4 used `--no-browser`) | The block runs `mcp login` without `--no-browser`, so a real browser may open. Probe W5d records what happens (OBSERVED) and passes on either way of finishing the login; nobody guesses the mechanism. |
| PowerShell 5.1 in a pty has PSReadLine 2.0.0 and no bracketed paste | `docs/SDK-FACTS.md:1115` (slice 116 probe) | A pasted block is typed line by line; PSReadLine keeps a history file (its `HistorySavePath`), which may then hold the block, header values included (P22). W5 observes it. |
| The add-json grep test fails on Windows on main | `tests/connectorsCopyLogin.test.ts:191-202`: `execFileSync('git', ['grep', '-n', 'add-json', '--', 'src/renderer'])`; the `catch` expects `status` 1 (no match), but on Windows the call exits 128, so the test fails without any match (review of PR #119) | 154c edits that test (it is in `edits.154c`) and fixes it (T-W9). |
| The Terminal tab on Windows is PowerShell | `src/main/terminal/shellEnv.ts:25-42`: the first `pwsh.exe` of PATH, else `powershell.exe` 5.1 under SystemRoot | The block must work in both; Command Prompt is not a target. |
| The sessions run the bundled `claude.exe` | `src/main/sessions/singleton.ts:100` `claudePath: bundledClaudePath()`; `src/main/platform/cli.ts:20`; `src/main/sessions/manager.ts:199-200` `deps.claudePath`; `src/main/platform/bundledBinary.ts:15-17` (`claude.exe` on win32, unpacked from the asar) | The Windows block calls that exact file (P17), so registration and login run on the CLI the session runs on. |
| The Windows hide today | `src/renderer/src/panel/overview/ConnectorsModel.ts:61,67` (`windows` gives `NEEDS_AUTH_FALLBACK`), `src/renderer/src/accounts/ExtensionsCard.tsx:14-19`; tests `tests/connectorsCopyLogin.test.ts:42,179`, `tests/accountExtensionsUi.test.ts:137-141` | 154c turns these into the Windows wording (P20). |
| Main refuses win32 today | `src/main/mcp/loginCommands.ts:35`; `tests/mcpLoginCommands.test.ts:67-69`; `tests/panelLoginCommands.test.ts:92-93` (`skipIf win32`) | B7 replaces the refusal; those tests change. |
| PowerShell reads the curly single quotes U+2018, U+2019, U+201A and U+201B as single quotes | PowerShell language rules (`about_Quoting_Rules`); not run in this session | `psQuote` doubles all five characters, not only `'`. Tests T-W2 and T-W7 and probe W5e use a name with U+2019. |
| Probe base | `scripts/probe-account-install.ts` P-3: fixture OAuth `http` server, pty via python3, stub `security` (exit 44) first on PATH | 154a's probe copies that fixture and runner. |

## Behaviour

### B1. The block (154a, `src/main/mcp/loginCommands.ts`, `loginCommandBlock`)

1. Input: the account config dir, the server name, the server's config object as the session gets it, and the platform.
2. On `darwin` and `linux` the block is exactly these five lines, each ending in `\n` (so the last line runs on paste), with `D = quoteWord(configDir)`,
   `N = quoteWord(name)` and `J = JSON.stringify(config)` (one line, key order as stored):

   ```
   CLAUDE_CONFIG_DIR=D claude mcp remove N --scope user 2>/dev/null
   CLAUDE_CONFIG_DIR=D claude mcp add-json N - --scope user <<'CLAUNES_MCP_JSON'
   J
   CLAUNES_MCP_JSON
   CLAUDE_CONFIG_DIR=D claude mcp login N
   ```
3. The config is copied whole (`type`, `url`, `headers`, `oauth` and anything else it has), never rebuilt from parts.
4. `secrets` is `serverHasSecrets(config)`.
5. Refusals (an `Error` whose message is shown to the user, class `LoginCommandsError`):
   - config not an object, or `type` not `http` or `sse`: `Only an http or sse server has a login.`
   - platform `win32` without a usable `claudePath`: B7.2 (154a and 154b refuse every win32 call with `Copy login commands is not available on Windows yet.`; 154c replaces that rule)
6. Nothing in this file logs.

### B2. The session route (154a, `SessionManager.loginCommandBlock(id, name)`, `ipc/panel.ts` `copyLoginCommands`)

1. A Codex or Copilot session: `Copy login commands works for Claude sessions only.`
2. No process (`live.run` unset): `This session has no process, so its servers are not known. Send a message first.`
3. `runFiles.readMcpServers(id)` is `null`, or has no entry `name`: `This server is not in the session's setup.`
4. The account is `this.deps.getAccount(live.summary.accountId)`; none: `This server is not in the session's setup.`
5. Else `loginCommandBlock(account.configDir, name, config, process.platform)`.
6. The handler writes `block.text` to the clipboard through its `write` dependency (default: Electron's `clipboard.writeText`, loaded with
   `await import('electron')` inside the function so tests that import `panel.ts` do not load Electron) and answers `{ ok: true, secrets }`.
   A `LoginCommandsError` or one of the messages above becomes `{ ok: false, error: <message> }`. A failing write:
   `{ ok: false, error: 'Claunes could not write to the clipboard.' }`. Any other error: `{ ok: false, error: 'Claunes could not build the login commands.' }`
   and one `log('warn', 'sessions', 'login commands failed', { sessionId })` without the error text (it could quote a value).
7. Invalid `id` or `name` arguments are refused by `parseId` as today (throws).

### B3. The account route (154a, `ipc/extensions.ts` `copyLoginCommands(accountId, name)`)

1. `accountOf` as the other methods; its `ProfileError` message becomes `{ ok: false, error }`.
2. `readAccountServerConfigs(paths.accountMcpFile(id, env))[name]`; absent: `This server is not on this account.` A corrupt file: the existing
   `AccountServersCorruptError` message.
3. Then as B2.5 and B2.6 with the account's `configDir`; the same `write` dependency (an optional field `writeClipboard` on `ExtensionsApiDeps`).

### B4. `RunFiles.readMcpServers` (154a, `src/main/setups/runFiles.ts`)

`readMcpServers?(id: string): Record<string, unknown> | null` on the interface (optional, so existing fakes compile); the real one returns
`mcpServers` of `<root>/<id>/mcp.json`, `null` for an unsafe id, a missing file, unreadable JSON or no object. Never logs the content.

### B5. The session note (154a, `mcpSignInNote`)

The phrase `terminal commands for a server of the profile or account` becomes `the Copy login commands button for a server of the profile or
account (never write those commands yourself: the login only applies when the registration matches the session's config exactly, headers
included)`. The rest of the note is unchanged.

### B6. The UI (154b)

1. Strings, exported from `src/renderer/src/accounts/copyLogin.ts`:
   - `COPY_LOGIN_BUTTON = 'Copy login commands'`
   - `COPY_LOGIN_PANEL_TEXT = 'This server asks for a login. Click Copy login commands, paste them in a terminal (Terminal app or the Terminal tab), and finish the login in the browser. Then click Reconnect.'` (154c changes this one, B7.10)
   - `COPY_LOGIN_ACCOUNT_TEXT = 'This server asks for a login. Click Copy login commands, paste them in a terminal (Terminal app or the Terminal tab), and finish the login in the browser. New sessions on this account then use it; in a running session click Reconnect under Connectors.'` (154c leaves this one as it is, B7.10)
   - `COPY_LOGIN_SECRETS = "The copied commands contain this server's headers, secrets included. They stay on the clipboard until you copy something else."`
   - `COPY_LOGIN_IPC_FAILED = 'Claunes could not copy the login commands.'`
2. `copyLoginLabel(state)`: `copied` gives `Copied`, `failed` gives `Could not copy`, else `COPY_LOGIN_BUTTON`. Both feedback states return to `idle`
   after `COPIED_MS` (imported from `sessionLinks/CopyLinkItem.tsx`).
3. Controller `createCopyLoginController({ run, onState })`: a click calls `run()`. `{ ok: true, secrets }` gives `copied`, error `null`, and sets
   `secrets` when true (it stays true until the component unmounts). `{ ok: false, error }` gives `failed` and that error. A rejected `run()` gives
   `failed` and `COPY_LOGIN_IPC_FAILED`. The error line stays until the next click. A second click while one runs is ignored.
4. `CopyLoginButton({ run, knownSecrets })`: the button with `copyLoginLabel`, under it the error line (`role="alert"`) when there is one, and
   `COPY_LOGIN_SECRETS` when `knownSecrets` or the controller's `secrets` is true.
5. Connectors (`ConnectorsModel.ts` `connectorHint`, new last parameter `windows = isWindowsRenderer()`): a `needs-auth` row of source
   `this account` or `dynamic` gives `{ kind: 'copy-login', text: COPY_LOGIN_PANEL_TEXT }` on Mac, whatever `configDir` is; on Windows
   `NEEDS_AUTH_FALLBACK`. `Connectors.tsx` shows the text and `CopyLoginButton` with `run = () => api.panel.copyLoginCommands(sessionId, row.name)`.
   Every other source and state keeps today's result.
6. Account screen (`ExtensionsCard.tsx`): **Needs a login?** stays; expanded it shows `COPY_LOGIN_ACCOUNT_TEXT` and `CopyLoginButton` with
   `run = () => api.extensions.copyLoginCommands(account.id, row.name)` and `knownSecrets = row.hasSecrets`. On Windows it shows
   `NEEDS_AUTH_FALLBACK` instead (imported from `ConnectorsModel.ts`).
7. `needsAuthHint`, `NeedsAuthHint` and every `<json>` / `jsonNote` text are removed; no `add-json` string remains in `src/renderer`.

### B7. Windows (154c, `src/main/mcp/loginCommands.ts`, revised 2026-12-17 after the probe W1-W4)

1. `loginCommandBlock(configDir, name, config, platform, claudePath?)` gets a fifth parameter. `darwin` and `linux` ignore it (B1.2 unchanged, P12).
2. On `win32`: after the type refusal of B1.5, a `claudePath` that is missing or the empty string throws `LoginCommandsError('Claunes could not find its Claude program.')`.
3. `psQuote(value)` (exported, new): `'` + `value` with every `'`, U+2018, U+2019, U+201A and U+201B doubled (the character written twice) + `'`. A path, a dir or a name is always written through it.
4. The block on `win32` is exactly these fifteen lines, each ending in `\n`, none indented (the here-string end `'@` must stand at the start of its line), with
   `C = psQuote(configDir)`, `N = psQuote(name)`, `X = psQuote(claudePath)` and `J = JSON.stringify(config)` (one line, key order as stored, never rebuilt, B1.3):

   ```
   $claunesDir = [Environment]::GetEnvironmentVariable('CLAUDE_CONFIG_DIR', 'Process')
   $claunesEnc = $OutputEncoding
   try {
   $env:CLAUDE_CONFIG_DIR = C
   $OutputEncoding = New-Object System.Text.UTF8Encoding $false
   & X mcp remove N --scope user 2>$null
   @'
   J
   '@ | & X mcp add-json N - --scope user
   & X mcp login N
   } finally {
   if ($null -eq $claunesDir) { Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue } else { $env:CLAUDE_CONFIG_DIR = $claunesDir }
   $OutputEncoding = $claunesEnc
   Remove-Variable claunesDir, claunesEnc -ErrorAction SilentlyContinue
   }
   ```
   (Every line starts in column 0, as shown; `.text` ends after the final `}` with `\n`.)
5. Why each line: the here-string pipe is W1; `$OutputEncoding` UTF-8 without BOM is the W2 fix (Windows PowerShell 5.1 would otherwise store `?` for `Café` and the login would belong to another registration, W4); the `try` / `finally` with the value read first is W3 and, with the `Remove-Variable` line that drops the two helper variables, leaves the shell as it was, also when `CLAUDE_CONFIG_DIR` was unset (not probed: test T-W5 and probe W5c cover it); `claudePath` is the file the sessions run (P17); no header value is ever an argument (decision 80): the JSON goes through the pipe.
6. `secrets` is `serverHasSecrets(config)`, as on the Mac. Nothing in this file logs.
7. **Probe W5, step 1 of 154c** (P19), `scripts/probe-mcp-login-windows.ts`, run by the coder on a Windows x64 PC, bundled and run like `probe-mcp-login-headers.ts` (same header comment, same refusals), with scratch folders only: a scratch `USERPROFILE`, `HOME`, `TEMP` and config dirs, never `~/.claude`, never `~/.claunes`, never a real account; the H-1 fixture copied from `probe-mcp-login-headers.ts` (its port as `--port`), no model call, every CLI run through `buildSessionEnv()`. The block's `X` is the probe binary `node_modules/@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe`, as an absolute path from the repo root (`loginCommandBlock(cfg, name, config, 'win32', <that path>)`, the real function of B7.4, so the probe pastes exactly what the app copies). One change to the copied fixture: it records every request whose path ends in `/authorize` (count and full URL) and answers it as the H-1 fixture does (it never redirects, so a browser that opens it shows an error page; leave that page open, it does no harm). It starts an interactive `powershell.exe` (5.1, under SystemRoot) and the first `pwsh.exe` of PATH in a pty (`node-pty`, `useConptyDll` as `src/main/terminal/ptyHost.ts:30`), each with the args `-NoLogo -NoProfile -NoExit -Command "<start>"`, so nothing is typed before the history is redirected. `<start>` is, on one line: `if (Get-Command Get-PSReadLineOption -ErrorAction SilentlyContinue) { $o = Get-PSReadLineOption; 'W5f-DEFAULT ' + $o.HistorySavePath + ' | ' + $o.HistorySaveStyle; Set-PSReadLineOption -HistorySavePath '<scratch>\psreadline\<shell>-history.txt' } else { 'W5f-DEFAULT PSReadLine not loaded' }; function prompt { '@@READY@@ ' }` (the defaults are printed for W5f; the scratch history path keeps every line the probe types out of Gunter's real history file; the prompt is the ready marker the probe waits for, as H-3 uses `PROMPT`). Then it writes the block of B7.4 into it as one paste (`pty.write(text)`), and checks, for each shell and for the BC-like config with `Company: 'Café Århus'`:
   - W5a the three commands ran and the registration in `<config dir>\.claude.json` holds the header `Café Århus` (code points `0043 0061 0066 00E9 0020 00C5 0072 0068 0075 0073`);
   - W5b before the block, in the same shell, the probe types `& X mcp remove claunes-w5-absent --scope user` WITHOUT `2>$null` and prints what it wrote as `W5b <shell> OBSERVED direct: <text>` (on the Mac the CLI writes `No MCP server named "<name>" in user scope`, row `mcp remove of an absent name` above; T-W6's fake uses the same text). The check text is the first non-empty line of that output with the name replaced by the block's name. PASS when the pty output from the paste to the authorize URL does not hold the check text and the add-json and login still ran (W5a). When the direct run printed nothing, W5b prints `W5b <shell> OBSERVED: the CLI printed nothing for an absent name` and passes (there is nothing to hide);
   - W5c after the paste `$env:CLAUDE_CONFIG_DIR` and `$OutputEncoding.WebName` are what they were before, and `Test-Path Variable:claunesDir` and `Test-Path Variable:claunesEnc` print `False`, once with `CLAUDE_CONFIG_DIR` set and once unset;
   - W5d the login and then the session. The authorize URL is the first `http://127.0.0.1:<port>/...authorize?...` in the pty output (ANSI codes stripped, line breaks removed, as H-3), else the first URL the fixture recorded at `/authorize`; neither within 30 s is a FAIL `no authorize URL`. How `claude.exe` opens a browser on Windows is not in `docs/SDK-FACTS.md`, and the probe does not try to stop it. The fixture stays as copied and never redirects, so a browser cannot finish the login: with this fixture only `paste` is expected, and `callback` is recorded only if it ever happens. After the URL is known the probe waits 2 s for the ready marker. Marker seen: the login finished by the callback port (`callback`). Else the probe writes `<redirect_uri>?code=fx-code&state=<state>` and Enter at the login's prompt (`paste`, the step W4 skipped) and waits up to 60 s for the marker; none is a FAIL `login did not finish`. Then a session with exactly that config reads its state through `mcpServerStatus`. W5d prints one line: `W5d <shell>: browser <opened|not seen> (fixture /authorize requests: <n>), login finished by <callback|paste>, session <state>` (`opened` when the fixture recorded at least one `/authorize` request). PASS when the login finished by `callback` or by `paste` and the session state is `connected`; which of the two, and whether a browser opened, is OBSERVED and never a FAIL;
   - W5e a name with U+2019 (`it’s`) and a header value `a$HOME'b` survive (the registration holds them literally);
   - W5f (OBSERVED only, never a PASS or FAIL condition, P22): the probe prints the `W5f-DEFAULT` line of `<start>` as `W5f <shell> OBSERVED default: <HistorySavePath> | <HistorySaveStyle>`; after W5d it reads the scratch history file of `<start>` and prints `W5f <shell>: history file <exists|missing>, block lines in it: <n> of 15, header value Café Århus in it: <yes|no>`. Counting rule: a line of the block of B7.4 counts as present when some line of the history file equals it after one trailing backtick is removed from the history line; `n` counts distinct block lines, 0 to 15. When `<start>` printed `PSReadLine not loaded`, it prints `W5f <shell>: PSReadLine not loaded` and skips the rest of W5f. The question it answers: does Windows PowerShell 5.1 (PSReadLine 2.0) keep the pasted block in its history file; pwsh 7 is recorded the same way. Note for the reader of the result: pwsh 7's PSReadLine 2.1 and later by default leave out of the history file any line that contains `token`, `secret`, `password`, `apikey` or `asplaintext`; 5.1's PSReadLine 2.0 does not, so the two shells may differ for that reason alone.
   PASS needs every check W5a to W5e in both shells. A FAIL stops 154c: the coder reports the OBSERVED output and stops as the claunes-slice skill says for a blocked part; the block of B7.4 is then revised with waldo, never by the coder (P19). Results go to `docs/SDK-FACTS.md`, section `MCP login with headers on Windows`, as a line `W5 (slice 154c)`, with the W5d and W5f lines of both shells.
8. Renderer: on Windows a `needs-auth` row of source `this account` or `dynamic` gives `{ kind: 'copy-login', text: COPY_LOGIN_PANEL_TEXT_WINDOWS }` (`connectorHint`: its `windows` parameter now picks the wording, no longer the fallback), and **Needs a login?** on the account screen shows `COPY_LOGIN_ACCOUNT_TEXT_WINDOWS` and the button (`NeedsLoginHelp`). Strings, exported from `copyLogin.ts` (P20):
   - `COPY_LOGIN_PANEL_TEXT_WINDOWS = 'This server asks for a login. Click Copy login commands, paste them in PowerShell (the Terminal tab or a PowerShell window, not Command Prompt), and finish the login in the browser. Then click Reconnect. Your shell may keep this block in its history, header values included.'`
   - `COPY_LOGIN_ACCOUNT_TEXT_WINDOWS = 'This server asks for a login. Click Copy login commands, paste them in PowerShell (the Terminal tab or a PowerShell window, not Command Prompt), and finish the login in the browser. New sessions on this account then use it; in a running session click Reconnect under Connectors.'`
   `COPY_LOGIN_SECRETS`, the button label and the feedback are the same on both platforms. `NEEDS_AUTH_FALLBACK` stays for the other sources and states.
9. Main: `SessionManager.loginCommandBlock` passes `this.deps.claudePath` as the fifth argument. `createExtensionsApi` gets an optional dependency `claudePath?: () => string`, default `bundledClaudePath` (`src/main/platform/cli.ts`); `copyLoginCommands` calls `(deps.claudePath ?? bundledClaudePath)()` only when `process.platform === 'win32'` (else it passes `undefined`, so the Mac path and the Mac tests never touch the real binary), inside its existing `try`, so a throw becomes `Claunes could not build the login commands.` through `toLoginResult` and the existing warn log (no error text).
10. **The history line on the panel texts, Mac and Windows (P22).** In `src/renderer/src/accounts/copyLogin.ts` add the export `COPY_LOGIN_HISTORY = 'Your shell may keep this block in its history, header values included.'` and end the two panel text constants with one space and that sentence: `COPY_LOGIN_PANEL_TEXT_WINDOWS` above (written out in full there) and the Mac `COPY_LOGIN_PANEL_TEXT` of B6.1, which becomes
   - `COPY_LOGIN_PANEL_TEXT = 'This server asks for a login. Click Copy login commands, paste them in a terminal (Terminal app or the Terminal tab), and finish the login in the browser. Then click Reconnect. Your shell may keep this block in its history, header values included.'`
   The constants may be built as `` `...Reconnect. ${COPY_LOGIN_HISTORY}` ``; the resulting strings must equal the literals above. No component changes for it: Connectors already shows these constants. The account texts (`COPY_LOGIN_ACCOUNT_TEXT`, `COPY_LOGIN_ACCOUNT_TEXT_WINDOWS`), `COPY_LOGIN_SECRETS` and every other text do not get the sentence.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
/** Slice 154: the result of copying the login commands of one MCP server. The block itself never leaves main. */
export type LoginCommandsResult = { ok: true; secrets: boolean } | { ok: false; error: string }
// in ClaunesApi['panel']:
    /** Slice 154: main writes the server's login commands to the clipboard; the config never reaches the renderer. */
    copyLoginCommands(id: SessionId, name: string): Promise<LoginCommandsResult>
// in ClaunesApi['extensions']:
    /** Slice 154: as `panel.copyLoginCommands`, for a server added to the account. */
    copyLoginCommands(accountId: AccountId, name: string): Promise<LoginCommandsResult>
```

```ts
// src/main/mcp/loginCommands.ts
export class LoginCommandsError extends Error {}
export interface LoginBlock { text: string; secrets: boolean }
export const HEREDOC_END = 'CLAUNES_MCP_JSON'
export function loginCommandBlock(configDir: string, name: string, config: unknown, platform: NodeJS.Platform, claudePath?: string): LoginBlock   // 154c: claudePath is used on win32 only (B7)
export function psQuote(value: string): string   // 154c, B7.3
/** Turns any error of B2/B3 into the result; `write` failures are mapped by the caller. */
export function toLoginResult(error: unknown): LoginCommandsResult

// src/main/sessions/manager.ts
loginCommandBlock(id: SessionId, name: string): LoginBlock   // throws LoginCommandsError with the B2 messages

// src/main/ipc/panel.ts
export function panelHandlers(manager: () => SessionManager, write?: (text: string) => Promise<void> | void): PanelInfoApi

// src/main/setups/runFiles.ts
readMcpServers?(id: string): Record<string, unknown> | null

// src/renderer/src/accounts/copyLogin.ts
export type CopyLoginState = 'idle' | 'copied' | 'failed'
export function copyLoginLabel(state: CopyLoginState): string
export function createCopyLoginController(opts: {
  run(): Promise<LoginCommandsResult>
  onState(state: CopyLoginState, detail: { error: string | null; secrets: boolean }): void
}): { copy(): Promise<void>; dispose(): void }

// src/renderer/src/accounts/CopyLoginButton.tsx
export function CopyLoginButton(props: { run(): Promise<LoginCommandsResult>; knownSecrets?: boolean }): React.JSX.Element

// src/renderer/src/panel/overview/ConnectorsModel.ts
export interface CopyLoginHint { kind: 'copy-login'; text: string }
export function connectorHint(row: ConnectorView, configDir: string | null, account?: string | null, codex?: boolean, windows?: boolean): CopyLoginHint | string | null
```

```ts
// 154c, src/main/ipc/extensions.ts
export interface ExtensionsApiDeps { /* ... */ claudePath?: () => string }   // default bundledClaudePath
// 154c, src/renderer/src/accounts/copyLogin.ts
export const COPY_LOGIN_PANEL_TEXT_WINDOWS: string
export const COPY_LOGIN_ACCOUNT_TEXT_WINDOWS: string
export const COPY_LOGIN_HISTORY = 'Your shell may keep this block in its history, header values included.'   // B7.10, P22
```

The preload is a generic bridge (frozen): no change there.

## Decisions

Followed: 80 (no secret in argv; the block uses a heredoc), 113 (Claunes runs neither `add-json` nor `mcp login` and writes no `.claude.json`;
its statement "tokens apply to the same name and URL" is corrected in `docs/SDK-FACTS.md` by 154a), 155 and 1120 (profile rows get the account
route; 1120's caveat "servers with headers are not probed and may still fail" is what this slice fixes), 196 (no Authenticate), 1115 (Sign in
rows unchanged), 1124, 1125.

Asked of waldo on 2026-12-07, released as decisions 1756-1771 (P1 = 1756 ... P16 = 1771):

- **P1** The block reaches the user through a `Copy login commands` button; main builds it and writes the clipboard; the config never reaches the renderer.
- **P2** A server whose config looks secret is copied too, with the warning line.
- **P3** Rows: needs-auth rows of source `this account` and `dynamic` in Connectors, and **Needs a login?** on the account screen.
- **P4** Parts: 154a probe and main, 154b renderer (Mac); 154c Windows.
- **P5** The block removes an existing registration of the name first (`mcp remove ... 2>/dev/null`).
- **P6** Wording: `COPY_LOGIN_BUTTON`, `COPY_LOGIN_PANEL_TEXT`, `COPY_LOGIN_SECRETS` as in B6.1; the old two-command text goes.
- **P7** Copy only; Claunes does not type the block into the Terminal tab.
- **P8** Windows gets a PowerShell variant, in part 154c.
- **P9** Account screen text: `COPY_LOGIN_ACCOUNT_TEXT` as in B6.1.
- **P10** A failed copy shows `Could not copy` on the button and main's reason in a line under it.
- **P11** 154c is re-specced with waldo after Gunter's Windows probe; no coder chooses the PowerShell block. Done 2026-12-17: P17-P21.
- **P12** The Mac block is the five lines of B1.2, ending in a newline.
- **P13** The guide text of `## User guide and changelog`.
- **P14** The changelog line of `## User guide and changelog`.
- **P15** The session note points to the button (B5).
- **P16** In Connectors the secrets line shows after a copy that reports `secrets: true`; on the account screen beside the button when the row has `hasSecrets`.

Asked of waldo on 2026-12-17 for part 154c: proposed by Gunter for waldo, agreed by waldo 2026-12-17, released as decisions 2174-2178 (P17 = 2174 ... P21 = 2178):

- **P17** The Windows block calls the bundled `claude.exe` by its full path (`& '<path>' mcp ...`), not `claude` of PATH, so registration and login run on the CLI the session runs on and it works without `claude` on PATH. `loginCommandBlock` takes the path as a fifth parameter.
- **P18** The block itself sets `$OutputEncoding` to UTF-8 without BOM and sets it back, so one block works in Windows PowerShell 5.1 and in pwsh 7; non-ASCII values are not refused.
- **P19** The paste is proved first: probe W5 is step 1 of 154c, run by the coder on Windows in a pty in both shells; a FAIL stops the slice and the block is revised with waldo.
- **P20** Windows has its own texts naming PowerShell (B7.8); Command Prompt is named as not supported.
- **P21** One part, 154c, for the probe, main, renderer, tests, guide and changelog.

Decided by waldo on 2026-12-17 in the review of PR #119, released as decision 2180 (amends 1761 and 1768, the Mac panel text and the guide):

- **P22** Warn about shell history: the Connectors panel texts on Mac and Windows and the guide add the line `Your shell may keep this block in its history, header values included.` (B7.10); probe W5f observes whether Windows PowerShell 5.1 (PSReadLine 2.0) keeps the pasted block in its history file (the probe redirects HistorySavePath to scratch; OBSERVED, not a PASS condition).
  Open: whether the Needs a login? account texts get the same line is waldo's to decide (raised in review 2026-12-18).

## Tests (Red first)

154a, step 1 is the probe; if H-3 does not end `connected`, stop and report: this spec's premise is wrong.

- `scripts/probe-mcp-login-headers.ts` (bundled and run like `probe-account-install.ts`, scratch dir, stub `security`, `buildSessionEnv()`; prints OBSERVED and PASS/FAIL, exit 1 on a FAIL):
  - H-1 fixture: an OAuth `http` MCP server on 127.0.0.1 whose protected-resource metadata names authorization server `/t/<TenantId header>` when the request carries `TenantId`, else `/common`; tokens are `fx-<issuer path>`; `/mcp` accepts a bearer only when its issuer matches the request's `TenantId` (or `/common` without one).
  - H-2: `add-json` (stdin) of `{type,url,oauth}` without headers, login in a pty, then a session with `--mcp-config` of the same server plus `headers: {TenantId: "t1"}`: PASS when `needs-auth` (the bug).
  - H-3: run the B1.2 block for the config with headers through `/bin/zsh` in a pty (python3), finishing the login with the pasted redirect URL; then a session with `--mcp-config` of exactly that config: PASS when `connected`.
  - H-4: a session with the same headers in another key order: OBSERVED state only.
  - H-5: after H-3, the content of `<cfg>/mcp-needs-auth-cache.json` for the name, and whether a fresh session connects without Reconnect: OBSERVED.
  - H-6: a header value `a$HOME'b` survives the heredoc: PASS when `.claude.json` holds it literally.
  - Facts go to `docs/SDK-FACTS.md`, new section `MCP login and headers (slice 154)`, which also corrects P-3's "same name and URL" to "same name, type, URL and headers".
- `tests/mcpLoginCommands.test.ts`: BC-like config `{type:'http',url,headers:{TenantId,EnvironmentName,Company,ConfigurationName},oauth:{clientId,callbackPort:8888}}`, dir `/h/.claunes/accounts/a1/claude`, name `businesscentralifacto`, `darwin`; `loginCommandBlock(...).text` equals the five literal lines with a trailing `\n`.
- `tests/mcpLoginCommands.test.ts`: dir `/a b/c` gives `CLAUDE_CONFIG_DIR='/a b/c'` on all three command lines; name `my srv` is quoted the same way.
- `tests/mcpLoginCommands.test.ts`: header value `a$HOME'b` and key order `{B,A}`: line 3 equals `JSON.stringify(config)` exactly.
- `tests/mcpLoginCommands.test.ts`: header `X-Api-Key: k` gives `secrets: true`; the BC config gives `false`.
- `tests/mcpLoginCommands.test.ts`: `{type:'stdio',command:'x'}` throws `Only an http or sse server has a login.`; `win32` throws `Copy login commands is not available on Windows yet.`
- `tests/mcpLoginCommands.test.ts`: in a temp dir, a fake `claude` script first on PATH records its argv and stdin; running the block with `/bin/zsh` gives stdin of `add-json` equal to `JSON.stringify(config)+"\n"` and no argv containing a header value.
- `tests/panelLoginCommands.test.ts`: `panelHandlers(fakeManager, recordingWrite).copyLoginCommands('s1','srv')` with a manager returning a block writes it once and returns `{ ok: true, secrets: false }`.
- `tests/panelLoginCommands.test.ts`: a `write` that throws gives `{ ok: false, error: 'Claunes could not write to the clipboard.' }`.
- `tests/panelLoginCommands.test.ts`: a manager throwing a plain `Error('x')` gives `Claunes could not build the login commands.` and a `log` spy sees no call containing `x`.
- `tests/panelLoginCommands.test.ts`: `SessionManager.loginCommandBlock` with a fake run and a `RunFiles` whose `readMcpServers` returns `{ srv: cfg }` gives the block on the session account's `configDir`.
- `tests/panelLoginCommands.test.ts`: no run, unknown name, `readMcpServers` absent, Codex session: the four B2 messages.
- `tests/panelLoginCommands.test.ts`: `createExtensionsApi` with a temp `CLAUNES_HOME`, an account server with headers and a recording `writeClipboard`: block on the account's `configDir`, `secrets` from the config; unknown name gives `This server is not on this account.`; unknown account gives `{ ok: false, error: 'This account no longer exists.' }`.
- `tests/runFiles.test.ts`: `write('s1', { mcpServers: { a: {type:'http',url:'u'} } })` then `readMcpServers('s1')` returns that object; unknown id and `'../x'` return `null`.
- `tests/mcpSignInNote.test.ts`: the literal of B5.

Mutation 154a: in `loginCommandBlock`, serialise `{ type, url }` instead of the whole config: the first `mcpLoginCommands` test and the fake-`claude` test fail.

154b:

- `tests/connectorsCopyLogin.test.ts`: `connectorHint` for `needs-auth` + `this account`, Mac, `configDir` `/cfg` and `null`: `{ kind: 'copy-login', text: COPY_LOGIN_PANEL_TEXT }` both times; the same for `dynamic`.
- `tests/connectorsCopyLogin.test.ts`: same rows with `windows = true`: `NEEDS_AUTH_FALLBACK`.
- `tests/connectorsCopyLogin.test.ts`: `project`, `local`, `plugin`, `claudeai`, Codex: today's results (`signInHint`, `NEEDS_AUTH_PLUGIN`, `claudeAiHint`, `NEEDS_AUTH_CODEX`).
- `tests/connectorsCopyLogin.test.ts`: controller with fake timers, `run` resolving `{ ok: true, secrets: false }`: states `copied` then `idle` after `COPIED_MS`, `secrets` false.
- `tests/connectorsCopyLogin.test.ts`: `{ ok: true, secrets: true }`: `secrets` still true after `idle`.
- `tests/connectorsCopyLogin.test.ts`: `{ ok: false, error: 'E' }`: `failed` with error `E`; after `COPIED_MS` state `idle`, error still `E`; next click clears it.
- `tests/connectorsCopyLogin.test.ts`: `run` rejecting: `failed` with `COPY_LOGIN_IPC_FAILED`; a click during a pending run calls `run` once.
- `tests/connectorsCopyLogin.test.ts`: `renderToStaticMarkup(CopyLoginButton({ run, knownSecrets: true }))` holds `Copy login commands` and `COPY_LOGIN_SECRETS`; without `knownSecrets` it has no secrets line.
- `tests/connectorsCopyLogin.test.ts`: `Connectors` rendered with a needs-auth `this account` row holds `COPY_LOGIN_PANEL_TEXT` and the button, and not `add-json` or `<json>`.
- `tests/accountExtensionsUi.test.ts`: the `needsAuthHint` block is replaced by: `ExtensionsCard` row expanded holds `COPY_LOGIN_ACCOUNT_TEXT`, the button and (with `hasSecrets`) `COPY_LOGIN_SECRETS`.
- `tests/panelInfoHint.test.ts` and `tests/connectorsSignIn.test.ts`: the `needsAuthHint` expectations become the `copy-login` result; the `null`-configDir fallback for `this account`/`dynamic` becomes `copy-login`.
- `tests/connectorsCopyLogin.test.ts`: `git grep -n "add-json" -- src/renderer` (via `execFileSync`) prints nothing.

Mutation 154b: `connectorHint` ignores `windows`: the `windows = true` test fails.

154c, step 1 is the probe W5 (B7.7); if a check fails in either shell, stop and report (P19). Then Red first:

- `tests/mcpLoginCommandsWindows.test.ts` T-W1: `loginCommandBlock(WDIR, NAME, BC, 'win32', WEXE)` with `WDIR = 'C:\\Users\\h\\.claunes\\accounts\\a1\\claude'`, `NAME = 'businesscentralifacto'` and `WEXE = 'C:\\Apps\\Claunes Agents\\resources\\app.asar.unpacked\\node_modules\\@anthropic-ai\\claude-agent-sdk-win32-x64\\claude.exe'` (TypeScript string escapes): `.text` equals the fifteen lines of B7.4 with `C`, `N`, `X` single-quoted and `J = JSON.stringify(BC)`, joined with `\n` and a trailing `\n`, and no line starts with a space.
- T-W2: `psQuote("it's")` is `'it''s'`; `psQuote('it\u2019s')` is `'it\u2019\u2019s'`; `psQuote('C:\\a b')` is `'C:\\a b'`; each of `'`, `\u2018`, `\u2019`, `\u201A`, `\u201B` comes out doubled.
- T-W3: a header value `a$HOME'b` and key order `{B,A}`: the `J` line equals `JSON.stringify(config)` exactly, and `.text` holds `a$HOME` only on that line.
- T-W4: `claudePath` `undefined` and `''` on `win32` throw `Claunes could not find its Claude program.`; on `darwin` the same call without `claudePath` returns the Mac block of B1.2 (the Mac literal test stays untouched); a `{type:'stdio'}` config on `win32` still throws `Only an http or sse server has a login.` first.
- T-W5 (`it.skipIf(process.platform !== 'win32')`): a `.cmd` fake `claude` in a temp dir (`@echo off`, then `"%FAKE_NODE%" "%FAKE_JS%" %*`, with `ELECTRON_RUN_AS_NODE=1` in the env; the node script appends one JSON line per call to a log file with `argv`, `process.env.CLAUDE_CONFIG_DIR` and the stdin bytes as hex); `WEXE` is that `.cmd`; the block plus the line `"AFTER=$env:CLAUDE_CONFIG_DIR|$($OutputEncoding.WebName)|$(Test-Path Variable:claunesDir)|$(Test-Path Variable:claunesEnc)"` runs with `powershell.exe -NoProfile -NonInteractive -EncodedCommand <UTF-16LE base64>` (and again with the first `pwsh.exe` of PATH, `it.skipIf` when there is none), once with `CLAUDE_CONFIG_DIR=ORIG` in the environment and once without it. Assertions: three log lines in the order `mcp remove`, `mcp add-json`, `mcp login`, each with `CLAUDE_CONFIG_DIR` equal to `WDIR`; the add-json stdin decodes (UTF-8) to `JSON.stringify(config) + "\r\n"` for a config whose `Company` is `Café Århus`, and its first bytes are not `EF BB BF`; no `argv` holds `Café` or any header value; the output line is `AFTER=ORIG|<WebName before>|False|False` in the first run and `AFTER=|<WebName before>|False|False` in the second (`<WebName before>` is what the same shell prints for `$OutputEncoding.WebName` without the block).
- T-W6 (same skip): the fake's `remove` call writes `No MCP server named "nope" in user scope` to stderr and exits 1: the shell's output holds no such text, and the add-json and login calls are still in the log.
- T-W7 (same skip): a name `it’s` and a header value `a$HOME'b`: the add-json stdin holds the value literally and the log's `argv` holds the name `it’s` in all three calls.
- T-W8 (any platform): both Windows strings contain `PowerShell` and `Command Prompt` and neither contains `Terminal app` or `add-json`; the two Mac strings still contain `Terminal app`.
- T-W8b (any platform, P22): `COPY_LOGIN_HISTORY` is `Your shell may keep this block in its history, header values included.`; `COPY_LOGIN_PANEL_TEXT` and `COPY_LOGIN_PANEL_TEXT_WINDOWS` each equal their literal of B7.10 and B7.8 and end with `' ' + COPY_LOGIN_HISTORY`; `COPY_LOGIN_ACCOUNT_TEXT`, `COPY_LOGIN_ACCOUNT_TEXT_WINDOWS` and `COPY_LOGIN_SECRETS` do not contain it.
- `tests/mcpLoginCommands.test.ts`: the test `refuses win32 until part 154c` becomes `win32 without a claudePath refuses with 'Claunes could not find its Claude program.'`.
- `tests/panelLoginCommands.test.ts`: next to the Mac test (kept, `skipIf win32`), the same harness with `it.skipIf(process.platform !== 'win32')`: `h.manager.loginCommandBlock(s.id, 'srv').text` contains `& '/opt/test/claude' mcp login 'srv'` and `$env:CLAUDE_CONFIG_DIR = '/tmp/claunes-test/accounts/a1/claude'` (the harness's `claudePath` is `/opt/test/claude`, `tests/fakes/sessionsHarness.ts:115`).
- `tests/panelLoginCommands.test.ts`: `createExtensionsApi` with `claudePath: () => 'C:\\x\\claude.exe'` and a recording `writeClipboard`, `it.skipIf(process.platform !== 'win32')`: the copied text contains `& 'C:\\x\\claude.exe' mcp add-json`; and with `it.skipIf(process.platform !== 'win32')` a `claudePath` that throws gives `{ ok: false, error: 'Claunes could not build the login commands.' }`; with `it.skipIf(process.platform === 'win32')` a `claudePath` spy that throws is never called and the copy answers `{ ok: true, secrets: ... }` with the Mac block (B7.9).
- `tests/connectorsCopyLogin.test.ts`: `the same rows on Windows give NEEDS_AUTH_FALLBACK` becomes: `connectorHint(row({ source }), '/cfg', null, false, true)` is `{ kind: 'copy-login', text: COPY_LOGIN_PANEL_TEXT_WINDOWS }` for `this account` and `dynamic`, and the same with `configDir` `null`; `project`, `local`, `plugin`, `claudeai` and Codex rows with `windows = true` keep today's results.
- `tests/connectorsCopyLogin.test.ts`: `the panel text is the literal of the spec` compares `COPY_LOGIN_PANEL_TEXT` with the new Mac literal of B7.10 (history line included).
- `tests/connectorsCopyLogin.test.ts` (P22, both platforms): the `this account` row's HTML with `windows = false` and the `dynamic` row's HTML with `windows = true` each hold `Your shell may keep this block in its history, header values included.`
- `tests/connectorsCopyLogin.test.ts` T-W9, `git grep add-json -- src/renderer prints nothing` (fails on Windows on main: the call exits 128, not 1). The fix, in that test only: keep the `execFileSync('git', ['grep', '-n', 'add-json', '--', 'src/renderer'])` call; in the `catch`, exit `status` 1 means no match (as today); any other status (128 included) sets `out = grepRenderer()`. `grepRenderer(): string` is a function in that test file: every file under `join(process.cwd(), 'src', 'renderer')` (`readdirSync(dir, { recursive: true, withFileTypes: true })`, files only), read as UTF-8, each line that contains `add-json` collected as `<path>:<line number>: <line>`, returned joined with `\n` (`''` when none). The final `expect(out).toBe('')` stays. A second test, on every platform, `grepRenderer()` is `''`, so the Node path runs on the Mac too. On Windows `npm test` shows both green.
- `tests/connectorsCopyLogin.test.ts`: `on Windows it is the plain fallback text without a button` becomes: with `windows = true` the `dynamic` row's HTML holds `COPY_LOGIN_PANEL_TEXT_WINDOWS` (escaped as the file's other assertions do) and `Copy login commands</button>`, and not `Terminal app`.
- `tests/accountExtensionsUi.test.ts`: `on Windows it shows NEEDS_AUTH_FALLBACK instead, with no button` becomes: `help({ windows: true })` holds `COPY_LOGIN_ACCOUNT_TEXT_WINDOWS` and the button, not `Terminal app`; with `hasSecrets` also `COPY_LOGIN_SECRETS`.
- `tests/panelInfoHint.test.ts` and `tests/connectorsSignIn.test.ts`: an expectation that a Windows row of source `this account` or `dynamic` gives `NEEDS_AUTH_FALLBACK` becomes the `copy-login` result with the Windows text; with none, no change.

Mutation 154c: delete the `$OutputEncoding = New-Object ...` line from the Windows block: T-W1 fails on the literal and, under `powershell.exe`, T-W5 fails (the add-json stdin holds `?` instead of `é`).

## Smoke

154a and 154b each, on a test copy built from the branch (`scripts/smoke.sh`, which sets a scratch `CLAUNES_HOME`, a scratch `--user-data-dir`
and `CLAUNES_TEST_COPY=1`; the fake SDK):

1. Settings, add account `Test-154` (logged out is fine), card **Plugins and MCP servers**, **Add MCP server** `fake-profile`, kind http, URL
   `https://127.0.0.1:9/mcp`, headers `TenantId: t1`, `Company: Café`.
2. 154b: **Needs a login?** on that row shows `COPY_LOGIN_ACCOUNT_TEXT`; click **Copy login commands**: the label reads `Copied`; `pbpaste` prints
   the five lines with the account's config dir and `{"type":"http","url":"https://127.0.0.1:9/mcp","headers":{"TenantId":"t1","Company":"Café"}}`.
   Do not paste it anywhere.
3. Profile `Test-154p` on that account, new session, send one message. Connectors: `fake-profile` is `Needs login`, source this account; click
   **Copy login commands**: `pbpaste` prints the same block. `fake-signin` keeps **Sign in**; `fake-plugin` keeps its text.
4. Mark the session done (its run file goes; Stop only interrupts the turn), Overview still open: a click gives `Could not copy` and `This session has no process, so its servers are not known. Send a message first.`
5. 154a alone (before 154b): steps 1 and 3 through the dev tools console, `await window.claunes.panel.copyLoginCommands(<id>, 'fake-profile')`
   gives `{ ok: true, secrets: false }` and the same `pbpaste`.

154c, on a Windows test copy (the build of `scripts/build-windows.mjs`, started with `CLAUNES_HOME=<scratch> node scripts/smoke-windows.mjs latest <port>`, a scratch `--user-data-dir`, the fake SDK; it prints the window text): steps 1 to 3 above on Windows: the account row's **Needs a login?** shows `COPY_LOGIN_ACCOUNT_TEXT_WINDOWS` and the Connectors row `COPY_LOGIN_PANEL_TEXT_WINDOWS`; the Connectors text ends with `Your shell may keep this block in its history, header values included.` and the account text does not; **Copy login commands** reads `Copied`; `Get-Clipboard -Raw` in a scratch PowerShell prints the fifteen lines of B7.4 with the account's config dir and the full path of the test copy's `claude.exe`. Do not paste it into a terminal that holds a real login.

Manual steps for waldo (after 154b is in the installed app): M1, on the iFacto.Cons account: Connectors row `businesscentralifacto`, **Copy login
commands**, paste in Terminal.app; the browser URL must hold `login.microsoftonline.com/ff451c7f-142b-409f-9382-67e0f65e6286/`; then
**Reconnect**: the row becomes `Connected`.
M2 (Gunter, 154c, after it is in the installed Windows app, on the iFacto.Cons account on the Windows PC): the same on Windows: Connectors row `businesscentralifacto`, **Copy login commands**, paste in the Terminal tab (PowerShell); the browser URL must hold `login.microsoftonline.com/ff451c7f-142b-409f-9382-67e0f65e6286/`; then **Reconnect**: the row becomes `Connected`. Not blocking.

## User guide and changelog

- 154b, `docs/user/connectors.md`, section Limits: the bullet that starts `- A server you added to the account:` becomes
  `- A server you added to the account, or one of the profile: press **Copy login commands** (under the row in **Connectors**, or under **Needs a login?** on the account screen), paste them in a terminal and finish the login in the browser. The commands register the server exactly as your sessions get it, headers included, because Claude keeps a login per name, address and headers. Then press **Reconnect**. On Windows this comes later.`
- 154b, `CHANGELOG.md` under `## Unreleased`:
  `- Fixed: signing in to an MCP server with headers (such as Business Central) now works: Copy login commands under the server gives the exact commands to paste in a terminal.`
- 154a: `Nothing visible to the user.` (the session note is for the model).
- 154c, `docs/user/connectors.md`, the same bullet: remove ` On Windows this comes later.`; after `paste them in a terminal`, add ` (on Windows in PowerShell: the **Terminal** tab or a PowerShell window, not Command Prompt)`; before ` Then press **Reconnect**.` add ` Your shell may keep this block in its history, header values included.` (P22, for Mac and Windows). The whole bullet then reads:
  `- A server you added to the account, or one of the profile: press **Copy login commands** (under the row in **Connectors**, or under **Needs a login?** on the account screen), paste them in a terminal (on Windows in PowerShell: the **Terminal** tab or a PowerShell window, not Command Prompt) and finish the login in the browser. The commands register the server exactly as your sessions get it, headers included, because Claude keeps a login per name, address and headers. Your shell may keep this block in its history, header values included. Then press **Reconnect**.`
- 154c, `CHANGELOG.md` under `## Unreleased`:
  `- New: on Windows too, Copy login commands under an MCP server that asks for a login (such as Business Central) gives the commands to paste in PowerShell.`

## Files

- 154a owns `src/main/mcp/loginCommands.ts`, `scripts/probe-mcp-login-headers.ts`, `tests/mcpLoginCommands.test.ts`, `tests/panelLoginCommands.test.ts`.
  Edits, one concern each: `src/main/sessions/manager.ts` (method `loginCommandBlock`), `src/main/setups/runFiles.ts` (`readMcpServers`),
  `src/main/ipc/panel.ts` (method and `write` dependency), `src/main/ipc/extensions.ts` (method and `writeClipboard`), `src/main/sessions/mcpSignInNote.ts`
  and `tests/mcpSignInNote.test.ts` (B5), `tests/runFiles.test.ts` (B4); shared: `src/shared/contracts.ts` (the type and two methods, add-only),
  `docs/SDK-FACTS.md` (the new section and the P-3 correction).
- 154b owns `src/renderer/src/accounts/{copyLogin.ts,CopyLoginButton.tsx}`, `tests/connectorsCopyLogin.test.ts`. Edits: `src/renderer/src/accounts/extensions.ts`
  (remove `needsAuthHint`), `ExtensionsCard.tsx`, `panel/overview/ConnectorsModel.ts`, `panel/overview/Connectors.tsx`, the three existing test files,
  `docs/user/connectors.md`, `CHANGELOG.md`.
- 154c owns `scripts/probe-mcp-login-windows.ts`, `tests/mcpLoginCommandsWindows.test.ts`. Edits, one concern each: `src/main/mcp/loginCommands.ts` (`psQuote`, the `win32` block, the fifth parameter), `src/main/sessions/manager.ts` (pass `this.deps.claudePath`), `src/main/ipc/extensions.ts` (the `claudePath` dependency), `src/renderer/src/accounts/copyLogin.ts` (the two Windows strings, `COPY_LOGIN_HISTORY` and the history line on the Mac panel string), `ConnectorsModel.ts` (`connectorHint` picks the Windows wording), `ExtensionsCard.tsx` (`NeedsLoginHelp`), the existing tests named in the frontmatter (only the Windows cases, the refusal test, the history line and T-W9), `docs/user/connectors.md`, `CHANGELOG.md`; shared: `docs/SDK-FACTS.md` (the W5 line).

## Done when

154a and 154b: tests green, mutation shown, smoke done, `claunes-reviewer` returns LAND, landed through a PR, `STATUS.md` row `done`, README
line 211 (the two terminal commands) updated by 154b to the button. 154c (coded by Gunter on Windows, see the routing note at the top): probe W5 PASS in both shells (W5d and W5f lines recorded), tests green on Windows (`npm test`, the Windows-only tests included, and `tests/connectorsCopyLogin.test.ts` green there through T-W9, not excluded) and on the Mac, mutation shown, smoke on a Windows test copy, `claunes-reviewer` returns LAND, landed, `STATUS.md` row `done`; M2 by Gunter afterwards, not blocking.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (H-1 to H-6 for 154a; W1 to W4 done and W5 for 154c).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
