---
slice: 146
title: Passkey hint in the built-in browser
parts: 146
depends: 147a, 148
owns.146: src/renderer/src/browser/PasskeyHintBar.tsx, tests/browserPasskeyHint.test.ts, tests/browserPasskeyHintBar.test.ts
edits.146: src/main/browser/signIn.ts, src/main/browser/readPage.ts, src/main/browser/toolset/readPage.ts, src/main/browser/toolset/load.ts, src/main/browser/pages.ts, src/main/ipc/browser.ts, src/shared/contracts.ts, src/shared/browser.ts, src/renderer/src/browser/BrowserTab.tsx, src/renderer/src/browser/BrowserWindowApp.tsx, src/renderer/src/browser/browser.css, tests/browserSignIn.test.ts, tests/browserReadPage.test.ts, tests/browserIpc.test.ts, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 146: Passkey hint in the built-in browser

`queued`, released by waldo 2026-12-03 (decisions 1636-1641). Depends on: 147a and 148 (they change `formatRead`, `loadOutcome`, `pages.ts` and
`ipc/browser.ts` first; the line references below are of 968d5cb, before them: find the same code by name). Follows decisions 1270-1297 and 1315-1316 (slice 112) and the sign-in hint of
slice 139. Owns: `src/renderer/src/browser/PasskeyHintBar.tsx`, `tests/browserPasskeyHint.test.ts`, `tests/browserPasskeyHintBar.test.ts`.
One part (P6).

## Goal

When Entra's sign-in waits for a passkey ("Face, fingerprint, PIN or security key") in the built-in browser, the user sees a bar that says
Claunes cannot use passkeys there and to choose "Sign in another way", and the model is told the same, so neither waits on a page that never
moves. `login.microsoft.com` counts as a sign-in page for the model. Observed in 0.21.0: Entra sign-in for Business Central hung on
`https://login.microsoft.com/<tenant>/bridge/fido?...`, `read_page` said `Sign-in: no`, and waldo got in only through "Sign in another way" and
the Authenticator app.

Out of scope (P1): making passkeys work at all: Touch ID passkeys (`app.configureWebAuthn`), synced passkeys (iCloud Keychain, password
managers), security keys, signing in with a phone over QR, and any probe of them. Passkey pages of other sites than Entra (P5).

## Verified against the code (2026-12-03, 968d5cb) and the Electron 45.2.3 typings

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Electron is pinned at 45.2.3 | `package.json:46` | The typings below are the API of record. |
| Until `app.configureWebAuthn` is called, `isUserVerifyingPlatformAuthenticatorAvailable()` resolves `false` and platform-authenticator requests are not serviced; Claunes never calls it | `node_modules/electron/electron.d.ts:1143-1147`; `grep -rn configureWebAuthn src` (no hit) | Why the page hangs; this slice does not change it (P1). |
| Synced passkeys through `platformPasskeys` need the site to list the app in its `apple-app-site-association` file | `electron.d.ts:1154-1203` | Why the hint says "cannot use passkeys for this site". |
| Live FIDO page in a session browser: `PublicKeyCredential` is a function, `isUserVerifyingPlatformAuthenticatorAvailable()` false; URL `https://login.microsoft.com/3af0a590-.../bridge/fido?cancelUrl=...`; title `Face, fingerprint, PIN or security key`; `read_page` line 4 `Sign-in: no` | `run_javascript` and `read_page`, waldo's session, 2026-12-03 | The URL rule of B2 and the host of B1. |
| `SIGN_IN_HOSTS` = `login.microsoftonline.com`, `login.live.com`, `login.windows.net`, `accounts.google.com` | `src/main/browser/signIn.ts:5` | B1 adds `login.microsoft.com`. |
| `formatRead(value, pageHeight, signIn)` writes `Sign-in: no` or `SIGN_IN_TEXT` as the fourth line, then an empty line | `src/main/browser/readPage.ts:245-246` | The passkey line goes right after it. |
| `toolset/readPage.ts` calls `formatRead(value, page.pageHeight, value.password || signInHost(value.url))` | `src/main/browser/toolset/readPage.ts:18` | Passes the passkey flag from `value.url`. |
| `loadOutcome` writes `Opened <url>\nTitle: <title>` plus `\n<SIGN_IN_TEXT>` | `src/main/browser/toolset/load.ts:19-26` | Adds the passkey line on a FIDO page. |
| `ElectronView` emits `navigated` on `did-navigate` and main-frame `did-navigate-in-page`; `BrowserPages` listens at `pages.ts:245` | `src/main/browser/electronHost.ts:63-66`, `src/main/browser/host.ts:28-31`, `pages.ts:245` | The hint flag follows each navigation. |
| `Page` holds per-page state (`downloads`, `notes`); `BrowserPages.state()` builds `BrowserState`; a state change is published as `browser:state` | `pages.ts:81-104`, `378-391`, `BrowserPagesDeps.publish` at `pages.ts:38` | `passkeyHint` lives on `Page` and goes out in `BrowserState`. |
| `BrowserState` has `exists, url, title, loading, canGoBack, canGoForward, placement, downloads` | `src/shared/contracts.ts:1088-1098` | Add-only field `passkeyHint?`. |
| Browser IPC parses every id with `parseId` | `src/main/ipc/browser.ts:42-47` | `dismissPasskeyHint` follows it. |
| `DownloadBar` is a `div.browser-downloads` with a text span and `button small` buttons; `BrowserTab.tsx:28` and `BrowserWindowApp.tsx:15` render it for the oldest download | `src/renderer/src/browser/DownloadBar.tsx:5-17` | The hint bar copies its shape and classes. |

## Behaviour

### B1. Sign-in host (`src/main/browser/signIn.ts`)

`SIGN_IN_HOSTS` gains `login.microsoft.com` (P2). Nothing else in `signInHost` changes.

### B2. Which page gets the hint (`signIn.ts` `passkeyPage`)

`passkeyPage(url)`: false when `new URL(url)` throws; true when the hostname is exactly `login.microsoft.com` and the pathname contains
`/bridge/fido`; false otherwise. A URL rule only: no script runs in the page (P5).

### B3. Texts (P3)

- `PASSKEY_TEXT` (`src/main/browser/signIn.ts`), for the model:
  `Passkey: this page waits for a passkey, and this browser cannot use passkeys for this site. Ask the user to choose another sign-in method in the Browser tab.`
- `PASSKEY_HINT_BAR_TEXT` (`src/shared/browser.ts`), for the bar:
  `This sign-in asks for a passkey. Claunes cannot use passkeys for this site. Choose "Sign in another way".`
- Button: `Dismiss`.

### B4. The model (`readPage.ts`, `toolset/readPage.ts`, `toolset/load.ts`)

1. `formatRead(value, pageHeight, signIn, passkey = false)`: when `passkey` is true, one line `PASSKEY_TEXT` follows the fourth line, before the
   empty line. Without the argument the output is exactly today's.
2. `toolset/readPage.ts` passes `passkeyPage(value.url)`. The model line follows the URL, also when the user dismissed the bar.
3. `loadOutcome`: a `loaded` result whose `passkeyPage(result.url)` is true gets `\n` + `PASSKEY_TEXT` at the end of its text, after the sign-in
   line (which B1 makes present on that host). `failed` and `timeout` are unchanged.

### B5. The flag (`pages.ts`)

1. `Page` gets `passkeyHint = false`. On every `navigated` of the page: `passkeyHint = passkeyPage(url)`; when the value changed, `browser:state`
   is published.
2. `BrowserPages.dismissPasskeyHint(sessionId)`: no page, or the flag already false: nothing. Else false and publish `browser:state`.
3. A later navigation to a FIDO URL sets it true again (P4). Nothing is kept beyond the page; a closed page loses it.
4. `state()` adds `passkeyHint: page.passkeyHint`; with no page, `passkeyHint: false`.
5. No `browser:activity` and no auto-open of the panel for the hint: the user is on the page already when it shows.

### B6. The bar (`src/renderer/src/browser/PasskeyHintBar.tsx`)

1. `PasskeyHintBar({ onDismiss })`: `div.browser-downloads` with `role="note"` and `aria-label="Passkey"`, a `span.browser-download-text` with
   `PASSKEY_HINT_BAR_TEXT`, and a `button.button.small` `Dismiss` that calls `onDismiss`.
2. `BrowserTab.tsx` and `BrowserWindowApp.tsx` render it when `state.passkeyHint` is true, directly above the `DownloadBar` (both can show).
   `onDismiss` calls `api.browser.dismissPasskeyHint(sessionId)`; a rejection is ignored like `answerDownload`.
3. No new CSS class unless the two bars stacked need a gap; then one rule in `browser.css`.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
// in BrowserState:
  /** Slice 146: the page is Entra's passkey page and the user has not dismissed the hint. */
  passkeyHint?: boolean
// in ClaunesApi['browser']:
  /** Slice 146: hides the passkey hint bar of this session's page until its next load of a passkey page. */
  dismissPasskeyHint(sessionId: SessionId): Promise<void>

// src/shared/browser.ts
export const PASSKEY_HINT_BAR_TEXT = 'This sign-in asks for a passkey. Claunes cannot use passkeys for this site. Choose "Sign in another way".'

// src/main/browser/signIn.ts
export const PASSKEY_TEXT = 'Passkey: this page waits for a passkey, and this browser cannot use passkeys for this site. Ask the user to choose another sign-in method in the Browser tab.'
export function passkeyPage(url: string): boolean

// src/main/browser/readPage.ts
export function formatRead(value: ReadValue, pageHeight: number, signIn: boolean, passkey?: boolean): string

// src/main/browser/pages.ts (BrowserPages)
dismissPasskeyHint(sessionId: SessionId): void

// src/renderer/src/browser/PasskeyHintBar.tsx
export function PasskeyHintBar({ onDismiss }: { onDismiss: () => void }): React.JSX.Element
```

IPC (`src/main/ipc/browser.ts`): `dismissPasskeyHint: async (sessionId) => pages().dismissPasskeyHint(parseId(sessionId, 'session id'))`.

## Decisions

Follows 1270-1297 and 1315-1316 (slice 112) and slice 139's sign-in hint. Choices of waldo, 2026-12-03:

- P1 (decision 1636) Scope: the hint only. No passkey support (Touch ID, synced passkeys, security keys, phone/QR) and no probe of it. Reason: synced passkeys
  are unreachable for an Electron app on third-party sites, Touch ID would only add new per-profile passkeys at the cost of a provisioning
  profile and an entitlement, and the jar keeps the Authenticator-app sign-in.
- P2 (decision 1637) `login.microsoft.com` joins the sign-in hosts of `signIn.ts`.
- P3 (decision 1638) Wording: the "cannot" texts of B3 and the button `Dismiss`.
- P4 (decision 1639) Dismiss hides the bar for that page; the next load of a FIDO page shows it again.
- P5 (decision 1640) The hint is a URL rule (host `login.microsoft.com`, path containing `/bridge/fido`), no script in the page; shown to the model and as a bar.
- P6 (decision 1641) One part.

## Tests (Red first)

- `tests/browserSignIn.test.ts` T1: `signInHost('https://login.microsoft.com/t/bridge/fido?x=1')` is true; the existing cases are unchanged.
- `tests/browserPasskeyHint.test.ts` T2: `passkeyPage` is true for `https://login.microsoft.com/3af0/bridge/fido?cancelUrl=x`; false for `https://login.microsoft.com/3af0/oauth2/authorize`, `https://login.microsoftonline.com/3af0/bridge/fido`, `https://example.com/bridge/fido`, `not a url`, `''`.
- `tests/browserReadPage.test.ts` T3: `formatRead(value, 800, true, true)`: line 4 is `SIGN_IN_TEXT`, line 5 is `PASSKEY_TEXT`, line 6 is empty; `formatRead(value, 800, false)` equals the existing T3 output line for line.
- T4: `loadOutcome` on a `loaded` result for `https://login.microsoft.com/t/bridge/fido` with the sign-in evaluate answering false: text is `Opened <url>\nTitle: <t>\n` + `SIGN_IN_TEXT` + `\n` + `PASSKEY_TEXT`; for `https://login.microsoft.com/t/oauth2/authorize` the text ends with `SIGN_IN_TEXT`.
- T5: the `read_page` tool on a fake page whose read value has a FIDO URL returns a text containing `PASSKEY_TEXT` also after `dismissPasskeyHint`.
- `tests/browserPasskeyHint.test.ts` T6 (fake `PageHost`, temp `stagingRoot`): a `navigated` to a FIDO URL makes `state(id).passkeyHint` true and publishes one `browser:state`; a second `navigated` to a FIDO URL publishes nothing new; a `navigated` to `https://businesscentral.dynamics.com/` makes it false and publishes.
- T7: `dismissPasskeyHint` on a FIDO page makes it false and publishes; again: no publish; a following `navigated` to a FIDO URL makes it true again.
- T8: `dismissPasskeyHint` for a session without a page does nothing and does not throw; `state()` of a session without a page has `passkeyHint: false`.
- T9: no `browser:activity` is published by T6's navigations.
- `tests/browserIpc.test.ts` T10: `dismissPasskeyHint` with `'not-an-id'` throws like the other handlers; a valid id reaches `pages().dismissPasskeyHint` once.
- `tests/browserPasskeyHintBar.test.ts` T11: `PasskeyHintBar` renders `PASSKEY_HINT_BAR_TEXT` and a `Dismiss` button in a `role="note"` element; clicking `Dismiss` calls `onDismiss` once.
- T12: `BrowserTab` with `state.passkeyHint` true and one waiting download renders the hint bar above the download bar; with `passkeyHint` false or absent no hint bar.

**Mutation (named `M-hint-sticky`):** in `pages.ts`, set `passkeyHint` only when `passkeyPage(url)` is true (never back to false on another
navigation). T6 must fail.

## Smoke

On a test copy with the fake SDK; pages only from a server of its own on 127.0.0.1:

1. `CLAUNES_HOME=$(mktemp -d) CLAUNES_TEST_COPY=1 CLAUNES_FAKE_SDK=1 scripts/smoke.sh`, a `Test-Passkey` profile, a fake session, Browser tab open.
2. In the address field open `http://127.0.0.1:<port>/x/bridge/fido`: no hint bar (the rule is the host, not the path), and
   `browser call read_page {}` holds `Sign-in: no` and no `Passkey:` line.
3. The host rule itself is covered by T2, T4 and T6, since the smoke may not load `login.microsoft.com`.

### Manual steps for waldo

After the slice lands, in the installed app: open a Business Central URL in a profile whose jar is signed out, choose the passkey method on
Entra, and check that the bar shows, `Dismiss` hides it, "Sign in another way" still works, and `read_page` from a session shows the sign-in line
and `PASSKEY_TEXT`.

## Files

Owned: `src/renderer/src/browser/PasskeyHintBar.tsx`, `tests/browserPasskeyHint.test.ts`, `tests/browserPasskeyHintBar.test.ts`.
Edits: `signIn.ts` (host, `passkeyPage`, `PASSKEY_TEXT`), `readPage.ts` (one optional argument), `toolset/readPage.ts` and `toolset/load.ts`
(one call each), `pages.ts` (flag, navigated, `dismissPasskeyHint`, `state`), `ipc/browser.ts` (one handler), `contracts.ts` (add-only),
`src/shared/browser.ts` (one constant), `BrowserTab.tsx` and `BrowserWindowApp.tsx` (one line each), `browser.css` (at most one rule), the
listed tests, the STATUS and README rows.

## Done when

Tests, mutation `M-hint-sticky` and smoke pass; the README rules of `docs/slices/README.md` hold; the `STATUS.md` row is `done`;
`claunes-reviewer` returns LAND; then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
