---
slice: 70
title: Copilot accounts and login
parts: 70a, 70b
depends: 69
owns.70a: src/main/copilot/{auth,connection,devFakeCopilot}.ts, tests/{copilotAuth,copilotAuthLogin,copilotDevFake,accountsProviderCopilot,authServiceCopilot,copilotAccountGuards}.test.ts
edits.70a: src/shared/contracts.ts, src/shared/provider.ts, src/main/platform/paths.ts, src/main/profiles/{store,accountsApi,delete}.ts, src/main/auth/service.ts, src/main/ipc/accounts.ts, src/main/index.ts, src/main/sessions/manager.ts, src/main/usage/usageRun.ts, src/main/plugins/accountPlugins.ts, src/main/archive/copy/roots.ts, src/main/files/service.ts, src/main/terminal/shellEnv.ts, src/main/overview/titles.ts, docs/COPILOT-FACTS.md
owns.70b: src/renderer/src/accounts/{CopilotLoginSheet.tsx,copilotLogin.ts}, tests/{accountsProviderCopilotView,copilotLoginModel}.test.ts
edits.70b: src/renderer/src/accounts/{provider.ts,ProviderTag.tsx,AccountSheets.tsx,AccountScreen.tsx,AccountCard.tsx,labels.ts,provider.css}, src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/chats/model.ts, src/renderer/src/sidebarActions/model.ts, tests/{accountsLabels,chatsModel,accountsProviderView,sidebarActions}.test.ts
---

# Slice 70: Copilot accounts and login

`now`, released by waldo 2026-11-15. Depends on: 69 (done, M1 done 2026-11-15). Decisions: 5, 16, 17, 18, 19, 38, 40, 61, 62, 63, 65, 80, 114, 116, 136, 626,
645, 646, 654-669 (the Codex accounts slice, the model), 704-724 (the Copilot series); 725-735 (P1-P11 below; P<n> is decision 724 + n). Owns: see the frontmatter.

Second spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 2), the counterpart of slice 66. Facts: `docs/COPILOT-FACTS.md`,
sections "Checked by the spec session itself", "Probe results, default mode" and "Probe results, live mode (1.0.112, waldo's GitHub
account, 2026-11-15)".

## Goal

waldo can add a GitHub Copilot account next to his Claude and Codex accounts, sign it in through the browser (or with a device code),
see which GitHub login it holds, log it out, attach profiles to it and delete it. The login lives in plain text in the account's own
Copilot home `~/.claunes/accounts/<id>/copilot`, written by Copilot itself; `~/.copilot`, `~/.config/gh` and the keychain are never used.

A Copilot account cannot run anything yet: a session or chat on it is refused with a clear text until the Sessions spec (roadmap row 3).

Out of scope, by name: Copilot sessions, chats, models, modes, approvals, MCP servers, skills, the `/` menu, usage and quota, the archive
of a Copilot home, links, handover, the Terminal tab's shell for a Copilot session, GitHub Enterprise and Entra logins, a token refresh
during a check.

## Verified against the code (2026-11-15, commit 2e7d04a)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `ACCOUNT_PROVIDERS = ['claude', 'codex']`; `Account.provider?`; `NewAccount = Pick<Account,'label'> & { provider? }` | `src/shared/contracts.ts:39-40`, `:52-53`, `:58` | B1.1 appends `'copilot'` |
| `AccountStatus` has `state`, `email`, `organization`, `subscriptionType`, `checkedAt`, `accountChanged`, `warnings`, `cancelled?` | `src/shared/contracts.ts:160-174` | B3.4 maps Copilot's answer into it (the GitHub login goes in `email`, P4) |
| `providerOf`, `isCodexAccount`, `CODEX_TAG`; `CODEX_SESSIONS_NOT_YET`/`CODEX_CHATS_NOT_YET` exist and are unused | `src/shared/provider.ts:4-16`; `grep -rn CODEX_SESSIONS_NOT_YET src tests` (only the definition) | B1.2 adds the Copilot helpers and texts beside them |
| Almost every provider branch is two-way: "Codex, else Claude". A `'copilot'` account falls into the Claude branch unless a branch is added. Explicit `=== 'claude'` only in `handover/targets.ts:12,29` | code map of the spec session (every hit of `isCodexAccount`/`providerOf` in `src`) | B7 adds a Copilot branch at every Claude path |
| `paths.accountCodexHome`, `codexCwd`, `copilotCacheHome`; no `accountCopilotHome` | `src/main/platform/paths.ts:17-23` | B1.3 |
| `createAccount`: `provider = input.provider ?? 'claude'` and `configDir` = Codex home for `codex`, else the Claude dir | `src/main/profiles/store.ts:87`, `:92` | B1.4 |
| `providerOfAccountId(accountId): 'claude' \| 'codex'`; `setCodexDefaults` (`:296-305`); `applyProviderMove` resets on a move to or from Codex (`:312-330`); `validateAccount` checks `ACCOUNT_PROVIDERS` (`:333`) | `src/main/profiles/store.ts:288-333` | B2 widens the union and extends the move rule |
| `parseProvider` accepts the literal pair `'claude' \| 'codex'` | `src/main/profiles/accountsApi.ts:32-37` | B1.6 |
| `deleteAccount` trashes `accounts/<id>` when `configDir` is `<own>/claude` or `<own>/codex` | `src/main/profiles/delete.ts:42` | B8 adds `<own>/copilot` |
| The auth service branches on `isCodexAccount` in the timer (`timed`, `:87`), the check (`:90`), the login (`:122`) and the logout (`:164`); `codexOf()` throws `Codex is not available.` without the option (`:68-71`) | `src/main/auth/service.ts:25-26`, `:68-71`, `:87-90`, `:110-135`, `:164-170` | B5 adds the same for Copilot, and the device-code login |
| `AuthService.login(accountId)`; one login per account (`logins` map); `cancelLogin`; `submitLoginCode` | `src/main/auth/service.ts:34-45`, `:110-160` | B5.3 adds an optional `method` to `login` |
| The accounts IPC group is `createAccountsApi({ auth, ... })`; `login`, `cancelLogin`, `submitLoginCode`, `logout` pass through to the auth service | `src/main/ipc/accounts.ts:14-27`; `src/main/profiles/accountsApi.ts:10`, `:52-55`; `src/shared/contracts.ts:584-590` | B5.4 adds `loginWithCode` |
| `LoginRun = { done, cancel(), kill(), submitCode(code) }`; `neutralStatus`, `errorStatus`; the Claude `accountChanged` rule | `src/main/auth/login.ts:31-40`; `src/main/auth/status.ts:43-58`, `:80` | B3, B4 return the same shapes |
| `createCodexAuth` (check dedupe per account, waits for a running login, one login in the app, `submitCode` throws) is the model | `src/main/codex/auth.ts:9-77` | `src/main/copilot/auth.ts` follows it |
| `index.ts` builds `connectCodex`, swaps it for `createDevFakeCodex()` under `CLAUNES_FAKE_CODEX=1`, and passes `codex: createCodexAuth(...)` to `startAuthService` | `src/main/index.ts:146-158` | B6 adds the Copilot counterpart; this is the first import of `src/main/copilot` in the app |
| `src/main/copilot/` exists (slice 69) and nothing in `src/main` imports it | `src/main/copilot/{runtime,args,env,client}.ts`; `grep -rn "copilot/" src/main --include=*.ts` (only inside the folder) | B3.1 builds on `createCopilotClient`, `buildCopilotEnv`, `stopCopilotClient`, `bundledCopilotRuntimePath` |
| `accountFor` and `accountForChat` have no provider check; `launch` throws for Codex; the model lists call `codexModelList` for Codex (`:663`, `:680`); the command probe returns `false` for Codex (`:753`) | `src/main/sessions/manager.ts:663`, `:680`, `:753`, `:1241-1256`, `:1300-1302` | B7.1, B7.2 |
| `askUsageOnce` fails for Codex; `envOf` of the plugins refuses Codex; `archiveRoots` skips Codex; `refusedRoots` holds `~/.codex`; titles return for Codex | `src/main/usage/usageRun.ts:37`; `src/main/plugins/accountPlugins.ts:160-162`; `src/main/archive/copy/roots.ts:30`; `src/main/files/service.ts:124-142`; `src/main/overview/titles.ts:167` | B7.3-B7.7 |
| `buildShellEnv` takes `provider`; `codex` gets the Codex env, anything else the Claude env with `configDir` | `src/main/terminal/shellEnv.ts:61-85` | B7.8: a Copilot account must never get a Claude env on its Copilot home |
| Renderer: `PROVIDER_CHOICES` (Claude, Codex (ChatGPT)), `accountCards`, `accountSubtitle`, `folderCard`, `accountOptionText`, `hiddenProfileFields`, `providerMoveNote`, `sessionOption`, `resetForProviderChange` | `src/renderer/src/accounts/provider.ts:9-105` | 70b adds the Copilot rows |
| `ProviderTag` renders the Codex tag; `profileRowLabel` inserts `Codex`; `dialogAccounts` lists Codex accounts enabled | `src/renderer/src/accounts/ProviderTag.tsx:7`; `labels.ts:21`; `src/renderer/src/chats/model.ts:53`, `:74` | B12 |
| `AddAccountSheet` radio group over `PROVIDER_CHOICES`, the hint for Codex; `LoginHost` picks `CodexLoginSheet` for Codex | `src/renderer/src/accounts/AccountSheets.tsx:18`, `:31`, `:49-57`, `:110` | B9, B10 |
| `AccountScreen` checks a Codex account whenever its screen opens; `AccountCard` hides an empty Organization row for Codex | `src/renderer/src/accounts/AccountScreen.tsx:164-167`; `AccountCard.tsx:50` | B11 |
| `ProfileForm`: provider of the form, hidden fields, move note, inline Add account with a type select, the Codex default fields | `src/renderer/src/profiles/ProfileForm.tsx:116-172`, `:243-279`, `:296-359` | B13 |
| The login sheet shows an address from `extractSignInUrl(output)` of `account:auth-output` texts (first `https://` URL) | `src/shared/loginUrl.ts`; `src/main/ipc/auth.ts:18` | B4.5 sends the address and the device code as output lines |

## Verified about Copilot (SDK 1.0.34, runtime 1.0.112)

| Fact | Source | Consequence |
|---|---|---|
| `getAuthStatus()` answers `{ isAuthenticated, authType?, host?, login?, statusMessage? }`; logged out: `isAuthenticated: false`; logged in on waldo's account: `authType 'user'`, `host 'https://github.com'`, a `login` | npm types; probe D-3, L-2 | B3.4 |
| Without a login, `getAuthStatus()` stays `false` even with a logged-in `gh` on PATH | probe D-3 (decisions 706, 724) | a check never picks up another login |
| A login runs on a session: `createSession`, then `session.rpc.accounts.login.begin({ kind: 'githubDotCom', method: 'web' \| 'device-code' })`, `.advance({ flowId, input? })`, `.cancel({ flowId })` | npm (`rpc.js` L2881-2895); probe L-1 | B4 |
| Web flow steps on waldo's account: `open-url` (host `github.com`), then `completed` with status `needs-plaintext-consent`; `advance` with input `allow` gives `completed/completed`; any other input gives `declined` and ends the flow | probe L-1, run 1 and run 2 | B4.6 answers `allow` (decision 706) |
| The device-code flow gives a `device-code` step with `userCode`, `verificationUri` (`https://github.com/login/device`), `expiresIn`, `interval`; the runtime polls inside one `advance` | npm types; probe run 1 | B4.8 |
| After the consent, `config.json` in the home holds the login (538 bytes); the keychain item `copilot-cli` is never created; a second home does not see it | probe L-2, L-5 | B4, B8 |
| `account.getAllUsers()` lists the users with a `selectionId`; `account.logout({ selectionId })` signs one out (`config.json` 538 -> 127 bytes, `isAuthenticated` false) | npm types; probe L-11 (run 2) | B4.11 |
| `account.logout({})` with no user stored rejects | probe run 1 | B4.11 skips the call when no user is stored |
| A `completed` step with `needs-account-selection` means credentials are saved and an account must be chosen | npm types (`AuthLoginResultStatus`) | B4.7 refuses it with a text (P11) |
| Starting a client, `getStatus()`, `stopCopilotClient()` takes well under a second and leaves no child | probe D-1, D-9 | B3: one short runtime per check |

## Behaviour

### B1. The provider value (70a)

1. `src/shared/contracts.ts` (add only): `ACCOUNT_PROVIDERS` becomes `['claude', 'codex', 'copilot'] as const`. The `Account.provider`
   comment gains: `For 'copilot', configDir is the account's COPILOT_HOME.` Nothing else changes in the type.
2. `src/shared/provider.ts`: `isCopilotAccount(account)` = `providerOf(account) === 'copilot'`; `COPILOT_TAG = 'Copilot'`;
   `COPILOT_SESSIONS_NOT_YET = 'Copilot sessions are not available yet.'`; `COPILOT_CHATS_NOT_YET = 'Copilot chats are not available yet.'`.
3. `src/main/platform/paths.ts`: `accountCopilotHome(accountId, env)` = `<claunesHome>/accounts/<accountId>/copilot`;
   `copilotCwd(env)` = `<claunesHome>/copilot-cwd` (the empty working folder of the short Copilot runtimes of B3 and B4).
4. `ProfileStore.createAccount`: `configDir` is `paths.accountCopilotHome(id, env)` for `copilot` (the `codex` and `claude` cases unchanged).
   The folder is created empty as today; Claunes writes nothing into it (decisions 62, 63).
5. `providerOfAccountId` returns `AccountProvider` (the union widens; same lookup).
6. `parseProvider` (`accountsApi.ts`) accepts every value of `ACCOUNT_PROVIDERS` (no literal pair); anything else throws
   `ProfileError('Unknown account type.')`. The provider is still fixed at creation.

### B2. A profile that moves to or from Copilot (70a, P3, decision 646)

In `applyProviderMove` (`store.ts:312-330`), with `was` and `now` the providers before and after:

1. `now === 'copilot'` and `was !== 'copilot'`: `defaultModel = null`, `defaultPermissionMode = 'default'`, and the Codex fields
   (`defaultCodexMode`, `defaultEffort`) are deleted.
2. `now === 'copilot'` and `was === 'copilot'`: `defaultModel` and `defaultPermissionMode` stay `null` / `'default'` whatever the update
   says (Copilot has no defaults yet; the Sessions spec adds them).
3. `was === 'copilot'` and `now === 'claude'`: as the existing move from Codex to Claude: `defaultModel = changes.defaultModel ?? null`,
   `defaultPermissionMode = changes.defaultPermissionMode ?? 'default'`.
4. `was === 'copilot'` and `now === 'codex'`: the existing move to Codex (`defaultModel = null`, `defaultEffort = null`,
   `defaultCodexMode = 'workspace'`).
5. Everything else (name, color, icon, shared items, MCP server names, `telemetryEnabled`, `chromeEnabled`) keeps its value. The Codex
   rules for `claude` <-> `codex` are unchanged.

### B3. The Copilot client of an account and the check (70a)

`src/main/copilot/connection.ts`:

1. `assertCopilotAccount(account, env)` throws `Refusing to run Copilot on "<label>": it is not a Copilot account` unless
   `isCopilotAccount(account)` and `account.configDir === paths.accountCopilotHome(account.id, env)`.
2. `openCopilotClient({ account, runtimePath, baseEnv, loginShellPath, version, env, Client })`: calls `assertCopilotAccount`; throws
   `The Copilot folder of this account is missing.` when `account.configDir` does not exist (never creates it); makes `paths.copilotCwd(env)`
   and `paths.copilotCacheHome(env)` with mode `0o700` (`recursive`); returns
   `createCopilotClient({ runtimePath, copilotHome: account.configDir, cwd: paths.copilotCwd(env), env: buildCopilotEnv({ base: baseEnv, copilotHome: account.configDir, cacheHome: paths.copilotCacheHome(env), loginShellPath }), version, Client })`.

`src/main/copilot/auth.ts`, `createCopilotAuth(deps).check(account)`:

3. One check per account at a time: a second call while one runs returns the same promise. While a login of that account runs (B4),
   the check first waits for it to end.
4. It opens a client (`deps.open(account)`), `start()`, then `getAuthStatus()` under `COPILOT_CHECK_TIMEOUT_MS` (30,000), and maps the
   answer with `copilotStatusOf(answer, account, now)`:

   | answer | `AccountStatus` |
   |---|---|
   | `isAuthenticated !== true` | `state: 'needs_login'`, `email`, `organization`, `subscriptionType` null, `accountChanged: false` |
   | `isAuthenticated`, `authType === 'user'`, `host` is `https://github.com` (or absent), `login` a non-empty string | `state: 'logged_in'`; `email` = `login`; `organization` null; `subscriptionType` null; `accountChanged` = `login` differs from a stored `lastAccountEmail` (both non-null) |
   | `isAuthenticated` with any other `authType` (`env`, `gh-cli`, `hmac`, `api-key`, `token`, absent) | `state: 'error'`, warning `Copilot used a login that is not this account's own (<authType or none>). Log out and sign in again.` |
   | `isAuthenticated`, `authType 'user'`, another `host` | `state: 'error'`, warning `This Copilot folder holds a login for <host>; only github.com is supported.` |
   | not an object | `state: 'error'`, warning `Copilot gave no usable account answer.` |

   `warnings` is `[]` in the first two rows; `checkedAt` is `now`. The answer's `statusMessage` is never shown or logged.
5. Failures never throw; they become `state: 'error'` with one warning: a timeout gives `Copilot did not answer within 30 seconds.`; a
   failed `deps.open` gives its message as it is; anything else gives `Copilot check failed: <message>` (last 300 characters).
6. In a `finally`: `stopCopilotClient(client)`. No runtime outlives its check.
7. Logging: `log('debug', 'auth', 'copilot getAuthStatus', { accountId })` and the resulting `state`. Never the login, the host message
   or an error's data. `config.json` is never read by Claunes.

### B4. Login and logout (70a, `src/main/copilot/auth.ts`)

`createCopilotAuth(deps).startLogin(account, onOutput, method = 'web')` returns a `LoginRun`:

1. One Copilot login at a time in the whole app (P2). When a login of another Copilot account runs, nothing is started: `done` resolves
   at once with `state: 'error'` and the warning `Another Copilot login is running (<label of that account>). Finish or cancel it first.`
2. Otherwise it opens a client (failure: `state: 'error'`, warning `could not start Copilot: <message>`), `start()`, and
   `createSession({ workingDirectory: paths.copilotCwd(env), onPermissionRequest: () => ({ kind: 'reject' }) })` (a session only to carry
   the login; it never gets a prompt).
3. `session.rpc.accounts.login.begin({ kind: 'githubDotCom', method })`, then it handles each step and calls `advance({ flowId })` for the
   next one, every call bounded by what is left of `COPILOT_LOGIN_TIMEOUT_MS` (600,000):
4. `open-url`: the `url` must pass `isCopilotSignInUrl`: `new URL()` parses it, protocol `https:`, hostname exactly `github.com`.
   Otherwise the flow is cancelled (B4.10) and `done` resolves `state: 'error'`, warning `Copilot gave an unexpected sign-in address.`;
   nothing is opened.
5. A valid `open-url`: `onOutput(url + '\n')`, then `deps.openUrl(url)` (a failure is logged at `warn`, without the address, and the login
   goes on: the address is on the sheet).
6. `completed` with status `needs-plaintext-consent`: `advance({ flowId, input: 'allow' })` once (decision 706). Status `completed`:
   `getAuthStatus()` and `copilotStatusOf(...)`; when that is not `logged_in`, `state: 'error'`, warning
   `The login finished, but Copilot reports no account.` Status `declined`: `state: 'error'`, warning
   `Copilot did not store the login.`
7. `completed` with status `needs-account-selection` (P11): the flow is cancelled, then `logout` of B4.11 runs on the same client, and
   `done` resolves `state: 'error'`, warning `Copilot asks to pick an account, which Claunes does not support yet. Log out of the other
   GitHub account in your browser and try again.`
8. `device-code` (only with `method: 'device-code'`, P5): `verificationUri` must be exactly `https://github.com/login/device`, else as B4.4
   with the same warning. A valid step: `onOutput('Device code: <userCode>\n' + verificationUri + '\n')`, then `deps.openUrl(verificationUri)`,
   then `advance` (the runtime polls; the call ends when the code was entered or expired).
9. `error` step: the flow is cancelled; `state: 'error'`, warning = its `message` (last 300 characters) or `The login did not finish.`;
   any other step kind (`awaiting`): `advance` again; `input-required` or `needs-interaction`: cancelled, warning
   `Copilot asked for something Claunes does not support (<kind>).`; out of time: cancelled, warning `login timed out after 10 minutes`;
   the client closes first: `state: 'error'`, warning `Copilot stopped during the login.`
10. Cancelling a flow at Copilot: `login.cancel({ flowId })` with `COPILOT_CANCEL_TIMEOUT_MS` (3,000); its answer and errors are ignored.
    `cancel()` of the `LoginRun`: B4.10 when a flow id is known, then the client is stopped; `done` resolves
    `{ ...neutralStatus(...), cancelled: true }`. `kill()` stops the client at once without B4.10. Both do nothing once the login ended.
    `submitCode()` always throws `A Copilot login takes no code.`
11. `createCopilotAuth(deps).logout(account)`: open a client, `start()`, `account.getAllUsers()`, then `account.logout({ selectionId })` for
    each user with a non-empty `selectionId`; no user: no call. A failure throws `Copilot logout failed: <message>` (last 300 characters).
    In a `finally`, `stopCopilotClient`.
12. In a `finally` of every login: `stopCopilotClient(client)` and the slot of B4.1 is freed. Logging: `login started` (with the method),
    `login finished` with the `state`, `login cancelled`, each with `{ accountId }` only; never an address or a code.

### B5. The auth service (70a)

1. `AuthServiceOptions.copilot?: CopilotAuth`. In `createAuthService`, for `isCopilotAccount(account)`, exactly as for Codex: the check
   calls `copilot.check`, the login calls `copilot.startLogin(account, emit, method)`, the logout calls `copilot.logout` and then records
   `needs_login` as today. Without `options.copilot`, these throw `Copilot is not available.` The Claude environment is never built for it.
2. `timed` (`service.ts:87`) becomes `(account) => providerOf(account) === 'claude'`: neither Codex nor Copilot is checked on the timer
   (P1, decision 654). The start pass still checks every live account.
3. `AuthService.login(accountId, options?: { method?: 'web' | 'device-code' })`. `method` is passed only to a Copilot login; for any other
   account `method: 'device-code'` rejects with `Only a Copilot login takes a device code.` When a Copilot login of that account runs with
   another method, `login` first cancels it (as `cancelLogin`) and waits for its promise, then starts the new one; the cancelled call
   resolves `cancelled: true` as today.
4. `src/shared/contracts.ts` (add only), `accounts`: `loginWithCode(id: AccountId): Promise<AccountStatus>` with the comment
   `Copilot only: cancels a running browser login of this account and starts the device-code login; the code arrives as account:auth-output.`
   `createAccountsApi` adds `loginWithCode: async (id) => deps.auth().login(parseId(id), { method: 'device-code' })` and its `auth` pick
   is unchanged (it already holds `login`).

### B6. Wiring and the smoke fake (70a)

1. `src/main/index.ts`, beside the Codex block: `let openCopilot = (account) => openCopilotClient({ account, runtimePath: bundledCopilotRuntimePath(), baseEnv: process.env, loginShellPath: loginShellPathNow(), version: app.getVersion() })`,
   `let openCopilotUrl = (url) => shell.openExternal(url)`. With `CLAUNES_FAKE_COPILOT=1`: `openCopilot` comes from `createDevFakeCopilot().open`
   (imported only then), `openCopilotUrl` does nothing, and
   `log('warn', 'auth', 'CLAUNES_FAKE_COPILOT=1: Copilot login and checks use a built-in fake, no runtime, no browser and no port')`.
   `startAuthService` gets `copilot: createCopilotAuth({ open: openCopilot, openUrl: openCopilotUrl, env: process.env })`.
2. `src/main/copilot/devFakeCopilot.ts`, `createDevFakeCopilot({ loginMs = Number(process.env.CLAUNES_FAKE_COPILOT_LOGIN_MS ?? 1500) })`:
   `open(account)` returns an object with the client methods B3 and B4 use (`start`, `stop`, `forceStop`, `getAuthStatus`, `createSession`,
   `rpc.account.getAllUsers`, `rpc.account.logout`) and no process:
   - `getAuthStatus` answers `{ isAuthenticated: false }` until that account logged in, then `{ isAuthenticated: true, authType: 'user', host: 'https://github.com', login: 'test-copilot' }`;
   - the session's `login.begin` answers `{ flowId: 'fake-flow', step: { kind: 'open-url', url: 'https://github.com/login/oauth/authorize?fake=1' } }`
     for `web` and `{ flowId: 'fake-flow', step: { kind: 'device-code', userCode: 'FAKE-0000', verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 5 } }`
     for `device-code`; the first `advance` waits `loginMs` and answers `completed` / `needs-plaintext-consent`; `advance` with
     `input: 'allow'` answers `completed` / `completed` and marks the account logged in; `cancel` stops the timer;
   - `getAllUsers` answers `[{ selectionId: 'fake-user' }]` while logged in, else `[]`; `logout` marks it logged out.
   The logged-in set lives in memory for the life of the app; it writes no file.

### B7. What a Copilot account must never start (70a, P10)

1. `manager.ts`: `accountFor` throws `new Error(COPILOT_SESSIONS_NOT_YET)` and `accountForChat` throws `new Error(COPILOT_CHATS_NOT_YET)` for a
   live Copilot account, after the "no longer exists" check and before `assertNotSourceDir`. So start, chat start, resume, handover and
   `launch` refuse. `launch` also gets `if (isCopilotAccount(account)) throw new Error('Copilot sessions do not run through Claude Code.')`
   beside the Codex line, as a second guard.
2. `manager.ts`: `chatModels` and `modelsFor` return `{ models: [], source: 'fallback', note: 'Copilot models come with Copilot sessions.' }`
   for a Copilot account and never start a process; the command probe (`:753`) returns `false` for a Copilot account.
3. `usageRun.ts`, `askUsageOnce`: a Copilot account takes the `failed` branch before anything starts.
4. `accountPlugins.ts`, `envOf`: throws `ProfileError('Plugins are not available for Copilot accounts.')`.
5. `archive/copy/roots.ts`: Copilot accounts are left out of the roots (the History spec adds them).
6. `files/service.ts`, `refusedRoots()`: `join(home, '.copilot')` and `join(home, '.config', 'gh')` are added (P9). Every Copilot home is
   already refused through `<claunesHome>/accounts`.
7. `overview/titles.ts`: returns at once for a Copilot account, beside the Codex line.
8. `terminal/shellEnv.ts`: `provider === 'copilot'` throws `Terminals for Copilot accounts come with Copilot sessions.` before any env is
   built, so a Copilot home never becomes a `CLAUDE_CONFIG_DIR`.
9. `handover/targets.ts` already keeps only `claude` accounts (`:12`, `:29`); no change, covered by a test.

### B8. Deleting a Copilot account (70a, decision 661)

`deleteAccount`: the Trash target is `accounts/<id>` also when `configDir` is `join(ownFolder, 'copilot')`. One move; no sign-out, no
runtime. The refusals (attached profiles, running sessions, a folder outside the Claunes home) are unchanged.

### B9. Adding an account (70b, P1)

1. `PROVIDER_CHOICES` gets a third entry `{ value: 'copilot', text: 'GitHub Copilot' }` (order: Claude, Codex (ChatGPT), GitHub Copilot).
2. `COPILOT_TYPE_HINT = 'A GitHub login for Copilot. It gets its own folder; your own Copilot CLI and gh login are not touched.'`, shown
   under the radio group while `GitHub Copilot` is selected (the Codex hint keeps its place for Codex).
3. The profile form's inline `Add account…` type select offers the same three entries.

### B10. The Copilot login sheet (70b, P5, P8)

`LoginHost` renders `CopilotLoginSheet` for a Copilot account. Title `Log in to <label>`, `wide`. Phases:

| Phase | Shows | Buttons |
|---|---|---|
| `intro` | `The browser decides which GitHub account is used. **Sign out of github.com in your browser, or use a private window,** if the wrong account is signed in there.` then muted `Only one Copilot login runs at a time.` After a cancel: muted `Login cancelled.` above them | `Cancel`, `Use a code instead`, `Open the sign-in page` (primary) |
| `running` (browser) | `Waiting for the sign-in to finish in your browser…`; once an address arrived, the address row of the Codex sheet (`Sign-in address, to open in another browser:`, `<code aria-label="Sign-in address">`, `Copy` / `Copied`) | `Use a code instead`, `Cancel` (`Cancelling…` while it runs) |
| `running` (code) | `Enter this code at github.com/login/device:` then the code in `<code aria-label="Device code" className="device-code">` with `Copy` / `Copied`, and the link button `Open github.com/login/device`; muted `Waiting for GitHub…` | `Cancel` |
| `confirm` | `Signed in as:` and `@<login>` in `<strong>`, muted `github.com`, the banner `This is a different login than this account used before.` when `accountChanged`, then muted `Is that the login you meant for <label>?` | `Wrong account, log out`, `That's right` (primary) |
| `failed` | the message in `<p className="form-error" role="alert">` | `Close`, `Use a code instead`, `Try again` (primary) |
| `signed_out` | `Logged out of that account.` and the two intro texts | as `intro` |

1. `Open the sign-in page` and `Try again` call `api.accounts.login(id)`; `Use a code instead` calls `api.accounts.loginWithCode(id)` (main
   cancels a running browser login first). The browser address is `extractSignInUrl(output)`; the code is `deviceCodeOf(output)` from
   `copilotLogin.ts`: the text after the last `Device code: ` up to the line end, matched by `/^[A-Z0-9]{4}-[A-Z0-9]{4}$/`, else `null`.
2. `copilotLoginOutcome(result)`: `cancelled` -> `intro` with `Login cancelled.` (unless a code login replaced it: the sheet ignores the
   cancelled result of the call it replaced itself); `logged_in` -> `confirm`; else `failed` with `warnings[0] ?? 'The login did not finish.'`.
3. `Cancel` calls `api.accounts.cancelLogin`; closing the sheet while a login runs cancels it. `That's right` acknowledges a pending account
   change and closes; `Wrong account, log out` calls `api.accounts.logout` and goes to `signed_out`.

### B11. The account screen of a Copilot account (70b, P6, P7)

1. Subtitle `Account · one GitHub login for Copilot, shared by the profiles that use it`; the tag `Copilot` after the label in the `<h1>`.
2. Cards: Login, Folder, Profiles, Delete (`accountCards`). Folder card: label `Copilot folder`, note
   `Holds the login and the history Copilot writes. Claunes writes nothing into it.`
3. Opening the screen of a Copilot account always asks for a check (as Codex, `AccountScreen.tsx:164-167`).
4. `AccountCard` for a Copilot account: the signed-in line shows `@<login>` (P4); no Organization row, no Subscription row.

### B12. The tag and the two dialogs (70b, P6)

1. `ProviderTag` renders `<span className="muted small provider-tag">Copilot</span>` for a Copilot account (sidebar Accounts and Profiles
   rows, account `<h1>`), the Codex tag for Codex, nothing for Claude.
2. `profileRowLabel`: `Copilot` after the account label for a Copilot account (`Name · Label · Copilot`); `accountOptionText`:
   `<label> · Copilot`.
3. New session dialog (`sessionOption`): a profile on a Copilot account is `{ text: '<name> · <label> · Copilot', disabled: true }`; when
   at least one option is disabled for that reason, `Copilot sessions are not available yet.` stands under the Profile select as
   `<p className="muted small">`. Disabled profiles are never preselected or remembered.
4. New chat dialog (`dialogAccounts`, `preselectAccount`): a Copilot account is `{ text: '<label> · Copilot', disabled: true, needsLogin: false }`;
   `preselectAccount` skips it; when one is shown, `Copilot chats are not available yet.` stands under the Account select. Codex and Claude rows unchanged.

### B13. The profile form on a Copilot account (70b, P3, P6)

1. `hiddenProfileFields('copilot')` = `['telemetryEnabled', 'chromeEnabled', 'defaultModel', 'defaultPermissionMode']`; the Codex default
   fields are not shown either. Name, color, icon, Account, Shared from ~/.claude and the MCP checklist stay.
2. `providerMoveNote` names `Copilot` for a move to Copilot (`Default model and mode were reset: this account uses Copilot.`);
   `resetForProviderChange` treats `copilot` like a third provider (any change of provider resets).
3. `profileSaveBody` on a Copilot account sends `defaultModel: null`, `defaultPermissionMode: 'default'`, no Codex fields.

## Interfaces

```ts
// src/shared/contracts.ts (add only)
export const ACCOUNT_PROVIDERS = ['claude', 'codex', 'copilot'] as const
// in the accounts api:
loginWithCode(id: AccountId): Promise<AccountStatus>

// src/shared/provider.ts
export function isCopilotAccount(account: Pick<Account, 'provider'> | null | undefined): boolean
export const COPILOT_TAG = 'Copilot'
export const COPILOT_SESSIONS_NOT_YET = 'Copilot sessions are not available yet.'
export const COPILOT_CHATS_NOT_YET = 'Copilot chats are not available yet.'

// src/main/platform/paths.ts
accountCopilotHome: (accountId: string, env?: NodeJS.ProcessEnv) => string
copilotCwd: (env?: NodeJS.ProcessEnv) => string

// src/main/copilot/connection.ts
export type CopilotAccountClient = Pick<CopilotClient, 'start' | 'stop' | 'forceStop' | 'getAuthStatus' | 'createSession' | 'rpc'>
export function assertCopilotAccount(account: Account, env?: NodeJS.ProcessEnv): void
export function openCopilotClient(input: { account: Account; runtimePath: string; baseEnv: NodeJS.ProcessEnv; loginShellPath?: string; version: string; env?: NodeJS.ProcessEnv; Client?: CopilotClientInput['Client'] }): CopilotAccountClient

// src/main/copilot/auth.ts
export const COPILOT_CHECK_TIMEOUT_MS = 30_000
export const COPILOT_LOGIN_TIMEOUT_MS = 10 * 60_000
export const COPILOT_CANCEL_TIMEOUT_MS = 3_000
export type CopilotLoginMethod = 'web' | 'device-code'
export interface CopilotAuthDeps {
  open: (account: Account) => CopilotAccountClient
  openUrl: (url: string) => void | Promise<void>
  env?: NodeJS.ProcessEnv
  now?: () => Date
  log?: typeof import('../platform/log').log
  loginTimeoutMs?: number
  checkTimeoutMs?: number
}
export interface CopilotAuth {
  check(account: Account): Promise<AccountStatus>
  startLogin(account: Account, onOutput: (text: string) => void, method?: CopilotLoginMethod): LoginRun
  logout(account: Account): Promise<void>
}
export function createCopilotAuth(deps: CopilotAuthDeps): CopilotAuth
export function copilotStatusOf(answer: unknown, account: Pick<Account, 'lastAccountEmail'>, now: Date): AccountStatus
export function isCopilotSignInUrl(value: unknown): value is string

// src/main/copilot/devFakeCopilot.ts
export function createDevFakeCopilot(options?: { loginMs?: number }): { open(account: Account): CopilotAccountClient }

// src/main/auth/service.ts
AuthServiceOptions.copilot?: CopilotAuth
AuthService.login(accountId: AccountId, options?: { method?: 'web' | 'device-code' }): Promise<AccountStatus>

// src/renderer/src/accounts/copilotLogin.ts
export type CopilotLoginPhase = 'intro' | 'running' | 'confirm' | 'failed' | 'signed_out'
export function copilotLoginOutcome(result: AccountStatus): { phase: CopilotLoginPhase; message: string | null }
export function deviceCodeOf(output: string): string | null
export function copilotConfirmLine(status: AccountStatus): { login: string; detail: string }   // '@waldo', 'github.com'
```

## Decisions

Already numbered and followed: 5, 16, 17, 18 (narrowed by P1), 19 and 661 (delete to the Trash), 38, 40 (account-changed warning, on the
GitHub login, P4), 61, 62, 63, 65, 80, 114, 116, 136 (locked locations), 626 and 645 (same list, provider choice, muted tag), 646 (a profile
may move between providers), 654-669 (Codex accounts, the model), 705 (the SDK), 706 (plain text in the own home, consent `allow`), 710 (browser
login, device code as the alternative), 716 (`~/.copilot` never touched), 723, 724.

Chosen by waldo on 2026-11-15 in this spec session:

| P | Topic | waldo's answer |
|---|---|---|
| P1 | Naming | Add account offers `GitHub Copilot`; the muted tag is `Copilot`; the internal value `copilot`. |
| P2 | Two Copilot logins at once | One at a time: `Another Copilot login is running (<label>). Finish or cancel it first.` |
| P3 | Moving a profile to or from Copilot | Same as Codex (decision 646): default model and mode reset with the note `... this account uses Copilot.`; everything else stays. |
| P4 | Who is signed in | The GitHub login (`@waldo`) where Claude shows an email; the login-changed warning compares the GitHub login. No plan or subscription line until the usage spec. |
| P5 | Device code | A `Use a code instead` button on the sheet (while waiting and after a failure); it cancels the browser flow and shows the code, Copy and `Open github.com/login/device`. |
| P6 | Before Copilot sessions exist | Listed but disabled with `Copilot sessions are not available yet.` / `Copilot chats are not available yet.`; main refuses with the same texts; the profile form hides Default model, Default permission mode, Export telemetry and Claude in Chrome. |
| P7 | Cards of the account screen | Login, Folder, Profiles, Delete. |
| P8 | When a login is checked | On demand, like Codex: app start, after login or logout, when the screen opens, Check now, and a session's login error. No timer. |
| P9 | Locked locations | `~/.copilot` and `~/.config/gh` are refused in the file panel. |
| P10 | Parts | Two, in order: 70a main process, 70b the window. |
| P11 | Details proposed by the spec session, accepted | A check is one short runtime asking `getAuthStatus` (30 s, never reading `config.json`); a login that is not the account's own (`authType` other than `user`) or not on github.com is an error, never `logged_in`; only an `https://github.com` sign-in address and exactly `https://github.com/login/device` are opened; the consent is answered `allow`; `needs-account-selection` fails with a text and signs out; logout signs out every user of the folder; every Claude path refuses or skips a Copilot account (B7); delete moves the folder to the Trash; `CLAUNES_FAKE_COPILOT=1` with login `test-copilot`; the first build importing the SDK is smoke-tested as a packaged copy; every literal text of B3-B13. |

## Tests (Red first)

All on temp folders (`CLAUNES_HOME` set to one) and fakes (`tests/fakes/fakeCopilot.ts` of slice 69, extended in the test files by plain
objects for `createSession`/`rpc`); no runtime, no browser, no port.

70a:

- `tests/accountsProviderCopilot.test.ts`: a `ProfileStore` on a temp file; `createAccount({ label: 'Test-Copilot', provider: 'copilot' })`; `provider === 'copilot'`, `configDir` ends `/accounts/<id>/copilot`, the folder exists and is empty.
- `tests/accountsProviderCopilot.test.ts`: `createAccountsApi(...).create({ label: 'Test-X', provider: 'copilot' })` works; `provider: 'gh'` rejects `Unknown account type.`; `update(id, { label: 'Y', provider: 'claude' })` leaves `copilot`.
- `tests/accountsProviderCopilot.test.ts`: a Claude profile with `defaultModel: 'opus'`, `defaultPermissionMode: 'plan'`; moved to a Copilot account: `null` / `'default'`, name, color, `mcpServerNames`, `chromeEnabled` unchanged; a Codex profile moved to Copilot loses `defaultCodexMode` and `defaultEffort`.
- `tests/accountsProviderCopilot.test.ts`: on a Copilot account, `update(id, { defaultModel: 'opus' })` keeps `null`; moved to Claude with `defaultModel: 'opus'` gives `'opus'` and `'default'`; moved to Codex gives mode `workspace`.
- `tests/accountsProviderCopilot.test.ts`: `deleteAccount` of a Copilot account with a stub `trash`: exactly one call with `<home>/accounts/<id>`.
- `tests/copilotAuth.test.ts`: `copilotStatusOf` for each row of B3.4 (not authenticated; user + github.com + login `waldo`; user + no host; `gh-cli`; `env`; user + `https://example.ghe.com`; a string), and `accountChanged` true only when a stored `lastAccountEmail` differs from the login.
- `tests/copilotAuth.test.ts`: `check` with an `open` returning a fake client answering a logged-in user: `logged_in`, `start` then `getAuthStatus` called, `stop` called once; with `getAuthStatus` never answering and `checkTimeoutMs: 20`: `state: 'error'`, warning `Copilot did not answer within 30 seconds.`, `stop` called.
- `tests/copilotAuth.test.ts`: `open` throwing `The Copilot folder of this account is missing.` gives that warning; two `check` calls before the answer give one `open` and the same promise.
- `tests/copilotAuth.test.ts`: `isCopilotSignInUrl`: true for `https://github.com/login/oauth/authorize?x=1`; false for `http://github.com/x`, `https://github.com.evil.test/x`, `https://evil.test/?u=github.com`, `https://gist.github.com/x`, `file:///x`, `''`, `7`.
- `tests/copilotAuth.test.ts`: `assertCopilotAccount` throws for a Codex account and for a Copilot account whose `configDir` is `<home>/accounts/<id>/claude`; `openCopilotClient` with the fake `Client` passes `copilotHome = configDir`, `cwd = <home>/copilot-cwd`, an env without any `CLAUDE_` key; with the folder removed it throws the missing-folder text and constructs nothing.
- `tests/copilotAuthLogin.test.ts`: web flow: `begin` answers `open-url` with a github.com address, `advance` answers `completed/needs-plaintext-consent`, `advance({ input: 'allow' })` answers `completed/completed`, `getAuthStatus` a user: `onOutput` once with the address plus `\n`, `openUrl` once, `done` `logged_in` with `email: 'waldo'`, the advance inputs were exactly `[undefined, 'allow']`, `stop` once.
- `tests/copilotAuthLogin.test.ts`: `declined` after `allow` gives `Copilot did not store the login.`; `needs-account-selection` gives the P11 text, `login.cancel` and `account.logout` called.
- `tests/copilotAuthLogin.test.ts`: `open-url` to `https://evil.test/x`: `openUrl` and `onOutput` never called, `login.cancel({ flowId })` called, warning `Copilot gave an unexpected sign-in address.`; a `device-code` step with `verificationUri: 'https://evil.test/device'` gives the same.
- `tests/copilotAuthLogin.test.ts`: device code: `startLogin(account, onOutput, 'device-code')`, `begin` called with `method: 'device-code'`, `onOutput` gets `Device code: ABCD-1234\nhttps://github.com/login/device\n`, then the consent and success as above.
- `tests/copilotAuthLogin.test.ts`: `loginTimeoutMs: 20` with an `advance` that never answers: `login.cancel` called and warning `login timed out after 10 minutes`; an `input-required` step gives `Copilot asked for something Claunes does not support (input-required).`
- `tests/copilotAuthLogin.test.ts`: `cancel()` after the address: `login.cancel` called, `stop` called, `done` `cancelled: true`; `kill()`: `stop`, no `login.cancel`; `submitCode('x')` throws `A Copilot login takes no code.`
- `tests/copilotAuthLogin.test.ts`: a login of A waits; `startLogin(B, ...)` resolves at once with `Another Copilot login is running (Test-A). Finish or cancel it first.` and `open` was called once.
- `tests/copilotAuthLogin.test.ts`: `logout`: `getAllUsers` answering two users gives two `logout` calls with their `selectionId`s; an empty list gives none; a rejecting `logout` throws `Copilot logout failed: boom`; `stop` called in each case.
- `tests/authServiceCopilot.test.ts`: a Claude, a Codex and a Copilot account, a counting `cli` and stub `codex`/`copilot`: the start pass checks each once through its own provider; after the timer interval only `cli` ran again.
- `tests/authServiceCopilot.test.ts`: `login(<copilot id>)` calls `copilot.startLogin(..., 'web')`; `login(<copilot id>, { method: 'device-code' })` while the web login runs cancels it (its promise resolves `cancelled: true`) and starts `'device-code'`; `login(<claude id>, { method: 'device-code' })` rejects `Only a Copilot login takes a device code.`; without `options.copilot` a Copilot login rejects `Copilot is not available.`
- `tests/authServiceCopilot.test.ts`: `createAccountsApi(...).loginWithCode(id)` calls `auth.login(id, { method: 'device-code' })`.
- `tests/copilotDevFake.test.ts`: `createCopilotAuth({ open: createDevFakeCopilot({ loginMs: 5 }).open, ... })`: `check` `needs_login`; web login `logged_in` as `test-copilot`; device-code login output holds `Device code: FAKE-0000`; `logout`, then `check` `needs_login`.
- `tests/copilotAccountGuards.test.ts`: the session manager with a Copilot account: `start` rejects `Copilot sessions are not available yet.`, `startChat` `Copilot chats are not available yet.`, the fake SDK never started; `chatModels` answers the note `Copilot models come with Copilot sessions.` and nothing started.
- `tests/copilotAccountGuards.test.ts`: `handoverTargets` with logged-in Claude and Copilot accounts returns only Claude; `askUsageOnce` for Copilot is `failed`; plugins refuse with `Plugins are not available for Copilot accounts.`; `archiveRoots` has no Copilot root.
- `tests/copilotAccountGuards.test.ts`: the files service with a temp home holding `.copilot/config.json` and `.config/gh/hosts.yml`: both refused, a sibling file opens; `buildShellEnv({ provider: 'copilot', ... })` throws `Terminals for Copilot accounts come with Copilot sessions.`

70b:

- `tests/accountsProviderCopilotView.test.ts`: `PROVIDER_CHOICES` is Claude, Codex (ChatGPT), GitHub Copilot; `accountCards` for Copilot is `['login','folder','profiles','delete']`; `accountSubtitle` and `folderCard` give the texts of B11.
- `tests/accountsProviderCopilotView.test.ts`: `hiddenProfileFields('copilot')` is the four names of B13.1; `providerMoveNote('claude','copilot',true)` ends `uses Copilot.`; `resetForProviderChange('codex','copilot', ...)` resets model, mode and the Codex defaults; `profileSaveBody` on Copilot sends `defaultModel: null`, `defaultPermissionMode: 'default'`, no Codex keys.
- `tests/accountsProviderCopilotView.test.ts`: `sessionOption` for a Copilot profile is `{ text: 'P · Test-Copilot · Copilot', disabled: true }`; `accountOptionText` gives `Test-Copilot · Copilot`.
- `tests/copilotLoginModel.test.ts`: `copilotLoginOutcome`: cancelled -> `intro` `Login cancelled.`; `logged_in` -> `confirm`; error with a warning -> `failed` with it; none -> `The login did not finish.`
- `tests/copilotLoginModel.test.ts`: `deviceCodeOf('Device code: ABCD-1234\nhttps://github.com/login/device\n')` is `ABCD-1234`; two codes give the last; `Device code: abc` and no code give `null`; `copilotConfirmLine` gives `@waldo` and `github.com`.
- `tests/accountsLabels.test.ts` (extended): `profileRowLabel` with a Copilot account is `Name · Label · Copilot`; Codex and Claude unchanged.
- `tests/chatsModel.test.ts` (extended): `dialogAccounts` gives a Copilot account `{ text: 'Test-Copilot · Copilot', disabled: true, needsLogin: false }`; `preselectAccount` with a requested Copilot account returns the first enabled account by label, `null` when only Copilot accounts exist.
- `tests/accountsProviderView.test.ts` (existing): stays green except `PROVIDER_CHOICES`, which now has three entries (the coder updates that one expectation).

**Mutation (70a):** in `copilotStatusOf`, accept any `authType` as `logged_in`. The test "`copilotStatusOf` for each row of B3.4" (the
`gh-cli` and `env` rows) must fail.

**Mutation (70b):** make `sessionOption` return `disabled: false` for a Copilot profile. The `sessionOption` test in
`tests/accountsProviderCopilotView.test.ts` must fail.

## Smoke

`scripts/smoke.sh` on the part's ports, scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`, and
`CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1 CLAUNES_FAKE_COPILOT=1 SMOKE_KEEP=1` on the launch command itself. No
runtime, browser, `~/.copilot`, `~/.config/gh`, keychain, real account, `/Applications` or the running app is touched.

70a:

0. The packaged copy starts with the SDK in its main bundle (decision of the 69a review, P11): `scripts/build-app-copy.sh --adhoc`, then
   `scripts/smoke.sh` with `SMOKE_APP=<that copy>` and the flags above: the window comes up with the TEST COPY banner. `grep -c copilot-sdk`
   on `out/main/index.js` is at least 1.
1. Through `node scripts/eval-window.mjs <port> '<expr>'`: `accounts:create { label: 'Test-Copilot', provider: 'copilot' }` gives
   `configDir` ending `/accounts/<id>/copilot`, an empty folder.
2. `accounts:status <id>`: `needs_login`. `accounts:login <id>`: after about 1.5 s `logged_in`, `email: 'test-copilot'`.
3. A profile `Test-Copilot-Profile` on it; `sessions:start` rejects `Copilot sessions are not available yet.`
4. `accounts:logout`, then `accounts:status`: `needs_login`. `accounts:loginWithCode <id>`: `logged_in` again; the log holds the
   `CLAUNES_FAKE_COPILOT=1` line and no address or code.

70b (window, `document.body.innerText`):

1. Add account offers `Claude`, `Codex (ChatGPT)`, `GitHub Copilot`; pick GitHub Copilot, label `Test-Copilot`: the hint of B9.2 shows; the
   sidebar row reads `Test-Copilot`, `Copilot`, `needs login`.
2. Its screen: subtitle of B11.1, cards Login, Folder (`Copilot folder`), Profiles, Delete.
3. `Log in`: intro texts and three buttons; `Open the sign-in page` shows the fake address with Copy; then `Signed in as:` `@test-copilot`,
   `github.com`; `That's right`. Log out, `Log in`, `Use a code instead`: `FAKE-0000` with Copy and `Open github.com/login/device`; it ends
   in `confirm`.
4. A profile on it: no Export telemetry, Claude in Chrome, Default model, Default permission mode; its row carries `Copilot`. Editing a
   Claude profile and choosing `Test-Copilot · Copilot` shows `Default model and mode were reset: this account uses Copilot.`
5. New session: the Copilot profile is listed disabled with `Copilot sessions are not available yet.`; New chat: `Test-Copilot · Copilot`
   disabled with `Copilot chats are not available yet.`
6. With `CLAUNES_FAKE_COPILOT_LOGIN_MS=60000`: a second Copilot account's login while the first waits shows
   `Another Copilot login is running (Test-Copilot). Finish or cancel it first.`
7. Delete the second Copilot account: its row and `<scratch>/accounts/<id>` are gone.

### Manual steps for waldo

- **M1 (after 70b landed, on a new copy or the installed release):** Add account, `GitHub Copilot`, a label of your choice; `Log in`,
  `Open the sign-in page`, sign in with the GitHub account whose credits you want; the sheet shows `@<your login>` and `github.com`;
  `That's right`. Quit and reopen: still logged in. Try `Use a code instead` once. Then `Log out` and check that
  `~/.claunes/accounts/<id>/copilot/config.json` is small again and that `security find-generic-password -s copilot-cli` still finds
  nothing (or the same item as before, if your own Copilot CLI has one). Tell the session what you saw; it goes into `docs/COPILOT-FACTS.md`.

## Files

70a owns `src/main/copilot/{auth,connection,devFakeCopilot}.ts` and its six test files. 70a edits, one concern each:
`src/shared/contracts.ts` (add only: the third provider, `loginWithCode`), `src/shared/provider.ts` (B1.2), `src/main/platform/paths.ts`
(B1.3), `src/main/profiles/store.ts` (B1.4, B1.5, B2), `src/main/profiles/accountsApi.ts` (B1.6, B5.4), `src/main/profiles/delete.ts` (B8),
`src/main/auth/service.ts` (B5), `src/main/ipc/accounts.ts` (nothing beyond what `createAccountsApi` adds; listed for the review),
`src/main/index.ts` (B6.1), `src/main/sessions/manager.ts` (B7.1, B7.2 only), `src/main/usage/usageRun.ts`,
`src/main/plugins/accountPlugins.ts`, `src/main/archive/copy/roots.ts`, `src/main/files/service.ts`, `src/main/terminal/shellEnv.ts`,
`src/main/overview/titles.ts` (one rule each, B7.3-B7.8), `docs/COPILOT-FACTS.md` (one line under the live results: the login shapes this
slice relies on, if any is not yet written there).

70b owns `src/renderer/src/accounts/{CopilotLoginSheet.tsx,copilotLogin.ts}` and two test files. 70b edits: `accounts/provider.ts` (B9,
B11, B12, B13 helpers), `accounts/ProviderTag.tsx`, `accounts/AccountSheets.tsx` (B9, `LoginHost`), `accounts/AccountScreen.tsx` and
`accounts/AccountCard.tsx` (B11), `accounts/labels.ts` (B12.2), `accounts/provider.css` (`.device-code`: monospace, 1.4em, letter-spacing
0.1em), `profiles/ProfileForm.tsx` (B13), `chats/model.ts` (B12.4), and the three extended test files. `NewSessionDialog.tsx` and
`NewChatDialog.tsx` need no edit (they render what `sessionOption` and `dialogAccounts` return); if the not-yet line needs markup there,
one line each is allowed.

Shared one-line files: `docs/slices/STATUS.md` (own rows), `README.md` (a line in the Copilot section: Copilot accounts can be added and
signed in; sessions follow), `docs/slices/README.md` (this slice's row).

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the part's smoke passed (70a step 0 included); `README.md` and the `STATUS.md`
row updated; `claunes-reviewer` returned LAND; then land. 70b's report lists M1 for waldo.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs SDK or runtime behaviour that `docs/COPILOT-FACTS.md` does not record (login steps, consent `allow`,
  device code, `getAllUsers`/`logout`, `getAuthStatus` shapes are all from the probe or the SDK types).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `~/.codex`, `~/.copilot`, `~/.config/gh`, the keychain, a real account,
  `/Applications` or the running app (M1 is waldo's).
