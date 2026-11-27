---
slice: 96
title: MCP sign-in from the panel
parts: 96a, 96b
depends: 24, 64, 94
owns.96a: src/main/sessions/mcpSignInNote.ts, tests/mcpSignInNote.test.ts, tests/terminalSignIn.test.ts
edits.96a: src/main/sessionLinks/server.ts, src/main/sessions/manager.ts, src/main/terminal/service.ts, src/main/ipc/terminal.ts, tests/sessionLinksChromeNote.test.ts
owns.96b: tests/connectorsSignIn.test.ts
edits.96b: src/main/sessions/devFakeSdk.ts, src/renderer/src/panel/overview/ConnectorsModel.ts, src/renderer/src/panel/overview/Connectors.tsx, src/renderer/src/panel/overview/OverviewTab.tsx, src/renderer/src/overview/SessionView.tsx, tests/panelInfoHint.test.ts
---

# Slice 96: MCP sign-in from the panel

`queued`, released (decisions 1115-1126). Depends on: 24 (terminal, done), 64 (Chrome note in the link server instructions, done), 94 (Run capture, done). Decisions: 93-96, 113, 114,
196, 619, 1115-1126 (P1-P12 below). Owns: `src/main/sessions/mcpSignInNote.ts`, `tests/mcpSignInNote.test.ts`, `tests/terminalSignIn.test.ts`,
`tests/connectorsSignIn.test.ts`. 96a (main) then 96b (renderer).

## Goal

On 2026-11-24 a project `.mcp.json` server (`businesscentral`, OAuth) showed `needs-auth` in a Claunes session
(claunes://session/72ef4278-5ec2-4df7-bc42-620c049fcf37). The agent sent waldo to a plain `claude`, which signs in to another config dir; three
retries failed, until `CLAUDE_CONFIG_DIR=<account dir> claude` in the folder, `/mcp`, Authenticate worked. After this slice:

- a `needs-auth` row from this folder (source `project` or `local`) has a **Sign in** button: the session's Terminal tab opens and main types
  `claude` there (already on the account's config dir, decision 95), with a hint that says what to do next; then the existing Reconnect;
- a profile row gets the same commands an account row gets today, a plugin row and any other row an honest text;
- the model of every real Claude session is told which config dir it runs on and how a sign-in works, so it never points to a plain `claude`.

Out of scope: a Claunes-driven Authenticate (`mcpAuthenticate`, `mcpSubmitOAuthCallbackUrl`, `claude mcp login` run by Claunes): decision 196 and
decision 114 stand for that. Reconnecting by itself after the sign-in (P3). Codex and Copilot rows (unchanged, `NEEDS_AUTH_CODEX`). Chats (no
terminal, no note). Typing `/mcp` for the user (P2).

## Verified against the code (2026-11-24, d54ab81)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A `needs-auth` row gets a hint from `connectorHint(row, configDir, account, codex)`: claude.ai rows `claudeAiHint`, source `this account` with a config dir `needsAuthHint`, everything else `NEEDS_AUTH_FALLBACK` ("... A server from ~/.claude or a profile has no working login command.") | `src/renderer/src/panel/overview/ConnectorsModel.ts:14-16`, `:37-43` | 96b changes the routing per source (B5) and replaces the fallback text |
| `needsAuthHint(configDir, name)` returns `{ text, addCommand, loginCommand, jsonNote }`; `shellQuote` leaves `[A-Za-z0-9_./:@%+=,-]+` alone, else single-quotes | `src/renderer/src/accounts/extensions.ts:136-163` | Profile rows reuse it unchanged (P6); main copies the quote rule (B1.3) because main must not import the renderer |
| The row source is `this account` for the account's own servers, else the SDK's `status.source` | `src/main/sessions/panelInfo.ts:10`, `:39-46` | `project`, `local`, `dynamic`, `plugin`, `claudeai`, other or `null` reach the renderer |
| A server passed in `mcpServers` (every profile server, through the run file) has scope and source `dynamic` | `docs/SDK-FACTS.md:561` | "Profile row" = source `dynamic` |
| `claude mcp login` refuses a `.mcp.json` server ("awaiting approval. Run `claude` in this directory ..."), knows no `--mcp-config` server, needs a TTY | `docs/SDK-FACTS.md:216-221` | Sign in runs an interactive `claude`, not `mcp login` |
| Interactive `CLAUDE_CONFIG_DIR=<account dir> claude` in the folder, `/mcp`, Authenticate signed in to the `.mcp.json` OAuth server `businesscentral` on the real keychain; the running session then connected on its next tool search, without a restart | claunes://session/72ef4278-5ec2-4df7-bc42-620c049fcf37 entries 93, 103-109 (waldo, 2026-11-24) | The route works; 96a records it in `SDK-FACTS.md` (B4) |
| Sessions load project and local settings: `settingSources: ['project', 'local']` | `src/main/setups/options.ts:220`, `:289` | `project` and `local` servers are the ones a terminal `claude` in that folder on that account also sees |
| A Claude terminal gets `CLAUNES_CONFIG_DIR=<account dir>`; the shell init puts `CLAUDE_CONFIG_DIR` back from it after the rc files and before every prompt | `src/main/terminal/shellEnv.ts:101`; `src/main/terminal/shellInit.ts:96`, `:109`; decision 95 | `claude` typed there uses the session's account |
| `run(id, text)`: `resolveTarget`, `starting`/`busy` checks, `pty.write(runBytes(text, bracketed))`, then a `RunCapture` and a 120 s timer | `src/main/terminal/service.ts:292-312` | `signIn` takes the same checks and write, without the capture (P8) |
| Every Run's output becomes a composer draft when it ends or after 120 s (slice 94) | `docs/slices/94-run-output-to-composer.md:19-24`; `src/main/terminal/runCapture.ts:9`; `src/renderer/src/terminal/runOutputDraft.ts:54` | A sign-in through `run()` would put the claude screen into the composer: hence a separate call (P8) |
| `resolveTarget` throws `Unknown session` and, for a chat, `A chat has no terminal.` | `src/main/terminal/service.ts:96-100` | `signIn` reuses it |
| The terminal API group and its validating handlers | `src/shared/contracts.ts:832-838`; `src/main/ipc/terminal.ts:13-31`; the generic bridge registers every method of a group | `signIn` is one more method; no preload change |
| `TerminalRunResult` = `{ ok: true }` / `busy` with `process` / `starting`; `noticeText` / `narrowNoticeText` turn it into the notice line | `src/shared/contracts.ts:997`; `src/renderer/src/terminal/notice.ts:4-15` | `signIn` returns the same type; 96b reuses both texts |
| `runScript` in `SessionView`: `openTerminal()`, `visibleIfOpened()`, the call, `setTerminalNotice`, `setError` when narrow; `hasTerminal` = Claunes origin, not done, not a chat | `src/renderer/src/overview/SessionView.tsx:71`, `:112-132` | 96b adds `signIn` next to it the same way |
| `OverviewTab` renders `<Connectors sessionId configDir account codex />` | `src/renderer/src/panel/overview/OverviewTab.tsx:129`; `SessionView.tsx:308-322` | 96b threads one new optional prop through |
| Connectors row buttons: "Open claude.ai" for a claude.ai login, Reconnect when `canReconnect` | `src/renderer/src/panel/overview/Connectors.tsx:126-136` | Sign in goes between them (B6.2) |
| The link server instructions are built per launch by `linkInstructions({ nest, chrome?, schedule? })`: base text, schedule text, then a space and the Chrome note | `src/main/sessionLinks/server.ts:17-24`, `:72`; decision 619 | The note is appended after the Chrome note (B2) |
| `manager.ts` builds `links.serverFor(summary.id, { nest, chrome?, schedule? })`; `account` (with `label`, `configDir`) and `chat` are in scope | `src/main/sessions/manager.ts:147`, `:1841-1873` | One more key, `signIn`, for a real session |
| The model sees these instructions in its system prompt; a resumed conversation keeps the snapshot it started with | `docs/SDK-FACTS.md:741-745` | Old sessions get the note only after a compaction or a new session (accepted) |
| Tests pin `serverFor` options with exact `toHaveBeenCalledWith` and pin the old fallback literal | `tests/sessionLinksChromeNote.test.ts:94-130`; `tests/panelInfoHint.test.ts:12-16`, `:44-48` | 96a and 96b update these expectations (named in Tests) |

## Behaviour

### 96a: main

**B1. The note** (`src/main/sessions/mcpSignInNote.ts`, new)

1. `mcpSignInNote({ configDir, account }: { configDir: string; account: string }): string` returns, with `<dir>` = `configDir` as is, `<account>` =
   `account` as is and `<cmd-dir>` = `quoteWord(configDir)`:

   ```
   This session runs on the Claude config dir <dir> (account <account>), not on ~/.claude. When an MCP server needs a sign-in, tell the user to follow its row under Connectors in the right panel: a Sign in button for a server of this folder, terminal commands for a server of the profile or account. For a server of this folder they can also run CLAUDE_CONFIG_DIR=<cmd-dir> claude in this folder and use /mcp there. Never suggest a plain claude: it signs in to another config dir. After the sign-in, searching the server's tools again reconnects it.
   ```

   One line, no line breaks, the spaces exactly as above.
2. `export type SignInNote = { configDir: string; account: string }` lives in the same file.
3. `quoteWord(value: string): string` (exported, same file): `/^[A-Za-z0-9_./:@%+=,-]+$/` left alone, else `'` + value with every `'` replaced by `'\''`
   + `'`. Same rule as `shellQuote` in `src/renderer/src/accounts/extensions.ts:137-139`.

**B2. Who gets it** (`src/main/sessionLinks/server.ts`, `src/main/sessions/manager.ts`)

1. `linkInstructions(opts: { nest: boolean; chrome?: ChromeNote; schedule?: ScheduleFlags; signIn?: SignInNote })`: today's result, then, when
   `opts.signIn` is set, a space and `mcpSignInNote(opts.signIn)`. Without `signIn` the result is byte for byte today's (Chrome and schedule cases included).
   `linkServer`'s `opts` type gets the same optional `signIn`, passed through to `linkInstructions`.
2. The `serverFor` type at `manager.ts:147` gets `signIn?: SignInNote`.
3. In `launch` (`manager.ts:1873`) a real session (`!chat`) passes `signIn: { configDir: account.configDir, account: account.label }`; a chat passes no
   `signIn` key. Nested sessions and scheduled runs are real sessions and get it (P4). Key order in the object: `nest`, `chrome`, `schedule`, `signIn`.
4. Codex and Copilot launches are untouched (they do not go through this options block).

**B3. `terminal.signIn`** (`src/main/terminal/service.ts`, `src/main/ipc/terminal.ts`)

1. `TerminalService.signIn(id: SessionId): Promise<TerminalRunResult>`, in `service.ts` next to `run`:
   1. `const { account } = resolveTarget(id)` (so `Unknown session` and `A chat has no terminal.` are thrown as today).
   2. When `providerOf(account) !== 'claude'` throw `new Error('Sign in is only for a Claude session.')`.
   3. Then exactly the start, `starting`, existing-capture `busy` and `busyName` checks of `run` (`service.ts:294-306`), in the same order and with the same results.
   4. `entry.pty.write(runBytes('claude', entry.output.bracketedPaste))` and return `{ ok: true }`.
   5. **No** `RunCapture`, no capture timer, no `terminal:runOutput` event, ever. Nothing is logged with the command.
2. `src/main/ipc/terminal.ts`: `signIn: async (sessionId) => service().signIn(parseId(sessionId, 'id'))`. It takes no other argument; the command is fixed in main.
3. `src/shared/contracts.ts` (add-only, one line in `terminal`): `signIn(sessionId: SessionId): Promise<TerminalRunResult>` with the comment
   `/** Slice 96: types the fixed command claude into the session's shell, with Run's checks but without Run's capture (no composer draft). Claude sessions only. */`.

**B4. SDK facts** (`docs/SDK-FACTS.md`, one bullet under "Account extensions (slice 19a)" after P-3):
`- **Interactive sign-in to a project .mcp.json OAuth server (observed, waldo, 2026-11-24, real keychain).** CLAUDE_CONFIG_DIR=<account dir> claude in the session folder, /mcp, the server, Authenticate, browser callback on the server's callbackPort: signed in. The running Claunes session on that account and folder showed the server connected at its next tool search, without a restart (claunes://session/72ef4278-5ec2-4df7-bc42-620c049fcf37). Slice 96 builds its Sign in button on this route.`

### 96b: renderer

**B5. Hints per source** (`src/renderer/src/panel/overview/ConnectorsModel.ts`)

1. `NEEDS_AUTH_FALLBACK` becomes `'This server asks for a login. Claunes cannot sign in to it yet.'` (P11).
2. New `export const NEEDS_AUTH_PLUGIN = 'This server comes from a plugin. Claunes cannot sign in to it yet.'` (P10).
3. New `export function signInHint(name: string): string` returns
   `This server asks for a login. Click Sign in: the Terminal tab starts claude on this account in this folder. Type /mcp, choose <name>, then Authenticate and finish in the browser. Type /exit, then click Reconnect.`
   with `<name>` the row's name as is.
4. New `export const canSignIn = (row: ConnectorView, codex = false): boolean => !codex && row.state === 'needs-auth' && (row.source === 'project' || row.source === 'local')`.
5. `connectorHint(row, configDir, account = null, codex = false)`, in this order: not `needs-auth` → `null`; `codex` → `NEEDS_AUTH_CODEX`; `claudeai` →
   `claudeAiHint(account)`; `project` or `local` → `signInHint(row.name)`; `this account` or `dynamic` → `needsAuthHint(configDir, row.name)` when
   `configDir !== null`, else `NEEDS_AUTH_FALLBACK`; `plugin` → `NEEDS_AUTH_PLUGIN`; anything else (including `null`) → `NEEDS_AUTH_FALLBACK`.
6. The doc comments of `NEEDS_AUTH_FALLBACK`, `connectorHint` and `canReconnect` are updated to name slice 96 instead of "no Authenticate"; `canReconnect` is unchanged.

**B6. The button** (`Connectors.tsx`, `OverviewTab.tsx`, `SessionView.tsx`)

1. `Connectors` gets `onSignIn?: () => void`. `OverviewTab` gets `onSignIn?: () => void` and passes it to `Connectors`.
2. A row shows `<button type="button" className="po-button">Sign in</button>` when `onSignIn !== undefined && canSignIn(row, codex)`; it sits after
   "Open claude.ai" and before Reconnect. A click calls `onSignIn()`. The button is never disabled (the terminal answers busy itself).
3. `SessionView` defines `signIn` next to `runScript` (`SessionView.tsx:112-132`): `setTerminalNotice(null)`, `openTerminal()`, `const shown = visibleIfOpened()`,
   then `api.terminal.signIn(id)`; on a result `setTerminalNotice(noticeText(result))` and, when `!shown`, `setError(narrowNoticeText(result))`; on a
   rejection the same with the `Error`. It is not awaited by the button and never rethrows.
4. `SessionView` passes `onSignIn={hasTerminal && !codex && !copilot ? signIn : undefined}` to `OverviewTab`.
5. The hint (B5) shows whether or not the button shows (a session without a terminal still gets the text).

## Interfaces

```ts
// src/main/sessions/mcpSignInNote.ts (96a, new)
export type SignInNote = { configDir: string; account: string }
export function quoteWord(value: string): string
export function mcpSignInNote(note: SignInNote): string

// src/main/sessionLinks/server.ts (96a)
export function linkInstructions(opts: { nest: boolean; chrome?: ChromeNote; schedule?: ScheduleFlags; signIn?: SignInNote }): string

// src/main/terminal/service.ts (96a), TerminalService
signIn(id: SessionId): Promise<TerminalRunResult>

// src/shared/contracts.ts (96a, add-only), ClaunesApi['terminal']
signIn(sessionId: SessionId): Promise<TerminalRunResult>

// src/renderer/src/panel/overview/ConnectorsModel.ts (96b)
export const NEEDS_AUTH_PLUGIN: string
export function signInHint(name: string): string
export const canSignIn: (row: ConnectorView, codex?: boolean) => boolean
```

## Decisions

Followed: 93-96 (one shell per session, on its account, Run semantics), 113 (account servers: terminal hint, Claunes runs no `add-json` or
`mcp login`), 114 and 196 (no Claunes-driven Authenticate; still true), 619 (link server instructions are the channel for a note to the model),
1089-1099 (Run capture, which Sign in avoids).

Asked of waldo on 2026-11-24; P1-P12 are decisions 1115-1126:

- **P1** Which rows get Sign in: source `project` and `local` only. Account rows keep their commands; profile and plugin rows get text (P6, P10).
- **P2** What Sign in types: a plain `claude`; the hint tells the user to type `/mcp`. No `claude "/mcp"` (unverified).
- **P3** After the sign-in the user clicks the existing Reconnect; no automatic reconnect. Telling the agent "try again" also works.
- **P4** The note goes to every real Claude session (nested and scheduled included), not chats, not Codex or Copilot, and carries the literal config dir.
- **P5** No M1 gate: waldo's sign-in of 2026-11-24 counts as the real-keychain observation for the interactive `/mcp` route; decision 114 keeps holding for a Claunes-driven Authenticate.
- **P6** Profile rows (source `dynamic`) get the account-row commands of `needsAuthHint` (add-json + mcp login); servers with headers may still fail (not probed).
- **P7** Row wording: button `Sign in`, hint of B5.3.
- **P8** Sign in goes through a new main call `terminal.signIn(sessionId)` with Run's checks and no capture, so no composer draft; the renderer sends no command text.
- **P9** Two parts: 96a main (note, `signIn`), then 96b renderer (button, hints).
- **P10** Plugin rows: `This server comes from a plugin. Claunes cannot sign in to it yet.`
- **P11** Every other needs-auth row: `This server asks for a login. Claunes cannot sign in to it yet.`
- **P12** The note text of B1.1 (adjusted to point to the row, since not every row has a button).

The error text `Sign in is only for a Claude session.` (B3.1.2) guards untrusted input and is never shown for a row the UI offers; it was not asked separately.

## Tests (Red first)

96a:

- `tests/mcpSignInNote.test.ts`: `mcpSignInNote({ configDir: '/h/.claunes/accounts/a1/claude', account: 'iFacto.Dev' })` equals the B1.1 literal with those values (the literal is written out in the test, not built from the function).
- `tests/mcpSignInNote.test.ts`: with `configDir: '/h/My Home/claude'` the first sentence holds `/h/My Home/claude` unquoted and the command holds `CLAUDE_CONFIG_DIR='/h/My Home/claude' claude`.
- `tests/mcpSignInNote.test.ts`: `quoteWord` returns `/a/b-c_d.e` unchanged and `'it'\''s'` for `it's`; the result contains no line break for any input of the two cases above.
- `tests/sessionLinksChromeNote.test.ts` (new cases in `linkInstructions (B2)`): `linkInstructions({ nest: false, signIn })` is `` `${TODAY} ${mcpSignInNote(signIn)}` ``; with `chrome: 'off'` it is `` `${TODAY} ${CHROME_OFF_NOTE} ${mcpSignInNote(signIn)}` ``; the existing cases without `signIn` stay as they are.
- `tests/sessionLinksChromeNote.test.ts` (manager cases): the four real-session expectations at `:94-130` gain `signIn: { configDir: <the harness account's configDir>, account: <its label> }`; the chat case keeps `{ nest: false }` and asserts `'signIn' in opts` is `false`.
- `tests/terminalSignIn.test.ts` (fake pty as in `tests/terminalService.test.ts`): a Claude session, shell ready → `signIn` returns `{ ok: true }` and the pty received exactly `runBytes('claude', false)`.
- `tests/terminalSignIn.test.ts`: after `signIn`, advance fake time past `RUN_WAIT_MS` and exit the pty → no `terminal:runOutput` was emitted; a following `run(id, 'ls')` is not refused for an existing capture.
- `tests/terminalSignIn.test.ts`: a shell whose `busyName` is `vim` → `{ ok: false, reason: 'busy', process: 'vim' }` and nothing written; a second `signIn` while the shell starts → `{ ok: false, reason: 'starting' }`.
- `tests/terminalSignIn.test.ts`: a session on a Codex account and one on a Copilot account → rejects `Sign in is only for a Claude session.`, no spawn; a chat folder → rejects `A chat has no terminal.`.
- `tests/terminalSignIn.test.ts`: `terminalHandlers(() => service).signIn(42)` and `.signIn('')` reject `Invalid id` (parseId accepts any non-empty string, so `'not-an-id'` would pass), and the handler passes only the id to the service.

**Mutation 96a:** in `signIn`, start a `RunCapture` as `run()` does → "no `terminal:runOutput` was emitted" in `tests/terminalSignIn.test.ts` fails.

96b:

- `tests/panelInfoHint.test.ts`: the old literal at `:13` is replaced by `'This server asks for a login. Claunes cannot sign in to it yet.'` for sources `user` and `null`; the `:44-48` cases keep `NEEDS_AUTH_FALLBACK` (the constant, new text).
- `tests/connectorsSignIn.test.ts`: `connectorHint(row({ source: 'project', name: 'businesscentral' }), '/cfg')` equals the B5.3 literal written out with `businesscentral`; same for `local`, and the same with `configDir` `null`.
- `tests/connectorsSignIn.test.ts`: `connectorHint(row({ source: 'dynamic' }), '/cfg')` equals `needsAuthHint('/cfg', 'srv')`; with `null` config dir it is `NEEDS_AUTH_FALLBACK`.
- `tests/connectorsSignIn.test.ts`: `connectorHint(row({ source: 'plugin' }), '/cfg')` is `'This server comes from a plugin. Claunes cannot sign in to it yet.'`; `codex = true` with source `project` gives `NEEDS_AUTH_CODEX`.
- `tests/connectorsSignIn.test.ts`: `canSignIn` is true for needs-auth `project` and `local`; false for `dynamic`, `this account`, `plugin`, `claudeai`, `user`, `null`, for a `failed` `project` row, and for a needs-auth `project` row with `codex = true`.

**Mutation 96b:** let `canSignIn` also accept `dynamic` → the `dynamic` case of `canSignIn` in `tests/connectorsSignIn.test.ts` fails.

## Smoke

Fake SDK, scratch home, test copy (`scripts/smoke.sh` sets `CLAUNES_HOME`, `--user-data-dir` and `CLAUNES_TEST_COPY=1`; set `CLAUNES_HOME` on the launch
command itself). A `Test-Sign-in` profile on a scratch Claude account, a session in a scratch folder.

0. 96b adds three rows to `fakeConnectors` in `src/main/sessions/devFakeSdk.ts:116-123` (and the header comment at `:22`): `fake-signin` `needs-auth`
   source `project` (becomes `connected` with tool `ping` once reconnected, like `fake-broken`), `fake-profile` `needs-auth` source `dynamic`,
   `fake-plugin` `needs-auth` source `plugin`. No test pins that list today (`grep -rln fake-docs tests` finds none).
1. 96a: in the renderer dev tools console of the test copy, `await window.claunesBridge.invoke('terminal:signIn', '<session id>')` (generic bridge,
   `src/preload/index.ts:9-12`; channel `<group>:<method>`, `src/shared/ipc.ts:9-11`) returns `{ ok: true }`; the Terminal tab (open it) shows
   `claude` typed at the prompt (the scratch account is not logged in, so `claude` shows its login screen; quit it with Ctrl+C); after 2 minutes the
   composer has **no** draft.
2. 96b: the `fake-signin` row shows the B5.3 hint and a **Sign in** button before Reconnect; a click opens the Terminal tab with `claude` typed; a second
   click while that `claude` runs shows the busy notice of `noticeText` (`Not run: the terminal is busy (<process>). ...`, `<process>` the foreground process `busyName` reports)
   Reconnect turns the row `Connected`.
3. The `fake-profile` row shows the two commands and no button; the `fake-plugin` row shows the plugin text and no button.

Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.

### Manual steps for waldo (not blocking)

- **M1:** in the installed app, a session in the Oxygen demo folder on iFacto.Dev with `businesscentral` needing a login: Sign in → `/mcp` → Authenticate →
  `/exit` → Reconnect turns the row green. Ask the agent "how do I sign in to businesscentral?": it points to the row or to
  `CLAUDE_CONFIG_DIR=... claude`, never a plain `claude`.

## Files

96a owns `src/main/sessions/mcpSignInNote.ts`, `tests/mcpSignInNote.test.ts`, `tests/terminalSignIn.test.ts`; edits `src/main/sessionLinks/server.ts`
(`linkInstructions`, `linkServer` opts), `src/main/sessions/manager.ts` (`serverFor` type at `:147`, the `serverFor` call in `launch`),
`src/main/terminal/service.ts` (`signIn`), `src/main/ipc/terminal.ts` (one handler), `tests/sessionLinksChromeNote.test.ts`; shared one-liners:
`src/shared/contracts.ts` (B3.3), `docs/SDK-FACTS.md` (B4).

96b owns `tests/connectorsSignIn.test.ts`; edits `src/main/sessions/devFakeSdk.ts` (`fakeConnectors`, smoke step 0), `ConnectorsModel.ts`, `Connectors.tsx`, `OverviewTab.tsx` (one prop), `SessionView.tsx` (`signIn`
and one prop), `tests/panelInfoHint.test.ts`.

## Done when

`npm test`, `npm run typecheck`, `npm run build` green; the mutation of each part shown failing; smoke done; `STATUS.md` rows set; README row; review by
`claunes-reviewer` returns LAND; then land on main, 96a before 96b.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
