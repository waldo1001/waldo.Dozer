---
slice: 66
title: Codex accounts and login
parts: 66a, 66b
depends: 65
owns.66a: src/shared/provider.ts, src/main/codex/{auth,connection,devFakeCodex}.ts, tests/codexAuth.test.ts, tests/codexAuthLogin.test.ts, tests/codexDevFake.test.ts, tests/accountsProvider.test.ts, tests/authServiceCodex.test.ts, tests/codexAccountGuards.test.ts
edits.66a: src/main/platform/paths.ts, src/main/profiles/{store,accountsApi,delete}.ts, src/main/auth/{service,monitor}.ts, src/main/index.ts, src/main/sessions/manager.ts, src/main/handover/targets.ts, src/main/usage/usageRun.ts, src/main/plugins/accountPlugins.ts, src/main/archive/copy/roots.ts, src/main/files/service.ts, docs/CODEX-FACTS.md
owns.66b: src/renderer/src/accounts/{provider.ts,codexLogin.ts,ProviderTag.tsx,CodexLoginSheet.tsx,provider.css}, tests/{accountsProviderView,codexLoginModel,profilesProviderForm}.test.ts
edits.66b: src/renderer/src/accounts/{AccountSheets.tsx,AccountScreen.tsx,AccountCard.tsx,labels.ts}, src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/shell/Sidebar.tsx, src/renderer/src/overview/NewSessionDialog.tsx, src/renderer/src/chats/{model.ts,NewChatDialog.tsx}, tests/{accountsLabels,chatsModel}.test.ts
---

# Slice 66: Codex accounts and login

`now`, released by waldo 2026-11-13. Depends on: 65 (done, with its live probe M1 recorded). Decisions: 5, 16, 17, 18, 19, 38, 40, 61, 62, 63, 65, 80, 114, 116, 136;
623-653 (the Codex series, slice 65); 654-669 (P1-P16 below). Owns: see the frontmatter.

Second spec of the Codex series (`docs/CODEX-ROADMAP.md`, row 2). The facts it builds on are in `docs/CODEX-FACTS.md`, sections
"Home folder, auth and precedence", "Probe results, default mode" and "Probe results, live mode (Go, 2026-11-13)".

## Goal

waldo can add a Codex account (a ChatGPT login) next to his Claude accounts, log it in through the browser, see its email and plan,
log it out, attach profiles to it and delete it. The login lives in the account's own Codex home `~/.claunes/accounts/<id>/codex`;
the ChatGPT app's `~/.codex` is never touched.

A Codex account cannot run anything yet: starting a session or a chat on it is refused with a clear text until the Sessions spec
(roadmap row 3) and the Pictures and chat spec (row 5) land.

Out of scope, by name: Codex sessions, chats, models, modes, approvals, MCP servers and skills for Codex, usage for Codex, the archive
of a Codex home, links, the Terminal tab's shell for a Codex session (it moves to the Sessions spec, because a shell exists only for
a session), a token refresh during a check (P6), Codex's device-code login (decision 632), and any read of `~/.codex`.

## Verified against the code (2026-11-13, commit 7a4fead)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `Account` has `id`, `label`, `configDir`, `lastAccountEmail`, `lastAuthState`, `lastAuthCheckedAt`, `pendingAccountChange?`, `createdAt`, `deletedAt`; no provider. `NewAccount = Pick<Account, 'label'>` | `src/shared/contracts.ts:38-52` | B1 adds an optional `provider`; absent means Claude, so stored accounts need no migration |
| `ProfileStore.createAccount` sets `configDir: paths.accountConfigDir(id, env)` and makes that folder; `updateAccount` accepts the label and the auth fields only; `validateAccount` checks the label | `src/main/profiles/store.ts:82-101`, `:103-117`, `:277-282` | B1 picks the folder by provider and validates the provider |
| `paths.accountConfigDir` is `<home>/accounts/<id>/claude` | `src/main/platform/paths.ts:17` | B1 adds `accountCodexHome` and `codexCwd` |
| `createAccountsApi().create` takes only the label from the renderer (`parseLabel`) | `src/main/profiles/accountsApi.ts:24-30`, `:36` | B1 also reads `provider` |
| `ProfileStore.update` copies `defaultModel` and `defaultPermissionMode` from `changes`; `create` takes them from the input | `src/main/profiles/store.ts:142-164`, `:166-187` | B2 resets them when the provider changes |
| `deleteAccount` moves `accounts/<id>` to the Trash only when `configDir === join(ownFolder, 'claude')`, otherwise `configDir` and then `ownFolder` | `src/main/profiles/delete.ts:36-45` | B8: a Codex account's folder is one move |
| The auth service builds a Claude env for every account (`buildSessionEnv` with `account.configDir`) and uses it for `checkAccount`, `startLogin` and `logout`; one login per account | `src/main/auth/service.ts:59-63`, `:76-84`, `:100-126`, `:146-156` | B5 branches on the provider in those three places |
| The monitor checks every live account at start and every `AUTH_CHECK_INTERVAL_MS` (15 minutes) | `src/main/auth/monitor.ts:3`, `:70-75` | B5.2: the timer skips Codex accounts (P1) |
| `LoginRun` is `{ done, cancel(), kill(), submitCode(code) }`; a cancelled login resolves `{ ...neutralStatus, cancelled: true }`; `errorStatus(deps, message)` and `neutralStatus(deps)` build statuses | `src/main/auth/login.ts:31-40`, `:99`; `src/main/auth/status.ts:45-61` | B4's Codex login returns the same `LoginRun` |
| Login output reaches the window as the event `account:auth-output { accountId, text }`; the sheet finds the address with `extractSignInUrl(output)` (the first `https://` URL) | `src/main/ipc/auth.ts:18`; `src/shared/contracts.ts:727`; `src/shared/loginUrl.ts:16-21` | B4 sends the address as that event's text; no new event |
| `startAuthService` is called in `app.whenReady()` with `cli`, `accounts`, `accountOfProfile`, `persist`, `loginShellPath`; `CLAUNES_FAKE_LOGIN=1` swaps the login for a script | `src/main/index.ts:134-153` | B6 wires the Codex auth there; `CLAUNES_FAKE_CODEX=1` swaps Codex |
| Every `claude` start of a session or chat goes through `accountFor` or `accountForChat`, which throw for a missing or deleted account | `src/main/sessions/manager.ts:1139-1153`, callers at `:330`, `:370`, `:675`, `:871`, `:1197` | B7.1: the two refusals go there |
| `handoverTargets` and `chatHandoverTargets` take every live, logged-in account | `src/main/handover/targets.ts:10-20`, `:26-31` | B7.2 filters Codex accounts out (decision 639) |
| `askUsageOnce` starts a `claude` process for any live account | `src/main/usage/usageRun.ts:32-38` | B7.3 returns `failed` for a Codex account |
| The account plugin commands build a Claude env from `account.configDir` | `src/main/plugins/accountPlugins.ts:158-166` (`envOf`) | B7.4 refuses a Codex account |
| `archiveRoots` adds every live account's `configDir` as a root; the copier reads `<configDir>/projects` | `src/main/archive/copy/roots.ts:21-36`; `src/main/archive/copy/copier.ts:34` | B7.5 skips Codex accounts until the History spec |
| The file panel's refused roots are every account `configDir`, `<claunesHome>/accounts`, `~/.claunes/accounts`, the run folders, `~/.clauth`, `~/.claude/.credentials.json`, `~/.ssh`, `~/Library/Keychains` | `src/main/files/service.ts:124-141` | A Codex home is already inside `<claunesHome>/accounts`; B7.6 adds `~/.codex` |
| `buildCodexEnv({ base, codexHome, loginShellPath })` refuses a home that is, is inside or contains `~/.codex` or `~/.claude`, and sets `CODEX_HOME` | `src/main/codex/env.ts:29-41` | B3 uses it for every Codex start |
| `startCodexServer({ binary, env, cwd })` returns `{ transport, pid, onStderr, stop() }`; `createRpcPeer(transport, { defaultTimeoutMs })`; `codexHandshake(peer, { version })`; `RpcError`, `RpcTimeoutError`, `RpcClosedError`; `bundledCodexPath()` | `src/main/codex/process.ts`, `rpc.ts`, `binary.ts` (interfaces in `docs/slices/65-codex-foundation.md`, "Interfaces") | B3 and B4 are built from these; nothing in them changes |
| `createFakeCodex()` gives `transport`, `received`, `on(method, handler)`, `notify`, `ask`, `end` | `tests/fakes/fakeCodex.ts` | every test of 66a drives it |
| The Add account sheet has one field, the label; the profile form's Account dropdown has an inline `Add account…` that calls `api.accounts.create({ label })` | `src/renderer/src/accounts/AccountSheets.tsx:11-58`, `:61-78`; `src/renderer/src/profiles/ProfileForm.tsx:119-136`, `:230-254` | B9, B13 |
| `LoginHost` renders `LoginSheet` for the account that asked | `src/renderer/src/accounts/AccountSheets.tsx:89-93` | B10 picks the sheet by provider |
| The account screen renders `AccountCard`, `UsageCard`, the Folder card, `ExtensionsCard`, `AttachedProfiles`, `DeleteSection`, and checks once when it has no status | `src/renderer/src/accounts/AccountScreen.tsx:141-145`, `:203-229` | B11 |
| The profile form shows Export telemetry, Claude in Chrome, Default model and Default permission mode for every profile | `src/renderer/src/profiles/ProfileForm.tsx:271-305` | B13 hides the four on a Codex account |
| `profileRowLabel(profile, account, status)` joins name, account label and plan with ` · `; used by the New session dialog, the quick switcher, the space menu and the handover dialog | `src/renderer/src/accounts/labels.ts:18-21`; `grep -rn profileRowLabel src/renderer/src` | B12.2 adds `Codex` after the account label |
| The New session dialog lists every profile as startable (`startableIds: live.map((p) => p.id)`) and renders one `<option>` per profile | `src/renderer/src/overview/NewSessionDialog.tsx:27-28`, `:58-62`, `:101-107` | B12.3 |
| The New chat dialog lists `dialogAccounts(...)` (`{ id, text, needsLogin }`) and preselects with `preselectAccount` | `src/renderer/src/chats/model.ts:51-74`; `src/renderer/src/chats/NewChatDialog.tsx:21-30`, `:72-78` | B12.4 |
| Renderer tests are tests of pure functions; there are no component tests | `tests/accountExtensionsUi.test.ts:7` | 66b puts its rules in `accounts/provider.ts` and `accounts/codexLogin.ts` |
| The window calls main as `window.claunesBridge.invoke('<group>:<method>', ...args)` | `src/preload/index.ts:8-21`; `src/shared/ipc.ts:9-17` | the smoke of 66a |

## Verified about Codex (0.169.0)

| Fact | Source | Consequence |
|---|---|---|
| `account/login/start` takes `{ type: 'chatgpt' }` and answers `{ type: 'chatgpt', loginId: string, authUrl: string }`; the server does not open a browser | generated types of the pinned binary (`codex app-server generate-ts`, `v2/LoginAccountParams.ts`, `v2/LoginAccountResponse.ts`, run 2026-11-13 on a scratch home); `docs/CODEX-FACTS.md` | B4.3 |
| The live login answered an `authUrl` on `https://auth.openai.com/oauth/authorize` with `redirect_uri=http://127.0.0.1:1455/auth/callback`, then `account/login/completed { success: true }` | live probe L-1 | B4.4, P16 |
| `account/login/completed` is `{ loginId: string \| null, success: boolean, error: string \| null, onboardingEntrypoint }` | generated types (`v2/AccountLoginCompletedNotification.ts`) | B4.6 |
| `account/login/cancel` takes `{ loginId }` and answers `{ status }` | generated types (`v2/CancelLoginAccountParams.ts`, `v2/CancelLoginAccountResponse.ts`) | B4.7 |
| `account/read` takes `{ refreshToken?: boolean }` and answers `{ account, userId, requiresOpenaiAuth }`; `account` is `null` or `{ type: 'chatgpt', email: string \| null, planType, workspaceName: string \| null }` (other types: `apiKey`, `amazonBedrock`, `gcp`) | generated types (`v2/GetAccountParams.ts`, `v2/GetAccountResponse.ts`, `v2/Account.ts`) | B3.4 |
| Logged out, `account/read { refreshToken: false }` gives `account: null`; logged in on Go it gives `type` `chatgpt`, `planType` `go`, the email, no workspace name | probe D-3, live probe L-2 | B3.4 |
| `account/logout` answers `{}`; afterwards `account/read` gives `account: null` and `auth.json` is gone from the Codex home | generated types (`v2/LogoutAccountResponse.ts`); live probe L-10 | B4.9 |
| A ChatGPT login listens on 127.0.0.1:1455 (fallback 1457) and cancels whatever holds the port, the ChatGPT app's login included | source (`login/src/server.rs`), `docs/CODEX-FACTS.md` | B4.1: one Codex login at a time (decision 632, P5) |
| Every app-server start fetches from the network on its own (`.tmp/git-*`, `plugins.sync.lock`) | probe D-13 | P1: no timer for Codex checks |
| The app-server ends with `exit 0` within milliseconds when stdin closes | probe D-14 | a check costs one short process |
| What `account/read { refreshToken: true }` answers for a revoked login | not verified | P6: never sent in this slice |

## Behaviour

### B1. The provider of an account (66a)

1. `src/shared/contracts.ts` (add only): `ACCOUNT_PROVIDERS = ['claude', 'codex'] as const`, `AccountProvider`, `Account.provider?: AccountProvider`,
   and `NewAccount` becomes `Pick<Account, 'label'> & { provider?: AccountProvider }`. An account with no `provider` is a Claude account.
2. `src/shared/provider.ts` (new): `providerOf(account)` returns `account?.provider ?? 'claude'`; `isCodexAccount(account)` is
   `providerOf(account) === 'codex'`; the constants `CODEX_TAG = 'Codex'`, `CODEX_SESSIONS_NOT_YET = 'Codex sessions are not available yet.'`,
   `CODEX_CHATS_NOT_YET = 'Codex chats are not available yet.'`. Main and the renderer both import these; neither writes the texts itself.
3. `src/main/platform/paths.ts`: `accountCodexHome(accountId, env)` = `<claunesHome>/accounts/<accountId>/codex`;
   `codexCwd(env)` = `<claunesHome>/codex-cwd` (the empty working folder of the short Codex processes of B3 and B4).
4. `ProfileStore.createAccount(input)`: `provider = input.provider ?? 'claude'`, stored on the account. `configDir` is
   `paths.accountCodexHome(id, env)` for `codex`, `paths.accountConfigDir(id, env)` for `claude`. The folder is created as today
   (`mkdirSync(..., { recursive: true })`); Claunes writes nothing else into it (decisions 62, 63).
5. `validateAccount`: a `provider` that is set and not in `ACCOUNT_PROVIDERS` throws `ProfileError('Unknown account type.')`.
6. `updateAccount` never changes `provider`: the type of an account is fixed when it is created (P14).
7. `createAccountsApi().create(input)`: `provider` is read from the input; `undefined` means `claude`; any other value that is not
   `'claude'` or `'codex'` throws `ProfileError('Unknown account type.')`. `update` still takes only the label.

### B2. A profile that moves between providers (66a, decision 646)

In `ProfileStore.update` and `ProfileStore.create`, after the fields are copied and before `validateProfile`:

1. The provider of a profile is the provider of its account; a profile with no account counts as `claude`.
2. When the profile's account after the change is a Codex account, `defaultModel` is stored as `null` and `defaultPermissionMode` as
   `'default'`, whatever the input says (Codex has no Claude model or Claude mode; the Sessions spec gives it its own).
3. When an update moves a profile from a Codex account to a Claude account, `defaultModel` becomes `null` and `defaultPermissionMode`
   `'default'` as well, unless that same update names them (then the named values are stored).
4. Nothing else changes: name, color, icon, shared items, MCP server names, `telemetryEnabled` and `chromeEnabled` keep their values.

### B3. The Codex connection and the check (66a)

`src/main/codex/connection.ts`:

1. `assertCodexAccount(account, env)` throws `Refusing to run Codex on "<label>": it is not a Codex account` unless
   `isCodexAccount(account)` and `account.configDir === paths.accountCodexHome(account.id, env)`. So Codex can never be started on a
   Claude config dir, whatever a stored file says.
2. `openCodexConnection({ account, binary, baseEnv, loginShellPath, env })`: calls `assertCodexAccount`; throws
   `The Codex folder of this account is missing.` when `account.configDir` does not exist (it never creates it here); makes
   `paths.codexCwd(env)` with mode `0o700` (`recursive`); builds the environment with
   `buildCodexEnv({ base: baseEnv, codexHome: account.configDir, loginShellPath })`; starts
   `startCodexServer({ binary, env: <that>, cwd: paths.codexCwd(env) })` and returns `{ transport, stop }` of that server.
   The start arguments are the fixed list of slice 65, B5; nothing else reaches the command line (decision 80).

`src/main/codex/auth.ts`, `createCodexAuth(deps).check(account)`:

3. One check per account at a time: a second call while one runs returns the same promise. While a login of that account runs (B4),
   the check first waits for it to end, then runs.
4. It opens a connection (`deps.connect(account)`), makes a peer with `defaultTimeoutMs = CODEX_CHECK_TIMEOUT_MS` (20,000),
   runs `codexHandshake(peer, { version: deps.version })`, sends `account/read { refreshToken: false }` (P6: never `true`), and maps the
   answer with `codexStatusOf(answer, account, now)`:

   | `answer.account` | `AccountStatus` |
   |---|---|
   | `null` | `state: 'needs_login'`, `email`, `organization`, `subscriptionType` all `null`, `accountChanged: false` |
   | `{ type: 'chatgpt', ... }` | `state: 'logged_in'`; `email` = the email or `null`; `organization` = `workspaceName` or `null`; `subscriptionType` = `planType`, or `null` when it is `'unknown'`, empty or not a string; `accountChanged` = the rule of `checkAccount` (`src/main/auth/status.ts:80`): logged in, an email, a stored `lastAccountEmail`, and they differ |
   | any other object | `state: 'error'`, `warnings: ['This Codex folder holds a login that is not a ChatGPT login.']` |
   | the answer is not an object, or has no `account` key | `state: 'error'`, `warnings: ['Codex gave no usable account answer.']` |

   `warnings` is `[]` in the first two rows; `checkedAt` is `now`.
5. Failures never throw; they become `state: 'error'` with one warning: an `RpcTimeoutError` gives `Codex did not answer within 20 seconds.`;
   a failed `deps.connect` gives its message as it is; anything else gives `Codex check failed: <message>` (the last 300 characters,
   `tail()` of `src/main/auth/status.ts`).
6. In a `finally`: `peer.close()` and `await connection.stop()`. No Codex process outlives its check.
7. Logging: `log('debug', 'auth', 'codex account/read', { accountId })` before, and the resulting `state` after. Never the answer,
   the email or an error's `data`.

### B4. Login and logout (66a, `src/main/codex/auth.ts`)

`createCodexAuth(deps).startLogin(account, onOutput)` returns a `LoginRun` (`src/main/auth/login.ts:31`):

1. One Codex login at a time in the whole app (decision 632, P5). When a login of another Codex account is running, nothing is
   started: `done` resolves at once with `state: 'error'` and the warning
   `Another Codex login is running (<label of that account>). Finish or cancel it first.`; `cancel` and `kill` do nothing.
2. Otherwise it opens a connection (a failure: `state: 'error'`, warning `could not start Codex: <message>`), makes a peer with
   `defaultTimeoutMs = CODEX_CHECK_TIMEOUT_MS`, and runs the handshake.
3. It registers its notification handler, then sends `account/login/start { type: 'chatgpt' }`.
4. The answer must have `type === 'chatgpt'`, a non-empty string `loginId`, and an `authUrl` that `isCodexSignInUrl` accepts:
   a string that `new URL()` parses, with protocol `https:` and hostname exactly `auth.openai.com` (P16). Otherwise the login is
   cancelled as in step 7 (when there is a `loginId`) and `done` resolves with `state: 'error'`, warning
   `Codex gave an unexpected sign-in address.`; nothing is opened.
5. It calls `onOutput(authUrl + '\n')` (the window shows the address from that, as for a Claude login) and then
   `deps.openUrl(authUrl)`. A failing `openUrl` is logged (`warn`, no address) and does not end the login: the address is on the sheet.
6. It waits for the notification `account/login/completed` whose `loginId` is this login's id or `null`:
   - `success: true`: it sends `account/read { refreshToken: false }` and resolves with `codexStatusOf(...)`; when that status is not
     `logged_in`, it resolves with `state: 'error'`, warning `The login finished, but Codex reports no account.`
   - `success: false`: `state: 'error'`, warning = the notification's `error` text when it is a non-empty string (last 300 characters),
     else `The login did not finish.`
   - no notification within `deps.loginTimeoutMs ?? CODEX_LOGIN_TIMEOUT_MS` (600,000, P10): step 7, then `state: 'error'`, warning
     `login timed out after 10 minutes`.
   - the connection closes first: `state: 'error'`, warning `Codex stopped during the login: <reason>`.
7. Cancelling a login at Codex: `account/login/cancel { loginId }` with a timeout of `CODEX_CANCEL_TIMEOUT_MS` (3,000); its answer and
   any error are ignored.
8. `cancel()`: step 7 when a `loginId` is known, then the connection is stopped; `done` resolves with
   `{ ...neutralStatus(...), cancelled: true }`. `kill()` (the app quits): the connection is stopped at once, without step 7; `done`
   resolves the same way. Both do nothing once the login has ended, and a cancel that arrives while the connection is still being
   opened takes effect as soon as it is open.
9. `submitCode()` always throws `A Codex login takes no code.`
10. In a `finally` of the whole run: `peer.close()`, `await connection.stop()`, and the "a Codex login is running" slot of step 1 is
    freed. No Codex process and no listener on port 1455 outlives its login.
11. Logging: `login started`, `login finished` with the `state`, `login cancelled`, each with `{ accountId }` only. The `authUrl` is
    never logged (it holds the login's state value).

`createCodexAuth(deps).logout(account)`:

12. Opens a connection, handshake, `account/logout` (timeout 20,000), then in a `finally` closes the peer and stops the connection.
    A failure throws `Codex logout failed: <message>` (last 300 characters).

### B5. The auth service and the monitor (66a)

1. `AuthServiceOptions` gets `codex?: CodexAuth`. In `createAuthService` (`src/main/auth/service.ts`), for an account with
   `isCodexAccount(account)`:
   - the monitor's `check` calls `codex.check(account)` (the `forced` rule of line 82 applies to its result as well);
   - `login` starts `codex.startLogin(account, (text) => options.emitOutput(account.id, text))` in place of `startLogin`; everything
     after it (single flight per account, the cancelled case, `monitor.record`, the `logins` map) is unchanged;
   - `logout` calls `codex.logout(account)` in place of `logout(account, deps(account))`, then records `needs_login` exactly as today;
   - `deps(account)` (the Claude environment) is never built for it.
   Without `options.codex`, those three throw `Codex is not available.` for a Codex account.
2. `AuthMonitorOptions` gets `timed?: (account: Account) => boolean` (default: every account). The pass at start
   (`void checkAll()`) still checks every live account; the interval pass checks only the accounts for which `timed` is true.
   The service passes `timed: (account) => !isCodexAccount(account)` (P1).
3. So a Codex account is checked: at app start, after a login (the login's own `account/read`), after a logout (recorded, no process),
   when its screen opens and on Check now (`accounts.status`, B11.4), and on `recheck` / `markNeedsLogin` (the Sessions spec calls
   those on a login error, as the Claude runner does today). Never on a timer.
4. Needs me, the `needs login` badge and the "login behind this account changed" warning (decisions 18, 40) work for a Codex account
   through the same `AccountStatus`; nothing in them changes.

### B6. Wiring and the smoke fake (66a)

1. `src/main/index.ts`, beside the `CLAUNES_FAKE_LOGIN` block: the Codex auth is built once and passed as `codex` to
   `startAuthService`:
   - normally: `connect: (account) => openCodexConnection({ account, binary: bundledCodexPath(), baseEnv: process.env, loginShellPath: loginShellPathNow() })`,
     `openUrl: (url) => shell.openExternal(url)`, `version: app.getVersion()`;
   - with `CLAUNES_FAKE_CODEX=1`: `connect` comes from `createDevFakeCodex()` (imported only then), `openUrl` does nothing, and the line
     `log('warn', 'auth', 'CLAUNES_FAKE_CODEX=1: Codex login and checks use a built-in fake, no Codex process, no browser and no port')`
     is written.
2. `src/main/codex/devFakeCodex.ts`, `createDevFakeCodex({ loginMs = Number(process.env.CLAUNES_FAKE_CODEX_LOGIN_MS ?? 1500) })`:
   `connect(account)` returns an in-memory `{ transport, stop }` that speaks the protocol of B3 and B4 with no process:
   - `initialize` answers `{ userAgent: 'dev-fake', codexHome: account.configDir, platformFamily: 'unix', platformOs: 'macos' }`;
   - `account/read` answers `{ account: null, userId: null, requiresOpenaiAuth: true }` until that account id logged in, then
     `{ account: { type: 'chatgpt', email: 'test-codex@example.com', planType: 'go', workspaceName: null }, userId: null, requiresOpenaiAuth: true }`;
   - `account/login/start` answers `{ type: 'chatgpt', loginId: 'fake-login', authUrl: 'https://auth.openai.com/oauth/authorize?fake=1' }`
     and after `loginMs` sends `account/login/completed { loginId: 'fake-login', success: true, error: null, onboardingEntrypoint: null }`
     and marks the account logged in;
   - `account/login/cancel` stops that timer and answers `{ status: 'canceled' }`; `account/logout` marks it logged out and answers `{}`;
   - any other method answers the error `-32601`, `Method not found`; `stop()` closes the transport with the reason `exit 0`.
   The logged-in set lives in memory, per account id, for the life of the app. It writes no file.
3. `killLoginsOnQuit` (`src/main/auth/quit.ts`) already calls `service.stop()`, which calls `kill()` on every running login: a Codex
   login ends with the app through B4.8.

### B7. What a Codex account must never start (66a)

1. `src/main/sessions/manager.ts`: `accountFor` throws `new Error(CODEX_SESSIONS_NOT_YET)` and `accountForChat` throws
   `new Error(CODEX_CHATS_NOT_YET)` for a live account with `isCodexAccount(account)`, after the "no longer exists" check and before
   `assertNotSourceDir`. Every caller listed in the verification table then refuses: start, chat start, resume, handover and launch.
2. `src/main/handover/targets.ts`: both functions keep only accounts with `providerOf(account) === 'claude'` (decision 639).
3. `src/main/usage/usageRun.ts`, `askUsageOnce`: a Codex account takes the `failed` branch of line 34, before anything is started.
4. `src/main/plugins/accountPlugins.ts`: `envOf(account)` (line 158), which builds the environment for every plugin command, throws
   `ProfileError('Plugins are not available for Codex accounts.')` for a Codex account, so no plugin command runs `claude` on a Codex home.
5. `src/main/archive/copy/roots.ts`: `accounts` is typed `Pick<Account, 'id' | 'configDir' | 'provider'>[]`, and Codex accounts are
   left out of the roots. (The History spec adds them with their own layout.)
6. `src/main/files/service.ts`, `refusedRoots()`: `join(home, '.codex')` is added (P7). Every Codex home is already refused through
   `<claunesHome>/accounts`.
7. No other code path gets an account: the Terminal tab, the setups, history and handover sources are reached only through a
   session, and no session can exist on a Codex account (rule 1).

### B8. Deleting a Codex account (66a, P8)

`deleteAccount` (`src/main/profiles/delete.ts`): the Trash target is `accounts/<id>` when `configDir` is `join(ownFolder, 'claude')`
**or** `join(ownFolder, 'codex')`; otherwise as today. So a Codex account's whole folder (login, history, pictures) moves to the
Trash in one move. No Codex process is started and nothing is signed out. The refusals (attached profiles, running sessions, a folder
outside the Claunes home) are unchanged.

### B9. Adding an account (66b)

1. `AddAccountSheet` (`AccountSheets.tsx`): `LabelForm` gets, only when it creates an account, a second field above the buttons:
   label `Type`, a radio group with `Claude` (preselected) and `Codex (ChatGPT)`. Under it, only while Codex is selected, the hint
   `A ChatGPT login for Codex. It gets its own folder; your ChatGPT app is not touched.` The create call sends
   `{ label, provider }`. `RenameAccountSheet` shows no Type field.
2. The profile form's inline add (`ProfileForm.tsx:230-254`, P13): a `<select aria-label="Type of the new account">` with the options
   `Claude` and `Codex (ChatGPT)` (Claude first and selected) stands between the label input and the `Add` button; the create call
   sends `{ label, provider }`. The hint under it stays `You log in to it from its own screen afterwards.`
3. The option texts come from `PROVIDER_CHOICES` in `src/renderer/src/accounts/provider.ts`.

### B10. The Codex login sheet (66b, P9)

`LoginHost` renders `CodexLoginSheet` for an account with `isCodexAccount(account)`, `LoginSheet` otherwise. `CodexLoginSheet`
(`src/renderer/src/accounts/CodexLoginSheet.tsx`) has the title `Log in to <label>`, is `wide`, and has the phases of `LoginSheet`
without the code field and without the output box:

| Phase | Shows | Buttons |
|---|---|---|
| `intro` | `The browser decides which account is used. **Sign out of chatgpt.com in your browser, or use a private window,** if the wrong account is signed in there.` (the middle sentence in `<strong>`), then the muted line `Close any sign-in window of the ChatGPT app first: Codex logins share one port and cancel each other.` After a cancel: the muted line `Login cancelled.` above them | `Cancel`, `Open the sign-in page` (primary) |
| `running` | `Waiting for the sign-in to finish in your browser…`; once an address arrived, the row of `LoginSheet` (`Sign-in address, to open in another browser:`, the address in `<code aria-label="Sign-in address">`, `Copy` / `Copied`, and `Could not copy. Select the address and copy it yourself.` on failure) | `Cancel` (`Cancelling…` while it runs) |
| `confirm` | `Signed in as:`, the email in `<strong>` (or `Email not reported`), under it muted `<workspace> · <plan>` (parts that exist; nothing when neither does), the banner `This is a different login than this account used before.` when `accountChanged`, then muted `Is that the login you meant for <label>?` | `Wrong account, log out`, `That's right` (primary) |
| `failed` | the message in `<p className="form-error" role="alert">` | `Close`, `Try again` (primary) |
| `signed_out` | `Logged out of that account.` followed by the two intro texts | as `intro` |

1. `Open the sign-in page` and `Try again` call `api.accounts.login(account.id)`; main opens the browser (B4.5). The address is
   `extractSignInUrl(output)` of the `account:auth-output` texts of this account.
2. The result: `cancelled` goes to `intro` with `Login cancelled.`; `state === 'logged_in'` goes to `confirm`; anything else goes to
   `failed` with `warnings[0] ?? 'The login did not finish.'` (so the refusal of B4.1 and the timeout text are shown as they are).
   This mapping is the pure function `codexLoginOutcome(result)` in `src/renderer/src/accounts/codexLogin.ts`.
3. `Cancel` in `running` calls `api.accounts.cancelLogin`. Closing the sheet while a login runs cancels it, as `LoginSheet` does.
4. `That's right` acknowledges a pending account change, refreshes and closes. `Wrong account, log out` calls `api.accounts.logout`,
   refreshes and goes to `signed_out`.

### B11. The account screen of a Codex account (66b, P3)

1. The header line under the label is `Account · one ChatGPT login for Codex, shared by the profiles that use it`, and the muted tag
   `Codex` (B12.1) stands after the label in the `<h1>`.
2. Cards, in this order: Login (`AccountCard`), Folder, Profiles (`AttachedProfiles`), Delete (`DeleteSection`). `UsageCard` and
   `ExtensionsCard` are not rendered. The list comes from `accountCards(account)` in `accounts/provider.ts`; a Claude account keeps
   its six cards in today's order.
3. The Folder card: the row label is `Codex folder` (a Claude account keeps `Config folder`), the path as today, and the note
   `Holds the login, the history and the pictures Codex writes. Claunes writes nothing into it.`
4. Opening the screen of a Codex account always asks for a check (P1); a Claude account still asks only when it has no status yet
   (`AccountScreen.tsx:141-145`).
5. `AccountCard` for a Codex account: the `Organization` row is left out when there is no workspace name (a Claude account keeps
   `Not reported`); the plan row is `Subscription` with the plan capitalised (`Go`, `Plus`) by the existing `subscriptionLabel`.
   The signed-out line is unchanged.
6. The delete confirmation text is unchanged.

### B12. The tag and the two dialogs (66b)

1. `ProviderTag` (`src/renderer/src/accounts/ProviderTag.tsx`) renders `<span className="muted small provider-tag">Codex</span>` for
   a Codex account and nothing otherwise. `provider.css` gives `.provider-tag` `margin-left: 6px` and `font-weight: 400`. It stands:
   after the account label in the sidebar's Accounts rows (`Sidebar.tsx:119`); after the profile name in the sidebar's Profiles rows
   (`Sidebar.tsx:80`), for a profile whose account is a Codex account; in the account screen's `<h1>`. Claude rows are unchanged
   (decision 645). Sessions get their tag in the Sessions spec.
2. `profileRowLabel` (`labels.ts`): its `account` parameter becomes `Pick<Account, 'label' | 'provider'> | undefined`, and `Codex`
   is inserted after the account label for a Codex account: `Name · Label · Codex · Go`. A Claude row is unchanged.
3. New session dialog: `startableIds` holds only the profiles whose account is not a Codex account, so none is ever preselected,
   remembered or reconciled to. A profile on a Codex account is still listed, as `<option disabled>`. When at least one option is
   disabled for that reason, the line `Codex sessions are not available yet.` (`CODEX_SESSIONS_NOT_YET`) stands under the Profile
   select as `<p className="muted small">`. When every profile is on a Codex account, no profile is selected and `Start` stays disabled.
4. New chat dialog: `DialogAccount` gets `disabled: boolean`; for a Codex account `text` is `<label> · Codex` and `disabled` is true
   (a needs-login Codex account shows no `(needs login)` there). `preselectAccount` never returns a Codex account: a requested or
   most-recent Codex account is skipped, the first Claude account by label is taken, `null` when there is none. The option is
   rendered `disabled`; when at least one is, `Codex chats are not available yet.` (`CODEX_CHATS_NOT_YET`) stands under the Account
   select as `<p className="muted small">`. With only Codex accounts, `Start` stays disabled.
5. The space menu and the handover dialog show the new `profileRowLabel` text and are otherwise untouched; the handover dialog never
   lists a Codex account because main sends none (B7.2).

### B13. The profile form on a Codex account (66b, P4)

1. The provider of the form is the provider of the account selected in the Account dropdown (`claude` when none is selected).
2. On `codex`, these four are not rendered: Export telemetry, Claude in Chrome, Default model, Default permission mode
   (`hiddenProfileFields('codex')`). Name, color, icon, Account, Shared from ~/.claude and the MCP checklist stay.
3. The Account dropdown shows a Codex account as `<label> · Codex`.
4. While an existing profile is edited and the selected account's provider differs from the provider of the profile as saved, the
   note under the Account dropdown is `Default model and mode were reset: this account uses Codex.` or
   `Default model and mode were reset: this account uses Claude.` (`providerMoveNote`, `<span className="hint">`). A new profile
   shows no note. Main does the reset (B2); the form sends its values as today.

## Interfaces

```ts
// src/shared/contracts.ts (add only)
export const ACCOUNT_PROVIDERS = ['claude', 'codex'] as const
export type AccountProvider = (typeof ACCOUNT_PROVIDERS)[number]
// in Account:
  /** Slice 66: absent means 'claude'. Fixed when the account is created. For 'codex', `configDir` is the account's CODEX_HOME. */
  provider?: AccountProvider
export type NewAccount = Pick<Account, 'label'> & { provider?: AccountProvider }

// src/shared/provider.ts
export function providerOf(account: Pick<Account, 'provider'> | null | undefined): AccountProvider
export function isCodexAccount(account: Pick<Account, 'provider'> | null | undefined): boolean
export const CODEX_TAG = 'Codex'
export const CODEX_SESSIONS_NOT_YET = 'Codex sessions are not available yet.'
export const CODEX_CHATS_NOT_YET = 'Codex chats are not available yet.'

// src/main/platform/paths.ts (two entries in `paths`)
accountCodexHome: (accountId: string, env?: NodeJS.ProcessEnv) => string
codexCwd: (env?: NodeJS.ProcessEnv) => string

// src/main/codex/connection.ts
export interface CodexConnection { transport: RpcTransport; stop(): Promise<void> }
export function assertCodexAccount(account: Account, env?: NodeJS.ProcessEnv): void
export function openCodexConnection(input: {
  account: Account
  binary: string
  baseEnv: NodeJS.ProcessEnv
  loginShellPath?: string
  /** Resolves CLAUNES_HOME; defaults to process.env. */
  env?: NodeJS.ProcessEnv
  start?: typeof startCodexServer
}): CodexConnection

// src/main/codex/auth.ts
export const CODEX_CHECK_TIMEOUT_MS = 20_000
export const CODEX_LOGIN_TIMEOUT_MS = 10 * 60_000
export const CODEX_CANCEL_TIMEOUT_MS = 3_000
export const CODEX_AUTH_HOST = 'auth.openai.com'
export interface CodexAuthDeps {
  connect: (account: Account) => CodexConnection
  openUrl: (url: string) => void | Promise<void>
  /** The app version, sent as clientInfo.version. */
  version: string
  now?: () => Date
  log?: typeof import('../platform/log').log
  loginTimeoutMs?: number
  checkTimeoutMs?: number
}
export interface CodexAuth {
  check(account: Account): Promise<AccountStatus>
  startLogin(account: Account, onOutput: (text: string) => void): LoginRun
  logout(account: Account): Promise<void>
}
export function createCodexAuth(deps: CodexAuthDeps): CodexAuth
export function codexStatusOf(answer: unknown, account: Pick<Account, 'lastAccountEmail'>, now: Date): AccountStatus
export function isCodexSignInUrl(value: unknown): value is string

// src/main/codex/devFakeCodex.ts
export function createDevFakeCodex(options?: { loginMs?: number }): { connect(account: Account): CodexConnection }

// src/main/auth/service.ts, src/main/auth/monitor.ts (one optional field each)
AuthServiceOptions.codex?: CodexAuth
AuthMonitorOptions.timed?: (account: Account) => boolean

// src/renderer/src/accounts/provider.ts
export const PROVIDER_CHOICES: readonly { value: AccountProvider; text: string }[]   // Claude, Codex (ChatGPT)
export const CODEX_TYPE_HINT = 'A ChatGPT login for Codex. It gets its own folder; your ChatGPT app is not touched.'
export type AccountCardKind = 'login' | 'usage' | 'folder' | 'extensions' | 'profiles' | 'delete'
export function accountCards(account: Pick<Account, 'provider'>): AccountCardKind[]
export function accountSubtitle(account: Pick<Account, 'provider'>): string
export function folderCard(account: Pick<Account, 'provider'>): { label: string; note: string }
export function accountOptionText(account: Pick<Account, 'label' | 'provider'>): string        // "<label>" or "<label> · Codex"
export type HiddenProfileField = 'telemetryEnabled' | 'chromeEnabled' | 'defaultModel' | 'defaultPermissionMode'
export function hiddenProfileFields(provider: AccountProvider): readonly HiddenProfileField[]
export function providerMoveNote(saved: AccountProvider, selected: AccountProvider, editing: boolean): string | null
export function sessionOption(profile: Profile, account: Account | undefined, status: AccountStatus | null | undefined): { text: string; disabled: boolean }

// src/renderer/src/accounts/codexLogin.ts
export type CodexLoginPhase = 'intro' | 'running' | 'confirm' | 'failed' | 'signed_out'
export function codexLoginOutcome(result: AccountStatus): { phase: CodexLoginPhase; message: string | null }
export function codexConfirmLine(status: AccountStatus): { email: string; detail: string }

// src/renderer/src/chats/model.ts
export interface DialogAccount { id: AccountId; text: string; needsLogin: boolean; disabled: boolean }
```

The folder note of a Claude account (`folderCard`) is today's text of `AccountScreen.tsx:224`, word for word.

## Decisions

Already numbered and followed: 5 and 631 (one process per job, never a shared server), 16 (subscription only, credentials scrubbed),
17 (browser login, then confirm the account), 18 (when a login is checked; P1 narrows it for Codex), 19 and 62 (delete moves the
folder to the Trash), 38 (personal tool), 40 (account-changed warning), 61 (no account names in code), 62 and 63 (Claunes writes
nothing into an account's home), 65 and 624 (`~/.claude` and `~/.codex` are never a target), 80 (no secret in process arguments),
114 (a real login is only waldo's), 116 (the vendor's own network traffic), 136 (locked locations), 626 (same Accounts list, a
provider per account), 632 (browser login, one Codex login at a time, the ChatGPT app warning), 639 (no handover with Codex),
642 (Codex telemetry always off, the switch is Claude-only), 645 (Add account asks the provider; the muted tag), 646 (a profile may
move between providers).

Chosen by waldo on 2026-11-13 in this spec session; P<n> is decision 653 + n:

| P | Topic | waldo's answer |
|---|---|---|
| P1 | When a Codex login is checked | On demand only: at app start, after a login or logout, when the account's screen opens, on Check now, and when a Codex session reports a login error. No timer, because every Codex start fetches from the network. |
| P2 | A profile on a Codex account before Codex sessions exist | Shown but refused: listed in the New session dialog, disabled, with `Codex sessions are not available yet.`; main refuses with the same text. |
| P3 | Cards on a Codex account's screen | Only what works: Login, Folder, Profiles, Delete. Usage and Extensions come with their own specs. |
| P4 | Profile form on a Codex account | Four fields hidden: Export telemetry, Claude in Chrome, Default model, Default permission mode. |
| P5 | A second Codex login while one runs | Refused: `Another Codex login is running (<account label>). Finish or cancel it first.` The first is never disturbed. |
| P6 | How deep a check goes | The stored login only (`refreshToken: false`). A login revoked at OpenAI is found when a session fails on it. No refresh, no extra live probe. |
| P7 | `~/.codex` in the file panel | The whole folder is refused, like `~/.clauth`. |
| P8 | Deleting a Codex account | Trash only, as for a Claude account. No sign-out, no Codex process. |
| P9 | The Codex login sheet | The same three steps as the Claude sheet: the warning with `Open the sign-in page`, waiting with the address and Copy, then confirm with `That's right` / `Wrong account, log out`. No code field, no output box. |
| P10 | Login timeout | 10 minutes, as for Claude. |
| P11 | Codex accounts in the New chat dialog | Shown but disabled, with `Codex chats are not available yet.`; main refuses with the same text. |
| P12 | Parts | Two: 66a main process, 66b the window. |
| P13 | The inline `Add account…` of the profile form | Offers the Claude / Codex (ChatGPT) choice too. |
| P14 | Wording and small rules proposed by the spec session, accepted | Every literal text of B9 to B13 and B4.1; the type of an account is fixed at creation; the plan is shown capitalised and `unknown` shows none; the workspace name is the Organization line; Needs me, the badge and the account-changed warning as for Claude; Codex accounts skipped by the archive copier until the History spec; `CLAUNES_FAKE_CODEX=1` for smoke; a check waits at most 20 seconds and waits for a running login of its account. |
| P15 | After this spec | Released at once so it can be coded; the Sessions spec is written next in the same session. |
| P16 | Late details proposed by the spec session, accepted with the release | Only an `https://auth.openai.com/` address is ever opened, anything else fails the login with `Codex gave an unexpected sign-in address.`; the error texts of B3.4, B3.5, B4.2, B4.6, B4.9 and B4.12; `Plugins are not available for Codex accounts.` and `Codex is not available.` (never shown in normal use); the Terminal tab's shell for Codex moves to the Sessions spec; Codex runs in the empty folder `<CLAUNES_HOME>/codex-cwd`. |

## Tests (Red first)

All on temp folders (`CLAUNES_HOME` set to one) and `tests/fakes/fakeCodex.ts`; no Codex process, no browser, no port.

66a:

- `tests/accountsProvider.test.ts`: a `ProfileStore` on a temp file; `createAccount({ label: 'Test-Codex', provider: 'codex' })`; expects `provider === 'codex'`, `configDir` ending `/accounts/<id>/codex`, and that folder to exist and be empty.
- `tests/accountsProvider.test.ts`: same store; `createAccount({ label: 'Test-Claude' })`; expects `provider === 'claude'` and `configDir` ending `/accounts/<id>/claude`.
- `tests/accountsProvider.test.ts`: a `profiles.json` written with an account that has no `provider`; load; `providerOf(account) === 'claude'` and `isCodexAccount(account) === false`.
- `tests/accountsProvider.test.ts`: `createAccountsApi(...).create({ label: 'Test-X', provider: 'gpt' })` rejects with `Unknown account type.`; `update(id, { label: 'Test-Y', provider: 'codex' })` on a Claude account leaves `provider` `'claude'`.
- `tests/accountsProvider.test.ts`: a profile with `defaultModel: 'opus'` and `defaultPermissionMode: 'plan'` on a Claude account; `update(id, { accountId: <codex account> })`; expects `defaultModel === null`, `defaultPermissionMode === 'default'`, and name, color, `sharedItems`, `mcpServerNames`, `telemetryEnabled`, `chromeEnabled` unchanged.
- `tests/accountsProvider.test.ts`: a profile on a Codex account; `update(id, { defaultModel: 'opus', defaultPermissionMode: 'plan' })`; both stay `null` / `'default'`. Then `update(id, { accountId: <claude account>, defaultModel: 'opus' })`; expects `defaultModel === 'opus'` and `defaultPermissionMode === 'default'`.
- `tests/accountsProvider.test.ts`: `deleteAccount` of a Codex account with a stub `trash`; expects exactly one call, with `<home>/accounts/<id>`, and the account marked deleted.
- `tests/codexAuth.test.ts`: `codexStatusOf` for each row of the table in B3.4 (null; chatgpt with email, `planType: 'go'`, `workspaceName: 'W'`; chatgpt with `planType: 'unknown'` and null email; `{ type: 'apiKey' }`; a string), and `accountChanged` true only when the stored `lastAccountEmail` differs from the email.
- `tests/codexAuth.test.ts`: `createCodexAuth` with `connect` returning a fake Codex that answers `account/read` with a Go account; `check(account)`; expects `logged_in`, the fake to have received `initialize`, `initialized`, then `account/read` with params exactly `{ refreshToken: false }`, and `stop` called once.
- `tests/codexAuth.test.ts`: the fake never answers `account/read`, `checkTimeoutMs: 20`; expects `state: 'error'`, warning `Codex did not answer within 20 seconds.`, `stop` called once.
- `tests/codexAuth.test.ts`: `connect` throws `The Codex folder of this account is missing.`; `check` resolves `state: 'error'` with that warning.
- `tests/codexAuth.test.ts`: two `check(account)` calls before the fake answers; expects one `connect` call and the same promise.
- `tests/codexAuth.test.ts`: `isCodexSignInUrl`: true for `https://auth.openai.com/oauth/authorize?x=1`; false for `http://auth.openai.com/x`, `https://auth.openai.com.evil.test/x`, `https://evil.test/?u=auth.openai.com`, `file:///x`, `''`, `7`.
- `tests/codexAuth.test.ts`: `assertCodexAccount` throws for a Claude account, and for a Codex account whose `configDir` is `<home>/accounts/<id>/claude`; passes for `<home>/accounts/<id>/codex`. `openCodexConnection` with a stub `start`: the env it passes has `CODEX_HOME === account.configDir`, no key starting `CLAUDE_`, and `cwd === <home>/codex-cwd`; with the folder removed it throws `The Codex folder of this account is missing.` and `start` is not called.
- `tests/codexAuthLogin.test.ts`: the fake answers `account/login/start` with `loginId: 'L'` and an `auth.openai.com` address, then `notify('account/login/completed', { loginId: 'L', success: true, error: null })` and answers `account/read` with a Go account; expects `onOutput` called once with the address plus `\n`, `openUrl` called once with the address, `done` resolving `logged_in` with the email, `stop` called once.
- `tests/codexAuthLogin.test.ts`: `success: false, error: 'access denied'`; `done` resolves `state: 'error'` with warning `access denied`; with `error: null` the warning is `The login did not finish.`
- `tests/codexAuthLogin.test.ts`: the fake answers `authUrl: 'https://evil.test/x'`; expects `openUrl` and `onOutput` never called, the fake to have received `account/login/cancel { loginId: 'L' }`, `done` resolving the warning `Codex gave an unexpected sign-in address.`
- `tests/codexAuthLogin.test.ts`: no completion, `loginTimeoutMs: 20`; expects `account/login/cancel` received and the warning `login timed out after 10 minutes`.
- `tests/codexAuthLogin.test.ts`: `cancel()` after the address arrived; expects `account/login/cancel { loginId: 'L' }` received, `stop` called, `done` resolving `cancelled: true` with `state: 'unknown'`. `kill()` in a second case: `stop` called, no `account/login/cancel` received, `cancelled: true`.
- `tests/codexAuthLogin.test.ts`: a login of account A is waiting; `startLogin(accountB, ...)`; expects `connect` called once in total and B's `done` resolving the warning `Another Codex login is running (Test-A). Finish or cancel it first.`; after A is cancelled, a new login of B calls `connect`.
- `tests/codexAuthLogin.test.ts`: the fake calls `end('exit 1')` while waiting; `done` resolves the warning `Codex stopped during the login: exit 1`. `submitCode('x')` throws `A Codex login takes no code.`
- `tests/codexAuthLogin.test.ts`: `logout(account)`: the fake receives `account/logout`, `stop` is called once; when the fake answers an error `boom`, `logout` rejects with `Codex logout failed: boom`.
- `tests/codexAuthLogin.test.ts`: `check(account)` called while a login of that account waits does not call `connect` again until the login is cancelled, then does.
- `tests/authServiceCodex.test.ts`: `createAuthService` with a Claude and a Codex account, a counting fake `cli` and a stub `codex`; after the start pass, `codex.check` was called once for the Codex account and `cli.run` only for the Claude one; after advancing fake timers by `interval`, `cli.run` ran again and `codex.check` did not.
- `tests/authServiceCodex.test.ts`: `service.login(<codex id>)` calls `codex.startLogin` and never `cli.start`; its output reaches `emitOutput`; a `logged_in` result is persisted through `persist`.
- `tests/authServiceCodex.test.ts`: `service.logout(<codex id>)` calls `codex.logout`, then persists `lastAuthState: 'needs_login'` and `lastAccountEmail: null`. Without `options.codex`, `login` rejects with `Codex is not available.`
- `tests/codexDevFake.test.ts`: `createCodexAuth({ connect: createDevFakeCodex({ loginMs: 5 }).connect, ... })`: `check` gives `needs_login`; `startLogin(...).done` gives `logged_in` with `test-codex@example.com` and plan `go`; `check` then gives `logged_in`; `logout`, then `check` gives `needs_login`.
- `tests/codexAccountGuards.test.ts`: a session manager built as in the existing session tests, `getAccount` returning a Codex account: `start(...)` rejects with `Codex sessions are not available yet.`, `startChat(...)` with `Codex chats are not available yet.`, and the fake SDK was never started.
- `tests/codexAccountGuards.test.ts`: `handoverTargets` and `chatHandoverTargets` with one logged-in Claude and one logged-in Codex account return only the Claude one.
- `tests/codexAccountGuards.test.ts`: `askUsageOnce` for a Codex account resolves `{ kind: 'failed' }` and the stub client was never called.
- `tests/codexAccountGuards.test.ts`: the account plugins service with a counting fake `cli`: `plugins(<codex account>)` rejects with `Plugins are not available for Codex accounts.` and `cli` was never called.
- `tests/codexAccountGuards.test.ts`: `archiveRoots({ CLAUNES_HOME: tmp }, () => [claude, codex])` holds the Claude account's root and none for the Codex account.
- `tests/codexAccountGuards.test.ts`: the files service with `home` = a temp folder holding `.codex/auth.json` and `.codex/config.toml`: opening either is refused with the service's refusal, and a file in a sibling folder still opens.

66b:

- `tests/accountsProviderView.test.ts`: `accountCards` is `['login','usage','folder','extensions','profiles','delete']` for a Claude account and `['login','folder','profiles','delete']` for a Codex one; `accountSubtitle` and `folderCard` return the texts of B11 for Codex and today's texts for Claude.
- `tests/accountsProviderView.test.ts`: `hiddenProfileFields('codex')` is the four names of B13.2, `hiddenProfileFields('claude')` is empty.
- `tests/accountsProviderView.test.ts`: `providerMoveNote('claude', 'codex', true)` is `Default model and mode were reset: this account uses Codex.`; `('codex', 'claude', true)` ends `uses Claude.`; same provider, or `editing: false`, gives `null`.
- `tests/accountsProviderView.test.ts`: `sessionOption` for a profile on a Codex account is `{ text: 'P · Test-Codex · Codex', disabled: true }`; on a logged-in Claude Max account `{ text: 'P · Test-Claude · Max', disabled: false }`; a Claude account that needs login keeps ` (needs login)` and `disabled: false`.
- `tests/accountsProviderView.test.ts`: `PROVIDER_CHOICES` is `Claude` then `Codex (ChatGPT)`; `accountOptionText` adds ` · Codex` only for Codex.
- `tests/accountsLabels.test.ts` (extended): `profileRowLabel` with a Codex account and a Go status is `Name · Label · Codex · Go`; the existing Claude expectations stay green.
- `tests/chatsModel.test.ts` (extended): `dialogAccounts` gives a Codex account `{ text: 'Test-Codex · Codex', disabled: true, needsLogin: false }` and a Claude account `disabled: false`; `preselectAccount` with a requested Codex account returns the first Claude account by label, and `null` when only Codex accounts exist.
- `tests/codexLoginModel.test.ts`: `codexLoginOutcome`: `cancelled: true` gives `{ phase: 'intro', message: 'Login cancelled.' }`; `logged_in` gives `confirm`; `state: 'error'` with a warning gives `failed` with that warning; with no warning, `The login did not finish.`
- `tests/codexLoginModel.test.ts`: `codexConfirmLine`: email and `W · Go` for a status with a workspace and plan `go`; `Email not reported` and `Go` for a null email and no workspace; an empty detail when neither exists.
- `tests/profilesProviderForm.test.ts`: the body `ProfileForm` sends for a profile on a Codex account, through the store of 66a (a temp `ProfileStore`): stored `defaultModel === null` and `defaultPermissionMode === 'default'`, and `chromeEnabled` kept as it was.

**Mutation (66a):** in `createCodexAuth().startLogin`, remove the `isCodexSignInUrl` check. The test "the fake answers `authUrl: 'https://evil.test/x'`" in `tests/codexAuthLogin.test.ts` must fail.

**Mutation (66b):** in `src/renderer/src/accounts/provider.ts`, make `sessionOption` return `disabled: false` for a Codex account. The `sessionOption` test in `tests/accountsProviderView.test.ts` must fail.

## Smoke

With `scripts/smoke.sh` on the part's ports, a scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`, and
`CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1 SMOKE_KEEP=1` on the launch command itself. Set `CLAUNES_HOME` on the
launch command: export does not carry over between Bash calls, and a launch without a safe home is refused. Stop only the smoke's own
pid. No Codex binary, browser, port 1455, `~/.codex`, `~/.claude`, real account, `/Applications` or the running app is touched.

66a (nothing is visible yet; drive main through the bridge with `node scripts/eval-window.mjs <port> '<expression>'`):

1. `window.claunesBridge.invoke('accounts:create', { label: 'Test-Codex', provider: 'codex' })`: the answer has `provider: 'codex'` and
   a `configDir` ending `/accounts/<id>/codex`; that folder exists in the scratch home and is empty.
2. `window.claunesBridge.invoke('accounts:status', '<id>')`: `state: 'needs_login'`.
3. `window.claunesBridge.invoke('accounts:login', '<id>')`: resolves after about 1.5 s with `state: 'logged_in'`, `email: 'test-codex@example.com'`, `subscriptionType: 'go'`.
4. Create a profile `Test-Codex-Profile` on it (`profiles:create`), then `sessions:start` with it: the call rejects with `Codex sessions are not available yet.`
5. `window.claunesBridge.invoke('accounts:logout', '<id>')`, then `accounts:status`: `needs_login`.
6. The log of the scratch home holds the `CLAUNES_FAKE_CODEX=1` line and no sign-in address. `ls` of the account's `codex` folder: still empty.

66b (in the window, read with `scripts/eval-window.mjs` and `document.body.innerText`):

1. Add account: the sheet shows `Type` with `Claude` selected; pick `Codex (ChatGPT)`, label `Test-Codex`, `Add account`. The sidebar's Accounts row reads `Test-Codex` with `Codex` and `needs login`.
2. Its screen shows the subtitle of B11.1 and the cards Login, Folder (`Codex folder`), Profiles, Delete; no Usage, no Plugins and MCP servers.
3. `Log in`: the intro texts of B10; `Open the sign-in page`: the waiting line and the address `https://auth.openai.com/oauth/authorize?fake=1` with `Copy`; then `Signed in as:` `test-codex@example.com` and `Go`; `That's right` closes it and the Login card shows the email and `Go`.
4. New profile on this account: the form shows no Export telemetry, Claude in Chrome, Default model or Default permission mode. Save `Test-Codex-Profile`; its sidebar row carries `Codex`.
5. Edit a `Test-Claude-Profile` (on a `Test-Claude` account): choosing `Test-Codex · Codex` in Account shows `Default model and mode were reset: this account uses Codex.`
6. New session: `Test-Codex-Profile · Test-Codex · Codex · Go` is listed and cannot be chosen, and `Codex sessions are not available yet.` is shown. New chat: `Test-Codex · Codex` is listed and cannot be chosen, and `Codex chats are not available yet.` is shown.
7. Start a second login from another Codex account `Test-Codex-2` while the first sheet waits (use `CLAUNES_FAKE_CODEX_LOGIN_MS=60000` for this run and call `accounts:login` for the first through the bridge): the sheet shows `Another Codex login is running (Test-Codex). Finish or cancel it first.`
8. Delete `Test-Codex-2`: the row is gone and `<scratch>/accounts/<id>` is no longer there.

### Manual steps for waldo

- M1 (after 66b has landed and the build is installed or opened as a new copy): Add account, `Codex (ChatGPT)`, label of your choice;
  close any ChatGPT app sign-in window; `Log in`, `Open the sign-in page`, sign in with the Go account; check that the sheet shows your
  email and `Go`, then `That's right`. Quit and reopen the app: the account is still logged in. Then `Log out` and check that
  `~/.claunes/accounts/<id>/codex/auth.json` is gone and that the ChatGPT app is still signed in. Tell the session what you saw; it is
  recorded in `docs/CODEX-FACTS.md`.

## Files

66a owns: `src/shared/provider.ts`, `src/main/codex/{auth,connection,devFakeCodex}.ts`,
`tests/{codexAuth,codexAuthLogin,codexDevFake,accountsProvider,authServiceCodex,codexAccountGuards}.test.ts`.
66a edits, one concern each:

- `src/shared/contracts.ts` (add only): `ACCOUNT_PROVIDERS`, `AccountProvider`, `Account.provider`, `NewAccount`.
- `src/main/platform/paths.ts`: the two entries of B1.3.
- `src/main/profiles/store.ts`: `createAccount` and `validateAccount` (B1.4, B1.5), `create` and `update` (B2).
- `src/main/profiles/accountsApi.ts`: `create` reads `provider` (B1.7).
- `src/main/profiles/delete.ts`: the Trash target (B8).
- `src/main/auth/service.ts`, `src/main/auth/monitor.ts`: B5.
- `src/main/index.ts`: B6.1.
- `src/main/sessions/manager.ts`: `accountFor` and `accountForChat` only (B7.1).
- `src/main/handover/targets.ts`, `src/main/usage/usageRun.ts`, `src/main/plugins/accountPlugins.ts`, `src/main/archive/copy/roots.ts`, `src/main/files/service.ts`: one rule each (B7.2 to B7.6).
- `docs/CODEX-FACTS.md`: a section `## Account shapes (generated types, 0.169.0)` with the rows of "Verified about Codex" above that are not yet in the file.

66b owns: `src/renderer/src/accounts/{provider.ts,codexLogin.ts,ProviderTag.tsx,CodexLoginSheet.tsx,provider.css}`,
`tests/{accountsProviderView,codexLoginModel,profilesProviderForm}.test.ts`. 66b edits, one concern each:
`accounts/AccountSheets.tsx` (B9.1, `LoginHost`), `accounts/AccountScreen.tsx` and `accounts/AccountCard.tsx` (B11), `accounts/labels.ts`
(B12.2), `profiles/ProfileForm.tsx` (B9.2, B13), `shell/Sidebar.tsx` (the two tags), `overview/NewSessionDialog.tsx` (B12.3),
`chats/model.ts` and `chats/NewChatDialog.tsx` (B12.4), and the two extended test files.

Shared one-line files: `docs/slices/STATUS.md` (own rows), `README.md` (a line under `## Codex`: Codex accounts can be added and logged
in; sessions follow), `docs/slices/README.md` (the row of this slice).

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the part's smoke passed; `README.md` and the `STATUS.md` row are updated; the
review by `claunes-reviewer` returned LAND; then land. 66b's report lists M1 for waldo.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; the Codex behaviour it needs is in `docs/CODEX-FACTS.md` or in "Verified about Codex" above.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `~/.codex`, a real account, `/Applications` or the running app.
