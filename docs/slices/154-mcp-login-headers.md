---
slice: 154
title: MCP login commands for servers with headers
parts: 154a, 154b, 154c
depends: 96
owns.154a: src/main/mcp/loginCommands.ts, scripts/probe-mcp-login-headers.ts, tests/mcpLoginCommands.test.ts, tests/panelLoginCommands.test.ts
edits.154a: src/main/sessions/manager.ts, src/main/setups/runFiles.ts, src/main/ipc/panel.ts, src/main/ipc/extensions.ts, src/main/sessions/mcpSignInNote.ts, tests/mcpSignInNote.test.ts, tests/runFiles.test.ts
owns.154b: src/renderer/src/accounts/copyLogin.ts, src/renderer/src/accounts/CopyLoginButton.tsx, tests/connectorsCopyLogin.test.ts
edits.154b: src/renderer/src/accounts/extensions.ts, src/renderer/src/accounts/ExtensionsCard.tsx, src/renderer/src/panel/overview/ConnectorsModel.ts, src/renderer/src/panel/overview/Connectors.tsx, tests/accountExtensionsUi.test.ts, tests/panelInfoHint.test.ts, tests/connectorsSignIn.test.ts, docs/user/connectors.md, CHANGELOG.md
owns.154c: tests/mcpLoginCommandsWindows.test.ts
edits.154c: src/main/mcp/loginCommands.ts, src/renderer/src/panel/overview/ConnectorsModel.ts, src/renderer/src/accounts/ExtensionsCard.tsx, docs/user/connectors.md, CHANGELOG.md
---

# Slice 154: MCP login commands for servers with headers

`queued`, released (decisions 1756-1771). Depends on: 96 (MCP sign-in, done), and through it 17c, 19b. Decisions: 80, 113, 155, 196, 1115-1125 (P1-P16 below). Owns:
`src/main/mcp/loginCommands.ts`, `scripts/probe-mcp-login-headers.ts`, `src/renderer/src/accounts/{copyLogin.ts,CopyLoginButton.tsx}` and the
tests named in the frontmatter.

## Goal

Signing in to an MCP server that has headers (Business Central: `TenantId`, `EnvironmentName`, `Company`, `ConfigurationName`, plus an `oauth`
block) works from Claunes. A **Copy login commands** button puts a ready block on the clipboard that registers the server on the account
exactly as the session gets it, then runs `claude mcp login`. Today's hint tells the user to register `{"type","url"}` without headers, and that
login never applies to the session (found on 2026-12-07 in claunes://session/51462aa6-38d4-4dcb-883a-b26320f51d37).

Out of scope: a Claunes-run login or Authenticate (decisions 114, 196), running the block in the Terminal tab (P7), project/local rows (Sign in
of slice 96 stays), plugin rows (decision 1124), Codex and Copilot sessions, and the Windows block until part 154c is re-specced (P8, P11).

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
   - platform `win32`: `Copy login commands is not available on Windows yet.` (154c replaces this rule)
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
   - `COPY_LOGIN_PANEL_TEXT = 'This server asks for a login. Click Copy login commands, paste them in a terminal (Terminal app or the Terminal tab), and finish the login in the browser. Then click Reconnect.'`
   - `COPY_LOGIN_ACCOUNT_TEXT = 'This server asks for a login. Click Copy login commands, paste them in a terminal (Terminal app or the Terminal tab), and finish the login in the browser. New sessions on this account then use it; in a running session click Reconnect under Connectors.'`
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

### B7. Windows (154c, blocked)

154c adds the PowerShell block to `loginCommandBlock` for `win32` and shows the button on Windows. It stays `blocked` until Gunter ran the
probe below on a Windows x64 PC and this spec's 154c section is revised with waldo (P11). Probe steps for 154c, each in Windows PowerShell 5.1
and in pwsh 7, in the Claunes Terminal tab and in a plain console, with a scratch `CLAUDE_CONFIG_DIR` and the H-1 fixture:
(W1) does `claude.exe mcp add-json <n> - --scope user` read a here-string piped to it (`@'...'@ | claude ...`); (W2) does a non-ASCII header
value (`Company: Café Århus`) arrive intact in `.claude.json`; (W3) how `CLAUDE_CONFIG_DIR` can be set for the three commands and restored
afterwards; (W4) does the login then make a session with the same config `connected`. Results go to `docs/SDK-FACTS.md`.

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
export function loginCommandBlock(configDir: string, name: string, config: unknown, platform: NodeJS.Platform): LoginBlock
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
- **P11** 154c is re-specced with waldo after Gunter's Windows probe; no coder chooses the PowerShell block.
- **P12** The Mac block is the five lines of B1.2, ending in a newline.
- **P13** The guide text of `## User guide and changelog`.
- **P14** The changelog line of `## User guide and changelog`.
- **P15** The session note points to the button (B5).
- **P16** In Connectors the secrets line shows after a copy that reports `secrets: true`; on the account screen beside the button when the row has `hasSecrets`.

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

154c: tests are written in its revised spec.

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

Manual steps for waldo (after 154b is in the installed app): M1, on the iFacto.Cons account: Connectors row `businesscentralifacto`, **Copy login
commands**, paste in Terminal.app; the browser URL must hold `login.microsoftonline.com/ff451c7f-142b-409f-9382-67e0f65e6286/`; then
**Reconnect**: the row becomes `Connected`.

## User guide and changelog

- 154b, `docs/user/connectors.md`, section Limits: the bullet that starts `- A server you added to the account:` becomes
  `- A server you added to the account, or one of the profile: press **Copy login commands** (under the row in **Connectors**, or under **Needs a login?** on the account screen), paste them in a terminal and finish the login in the browser. The commands register the server exactly as your sessions get it, headers included, because Claude keeps a login per name, address and headers. Then press **Reconnect**. On Windows this comes later.`
- 154b, `CHANGELOG.md` under `## Unreleased`:
  `- Fixed: signing in to an MCP server with headers (such as Business Central) now works: Copy login commands under the server gives the exact commands to paste in a terminal.`
- 154a: `Nothing visible to the user.` (the session note is for the model).
- 154c: its revised spec removes `On Windows this comes later.` and names its changelog line.

## Files

- 154a owns `src/main/mcp/loginCommands.ts`, `scripts/probe-mcp-login-headers.ts`, `tests/mcpLoginCommands.test.ts`, `tests/panelLoginCommands.test.ts`.
  Edits, one concern each: `src/main/sessions/manager.ts` (method `loginCommandBlock`), `src/main/setups/runFiles.ts` (`readMcpServers`),
  `src/main/ipc/panel.ts` (method and `write` dependency), `src/main/ipc/extensions.ts` (method and `writeClipboard`), `src/main/sessions/mcpSignInNote.ts`
  and `tests/mcpSignInNote.test.ts` (B5), `tests/runFiles.test.ts` (B4); shared: `src/shared/contracts.ts` (the type and two methods, add-only),
  `docs/SDK-FACTS.md` (the new section and the P-3 correction).
- 154b owns `src/renderer/src/accounts/{copyLogin.ts,CopyLoginButton.tsx}`, `tests/connectorsCopyLogin.test.ts`. Edits: `src/renderer/src/accounts/extensions.ts`
  (remove `needsAuthHint`), `ExtensionsCard.tsx`, `panel/overview/ConnectorsModel.ts`, `panel/overview/Connectors.tsx`, the three existing test files,
  `docs/user/connectors.md`, `CHANGELOG.md`.
- 154c: named in its revised spec; for now `tests/mcpLoginCommandsWindows.test.ts` and edits to `loginCommands.ts`, `ConnectorsModel.ts`, `ExtensionsCard.tsx`, the guide and the changelog.

## Done when

154a and 154b: tests green, mutation shown, smoke done, `claunes-reviewer` returns LAND, landed through a PR, `STATUS.md` row `done`, README
line 211 (the two terminal commands) updated by 154b to the button. 154c: after its revised spec.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (H-1 to H-6 for 154a; W1 to W4 for 154c).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
