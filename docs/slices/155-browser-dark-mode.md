---
slice: 155
title: Browser dark mode
depends:
notWith:
owns.155: src/main/browser/appearance.ts, scripts/probe-browser-dark.mjs, scripts/fixtures/browser-dark/**, tests/browserMode.test.ts, tests/browserDark.test.ts
edits.155: src/shared/browser.ts, src/shared/contracts.ts, src/main/profiles/store.ts, src/main/profiles/migrateV1.ts, src/main/ipc/profiles.ts, src/main/browser/pages.ts, src/main/browser/instance.ts, src/main/sessions/manager.ts, src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/profiles/ProfileScreen.tsx, src/renderer/src/profiles/validation.ts, src/renderer/src/accounts/provider.ts, src/renderer/src/overview/SessionView.tsx, tests/fakes/fakeBrowserHost.ts, tests/profilesBrowser.test.ts, tests/browserManager.test.ts, tests/profileFormBrowser.test.ts, tests/profilesIpcInput.test.ts, tests/profilesValidation.test.ts, tests/accountsProviderView.test.ts, tests/accountsProviderCopilotView.test.ts, docs/user/browser.md, docs/user/profiles.md, CHANGELOG.md, docs/SDK-FACTS.md
---

# Slice 155: Browser dark mode

`queued`, released by waldo 2026-12-07. Depends on: nothing open (slice 112 and every browser slice after it are done). Decisions: 1270-1291 (slice 112) stand; 1772-1777 (P1-P6 below, in order) add to them and revise P3 of
slice 112 (the profile switch `Built-in browser` becomes a three-way choice). Owns: see the frontmatter. One part: the contract change touches main and renderer at once, so no
half of it can land alone and still typecheck.

## Goal

The profile option **Built-in browser** becomes a choice of three: **No**, **Standard** and **Dark Mode**. Dark Mode gives the sessions of the profile the same browser as Standard,
but every page is shown dark: sites that have a dark theme use it, and Chromium darkens the others. A profile that had the switch on is Standard afterwards; one that had it off is No.

Out of scope, by name: plain chats (always Standard, P5); an app-wide setting for the browser's look; following the app theme; a per-page or per-site switch; reloading an open page
when the choice changes (P4); darkening the browser's own toolbar (it follows the app theme already); Codex and Copilot profiles (no browser, no option); the Claude in Chrome switch.

## Verified against the code (2026-12-07, fce4c89)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The switch is the profile field `browserEnabled?: boolean`, absent = on | `src/shared/contracts.ts:162-164`; `src/main/profiles/migrateV1.ts:28-30`; `src/main/profiles/store.ts:173`, `:203`, `:257` | Replaced by `browserMode` (B1). |
| The profile is stored in one JSON file, not in SQLite; `load()` reads version 2 as is and `save()` writes the whole document atomically | `src/main/profiles/store.ts:56`, `:271-283`, `:222-229` | The migration is a normalisation in `load()` (B2); no `migrate.ts` migration, no DB. |
| `hydrate()` gives the renderer `browserEnabled: p.browserEnabled ?? true` | `src/main/profiles/store.ts:257` | `browserMode: browserModeOf(p)`. |
| IPC input of a profile is parsed by `parseNewProfile`; it builds `out` from known keys only, so an unknown key such as `browserEnabled` is dropped | `src/main/ipc/profiles.ts:61-68`; `tests/profilesBrowser.test.ts:75-78` | Parse `browserMode` (B3); the old key needs no code to be ignored. |
| `profiles.update` runs `store.update(parseId(id), parsed)` and returns | `src/main/ipc/profiles.ts:80-91` | The live change (B5) hooks in after `store.update`. |
| A session gets the browser when `browser !== undefined && !assistant && (chat \|\| profile?.browserEnabled !== false)` | `src/main/sessions/manager.ts:2277-2279` | `(profile?.browserMode ?? 'standard') !== 'no'` (B4). |
| The Browser tab is offered when `profile?.browserEnabled !== false` (and not inline) | `src/renderer/src/overview/SessionView.tsx:92` | `profile?.browserMode !== 'no'` (B6.4); `panelTabsFor` keeps its boolean input (`src/renderer/src/browser/browserModel.ts:16-19`). |
| The form row is a `role="switch"` checkbox after Claude in Chrome; hidden for Codex and Copilot through `hiddenProfileFields` | `src/renderer/src/profiles/ProfileForm.tsx:326-335`; `src/renderer/src/accounts/provider.ts:50-54` | A `<select>` in the same place (B6.1); the hidden key is renamed. |
| `profileSaveBody` and `blankProfileValues` carry `browserEnabled` | `src/renderer/src/accounts/provider.ts:124`; `src/renderer/src/profiles/validation.ts:16-17`, `:32` | Renamed to `browserMode` (B6.2, B6.3). |
| The screen row reads `profile.browserEnabled !== false ? 'On for sessions of this profile' : 'Off'` | `src/renderer/src/profiles/ProfileScreen.tsx:95-96` | Three texts (B6.5). |
| A page is made in `BrowserPages.start()`: parked, `about:blank`, then `Runtime.enable`, `Page.enable`, `Emulation.setFocusEmulationEnabled` over CDP | `src/main/browser/pages.ts:241-248` | The appearance calls come right after the focus emulation (B5.2). |
| `BrowserPages` knows a session's jar owner through `deps.ownerOf`; the real one reads the session summary and the chat flag | `src/main/browser/pages.ts:35-37`; `src/main/browser/instance.ts:39-44` | `deps.modeOf(sessionId)` is built the same way (B5.1). |
| The browser module is created once, lazily | `src/main/browser/instance.ts:37` (`pages ??= new BrowserPages`) | The live refresh must not create it (B5.4). |
| `FakeView` records `sent` and `log`, and scripts CDP answers by method in `answers` | `tests/fakes/fakeBrowserHost.ts:25-45`, `:207` (`sentTo`) | The dark tests use the fake; `createBrowserKit` gets one more dep (B7). |
| Electron 45.2.3 / Chrome 156 drives views over CDP 1.3; every CDP command needs `load('about:blank')` first | `docs/SDK-FACTS.md` section "Built-in browser (slice 112)"; `src/main/browser/pages.ts:241-246` | The probe (B0) runs on this version. |
| `Emulation.setEmulatedMedia` and `Emulation.setAutoDarkModeOverride` on a `WebContentsView`: whether Chrome 156 accepts them, whether they survive a navigation to another origin and reach iframes, whether the auto darkening shows without a reload, and what it does to a page that has its own dark theme | not recorded anywhere (`grep -n "setEmulatedMedia\|AutoDark" docs/SDK-FACTS.md` finds nothing) | Probe first (B0). Nothing below is coded before the probe's checks D1-D6 pass. |

## Behaviour

### B0. Step 1: the probe (before any product code)

Create `scripts/probe-browser-dark.mjs` and the fixtures `scripts/fixtures/browser-dark/{plain.html,own-dark.html,frame.html,frame-inner.html}`; run it like the other probes:
`npx electron scripts/probe-browser-dark.mjs --user-data-dir="$(mktemp -d)"`. It serves the fixture folder on 127.0.0.1 only, on two ports (A and B, two origins), uses an in-memory
partition and a hidden window, builds a `WebContentsView` as `electronHost.ts` does (`loadURL('about:blank')`, then `debugger.attach('1.3')`, `Runtime.enable`, `Page.enable`), prints one line per check
(`ok` or `FAIL`, then `RESULT ...`) and exits 0 when all passed. The fixtures:

- `plain.html`: no styles, no `color-scheme`; `<title>plain</title><body>text</body>`; a script sets `document.title` to `scheme-dark` or `scheme-light` from `matchMedia('(prefers-color-scheme: dark)').matches`.
- `own-dark.html`: `<meta name="color-scheme" content="light dark">`, `body{background:#ffffff}` and `@media (prefers-color-scheme: dark){body{background:#102030}}`.
- `frame.html`: an `<iframe>` of origin B showing `frame-inner.html` (same script as `plain.html`).

Checks (a pixel is read from `Page.captureScreenshot` of `{ x:0, y:0, width:1280, height:800, scale:1 }` decoded with `nativeImage`, at (600, 400); luminance = `0.2126 R + 0.7152 G + 0.0722 B`):

| Check | What it does | Expected |
|---|---|---|
| D1 | on `plain.html` of A: `Emulation.setEmulatedMedia { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }`; read the title; then the same call with `value: ''`; read again | `scheme-dark`, then `scheme-light` |
| D2 | `Emulation.setAutoDarkModeOverride { enabled: true }` on `plain.html` (loaded before the call), screenshot pixel; reload; pixel again; then `Emulation.setAutoDarkModeOverride {}`, reload, pixel | the answer is `{}` and not an error; luminance after the reload under 80; after clearing and a reload over 200. Record whether the pixel is already dark BEFORE the reload (live or not) |
| D3 | D1 and D2 on, `own-dark.html` | pixel within 8 of (16, 32, 48) in every channel: a page with its own dark theme keeps it, it is not darkened twice |
| D4 | D1 and D2 on, navigate the same view from A's `plain.html` to B's `plain.html` and then to `frame.html` | title `scheme-dark` on B; inside the iframe (origin B, `Runtime.evaluate` in its context or its own title through `window.frames`) also dark; pixel of B's `plain.html` luminance under 80 |
| D5 | a second view on the same partition, no calls | `scheme-light` and luminance over 200: the settings belong to one view, not to the partition |
| D6 | the screenshot of D2 equals what `capture`-style reading sees: `Page.captureScreenshot` (the tool's path) is dark | luminance under 80 (this is what Claude sees) |

A check that does not give its expected result: stop, report which one and what came back, and code nothing that depends on it (README rule 4). The most likely failures and what each means for the spec:
`Emulation.setAutoDarkModeOverride` unknown or rejected in Chrome 156: stop, there is no per-page darkening to build on (the app-wide switch `--enable-features=WebContentsForceDark` is not per page); the spec goes back to waldo.
D2 dark only after a reload: expected and allowed (measured: live) (P4: no reload); record it. D3 dark-on-dark broken (inverted): stop and report.

Append the results to `docs/SDK-FACTS.md` under a new heading `## Browser dark mode (slice 155)`: the exact CDP calls and answers, the Chrome version, and D2's "live or after a reload" as one sentence. No existing line is changed.

### B1. The value

`BrowserMode = 'no' | 'standard' | 'dark'` and `BROWSER_MODES: readonly BrowserMode[] = ['no', 'standard', 'dark']` in `src/shared/contracts.ts` (add-only; `Profile.browserEnabled` and
`NewProfile`'s pick of it are the one place that file is changed, see Files). The labels, in `src/shared/browser.ts`: `BROWSER_MODE_LABELS = { no: 'No', standard: 'Standard', dark: 'Dark Mode' }` (P1).

`browserModeOf(stored: { browserMode?: unknown; browserEnabled?: unknown }): BrowserMode` in `src/shared/browser.ts`: a `browserMode` that is one of `BROWSER_MODES` wins; else `browserEnabled === false`
gives `'no'`; anything else (absent, `true`, an unknown string, a number) gives `'standard'` (P1).

`pageAppearance(mode: BrowserMode | undefined): 'standard' | 'dark'`: `'dark'` for `'dark'`, `'standard'` for everything else.

### B2. Storage and migration (`src/main/profiles/store.ts`, `migrateV1.ts`)

1. `StoredProfile` (in `migrateV1.ts`) gets `browserMode?: BrowserMode`; `browserEnabled?: boolean` stays as a legacy field that is only read, never written.
2. `create()`: `browserMode: input.browserMode ?? 'standard'`; no `browserEnabled` key.
3. `update()`: `if (changes.browserMode !== undefined) next.browserMode = changes.browserMode`.
4. `load()`, in the version 2 branch, after the arrays are checked: for every stored profile `p.browserMode = browserModeOf(p); delete p.browserEnabled` (P6). Nothing is written by `load()`: the file on disk stays as it was until
   the next `save()` for any reason, which then writes `browserMode` for every profile and no `browserEnabled` for any. The `migrate()` path (version 1) makes profiles without either field, so they read as `'standard'`.
5. `hydrate()`: `browserMode: browserModeOf(p)`; the `browserEnabled` line is removed.
6. Known cost (P6): a Claunes version older than this slice reading the converted file finds no `browserEnabled`, so it treats the browser as on, also for a profile that was No.

### B3. IPC input (`src/main/ipc/profiles.ts`)

`parseNewProfile`: replaces the `browserEnabled` block by
```ts
if (input['browserMode'] !== undefined) {
  if (typeof input['browserMode'] !== 'string' || !(BROWSER_MODES as readonly string[]).includes(input['browserMode'])) throw new ProfileError('"browserMode" must be "no", "standard" or "dark".')
  out['browserMode'] = input['browserMode']
}
```
A body with `browserEnabled` and nothing else parses to `{}` (the key is dropped like any unknown key).

### B4. Which sessions get the browser (`src/main/sessions/manager.ts:2279`)

`const browserOn = browser !== undefined && !assistant && (chat || (profile?.browserMode ?? 'standard') !== 'no')`. A chat is always on (P5). The tools, the server and the rule "takes effect when a session starts" are unchanged for No against Standard and Dark Mode.

### B5. The dark page (`src/shared/browser.ts`, `src/main/browser/pages.ts`, `src/main/browser/instance.ts`, new `src/main/browser/appearance.ts`)

1. `BrowserPagesDeps` gets `modeOf?(sessionId: SessionId): 'standard' | 'dark'` (absent = `'standard'`). The real one, in `instance.ts`: the session summary; a chat or a session without a profile id: `'standard'` (P5); else
   `pageAppearance(getProfileStore().get(summary.profileId)?.browserMode)`; any throw: `'standard'`.
2. `src/shared/browser.ts` exports the exact CDP calls, so code and tests share them (the parameters are the ones D1 and D2 proved; if the probe needed different ones, these constants are where they change):
   ```ts
   export const APPEARANCE_CDP: Record<'standard' | 'dark', ReadonlyArray<{ method: string; params: Record<string, unknown> }>> = {
     dark: [
       { method: 'Emulation.setEmulatedMedia', params: { features: [{ name: 'prefers-color-scheme', value: 'dark' }] } },
       { method: 'Emulation.setAutoDarkModeOverride', params: { enabled: true } }
     ],
     standard: [
       { method: 'Emulation.setEmulatedMedia', params: { features: [{ name: 'prefers-color-scheme', value: '' }] } },
       { method: 'Emulation.setAutoDarkModeOverride', params: {} }
     ]
   }
   ```
3. `Page` gets `appearance: 'standard' | 'dark'`, starting `'standard'`. In `start()`, right after `Emulation.setFocusEmulationEnabled`: `const want = this.appearanceOf(sessionId)`; when `want === 'dark'` the `dark` calls are sent in order and
   `page.appearance = 'dark'` on success. A `standard` page sends NOTHING at start (a profile on Standard behaves byte for byte as before). A failure of an appearance call at start does not fail the page: it
   starts as `'unknown'` and the next refresh (rule 4) tries again.
4. `BrowserPages.refreshAppearance(): Promise<void>`: for every open page, in order, `want = appearanceOf(sessionId)`; when it differs from `page.appearance` the `APPEARANCE_CDP[want]` calls are sent in order and
   `page.appearance = want`; a failure marks `page.appearance` as `'unknown'` (maybe half applied, so the next refresh sends the wanted mode again) and does not stop the other pages; the method never rejects. It never reloads, loads, stops or places a page (P4): an open page shows the change
   at once, as the probe's D2 recorded (the dark preference and the darkening, both ways).
5. `src/main/browser/appearance.ts` (no Electron import): `setAppearanceRefresher(fn: (() => Promise<void>) | null): void` and `refreshBrowserAppearance(): Promise<void>` (calls the refresher; none set: resolves; a throw or rejection is
   swallowed). `browserPages()` in `instance.ts` calls `setAppearanceRefresher(() => pages!.refreshAppearance())` when it creates the pages, so a profile saved before any page exists creates nothing.
6. `src/main/ipc/profiles.ts` exports `afterProfileUpdate(parsed: Partial<NewProfile>, refresh: () => Promise<void> = refreshBrowserAppearance): void`: when `parsed.browserMode !== undefined` it calls `void refresh().catch(() => undefined)`;
   otherwise nothing. The `update` handler calls it after `store.update` succeeded, before returning the profile. A failing refresh never fails the save.

### B6. The window (renderer)

1. `ProfileForm.tsx`, same place as the old switch (after Claude in Chrome, still hidden when `hidden.includes('browserMode')`):
   ```tsx
   <label className="field" htmlFor="profile-browser">
     <span className="label">Built-in browser</span>
     <select id="profile-browser" value={values.browserMode} onChange={(e) => set('browserMode', e.target.value as BrowserMode)}>
       {BROWSER_MODES.map((mode) => <option key={mode} value={mode}>{BROWSER_MODE_LABELS[mode]}</option>)}
     </select>
     <span className="hint">{BROWSER_HINT}</span>
   </label>
   ```
   `BROWSER_HINT` (exported from `validation.ts`, one string):
   `Standard gives sessions of this profile a browser of their own inside Claunes, with this profile's website logins. Dark Mode does the same and shows pages dark; a page that is already open changes at once, without reloading. No turns the browser off. A change between No and the others takes effect when a session starts.`
2. `validation.ts`: `ProfileFormValues.browserMode: BrowserMode` replaces `browserEnabled`; `blankProfileValues` sets `'standard'`.
3. `provider.ts`: `HiddenProfileField` has `'browserMode'` instead of `'browserEnabled'` (Codex and Copilot hide it); `profileSaveBody` sends `browserMode: values.browserMode`. `ProfileForm.tsx` line 59: `browserMode: profile.browserMode ?? 'standard'`.
4. `SessionView.tsx:92`: `browserEnabled: inline === undefined && profile?.browserMode !== 'no'`.
5. `ProfileScreen.tsx`: the row `Built-in browser` shows, by `profile.browserMode ?? 'standard'`: `no` → `Off`; `standard` → `On for sessions of this profile`; `dark` → `Dark Mode for sessions of this profile`.

## Interfaces

```ts
// src/shared/contracts.ts (replaces Profile.browserEnabled; NewProfile / ProfileChanges pick 'browserMode' instead of 'browserEnabled')
export type BrowserMode = 'no' | 'standard' | 'dark'
export const BROWSER_MODES: readonly BrowserMode[] = ['no', 'standard', 'dark']
/** Slice 155 (P1): the built-in browser of this profile. Hydrated, so always set; a stored file without it is read through browserModeOf (B2.4). */
browserMode?: BrowserMode

// src/shared/browser.ts
export const BROWSER_MODE_LABELS: Record<BrowserMode, string>
export function browserModeOf(stored: { browserMode?: unknown; browserEnabled?: unknown }): BrowserMode
export function pageAppearance(mode: BrowserMode | undefined): 'standard' | 'dark'
export const APPEARANCE_CDP: Record<'standard' | 'dark', ReadonlyArray<{ method: string; params: Record<string, unknown> }>>

// src/main/browser/pages.ts
interface BrowserPagesDeps { modeOf?(sessionId: SessionId): 'standard' | 'dark' }
class BrowserPages { refreshAppearance(): Promise<void> }

// src/main/browser/appearance.ts
export function setAppearanceRefresher(fn: (() => Promise<void>) | null): void
export function refreshBrowserAppearance(): Promise<void>

// src/main/ipc/profiles.ts
export function afterProfileUpdate(parsed: Partial<NewProfile>, refresh?: () => Promise<void>): void
```

## Decisions

Decisions already numbered that this spec follows: 1270-1291 (slice 112; P3 of that slice is revised by P1 below), decision 80 (nothing secret on argv; nothing here touches it). Choices waldo made on 2026-12-07; numbered 1772-1777 in `DECISIONS.md` in this order:

| P | Choice | Answer (waldo, 2026-12-07) |
|---|---|---|
| P1 | The option | The profile field "Built-in browser" becomes **No / Standard / Dark Mode**. A profile that had it on becomes Standard; one that had it off becomes No. A new profile starts on Standard. |
| P2 | What Dark Mode does | Both together: `prefers-color-scheme: dark` is sent to the page AND Chromium's automatic page darkening is switched on (CDP, per page), so every page is dark. The model's screenshots are dark too (same view). |
| P3 | A change on a running session | Saving the profile changes the open pages of its sessions at once (B5.4). No / Standard to each other still follows the session start, as the switch did. |
| P4 | Reloading | Never. An open page is never reloaded, and the change shows on it at once; nothing typed or half done is lost, and no Leave or Stay dialog (slice 148) is triggered by a save. |
| P5 | Plain chats | Standard, unchanged: always on, never dark. No app-wide setting. |
| P6 | Storage | A new stored field `browserMode`, converted from `browserEnabled` when the file is read; the next save writes `browserMode` and drops the old key. An older Claunes reading the file treats the browser as on (accepted). |

Not asked, so not a decision: the cut. It is one part because the contract change breaks the renderer's typecheck until both halves are done.

## Tests (Red first)

Fake kit: `tests/fakes/fakeBrowserHost.ts` `createBrowserKit(over)` gets `...(over.modeOf ? { modeOf: over.modeOf } : {})` in the `BrowserPages` deps and `modeOf` in its `over` type. A scripted CDP answer that throws must make that `send` reject; if
`FakeView.send` does not do that yet, make it (tests/fakes/fakeBrowserHost.ts).

`tests/browserMode.test.ts` (pure):
- T1: `browserModeOf` on `{}`, `{ browserEnabled: true }`, `{ browserEnabled: false }`, `{ browserMode: 'dark' }`, `{ browserMode: 'no', browserEnabled: true }`, `{ browserMode: 'bright' }`, `{ browserMode: 'bright', browserEnabled: false }`, `{ browserMode: 7 }` gives `standard`, `standard`, `no`, `dark`, `no`, `standard`, `no`, `standard`.
- T2: `pageAppearance('dark')` is `'dark'`; `'no'`, `'standard'` and `undefined` give `'standard'`. `BROWSER_MODE_LABELS` equals `{ no: 'No', standard: 'Standard', dark: 'Dark Mode' }`; `BROWSER_MODES` is `['no','standard','dark']`.

`tests/profilesBrowser.test.ts` (rewrite of T36 around `browserMode`; temp dir store as the file does today):
- T3: `create` without the field gives `browserMode 'standard'` (stored and listed); with `browserMode: 'dark'` gives `'dark'`.
- T4: a v2 file whose profile has `browserEnabled: false` and no `browserMode`: `list()[0].browserMode` is `'no'` and the file text on disk is unchanged; then `update(id, { name: 'x' })`: the file's profile has `browserMode: 'no'` and no `browserEnabled` key. A second profile in the same file with `browserEnabled: true` ends as `'standard'`, one with neither as `'standard'`, one with `browserMode: 'dark'` plus `browserEnabled: true` stays `'dark'` (the stored mode wins).
- T5: `update(id, { browserMode })` through `standard`, `dark`, `no`, `standard`: each result and a freshly constructed store over the same file agree.
- T6: `parseNewProfile({ ...base, browserMode })` for the three values passes them through; `'yes'`, `1`, `true` and `null` each throw `ProfileError` with exactly `"browserMode" must be "no", "standard" or "dark".`; `parseNewProfile({ browserEnabled: false }, true)` equals `{}`. (File: `tests/profilesIpcInput.test.ts` or here, wherever the old `browserEnabled` cases were.)
- T7: `afterProfileUpdate({ browserMode: 'dark' }, refresh)` calls `refresh` once; `afterProfileUpdate({ name: 'x' }, refresh)` never; `refresh` rejecting does not throw and leaves no unhandled rejection (await a tick).

`tests/browserManager.test.ts` (existing cases renamed):
- T8: profile `browserMode: 'no'` gives neither the server nor the tools; `'standard'`, `'dark'` and the field absent each give both; a chat on an account gives both with no profile.

`tests/browserDark.test.ts` (`createBrowserKit`, FakeView):
- T9: `modeOf: () => 'dark'`: after `ensure('s1')` the view's `sent` after `Emulation.setFocusEmulationEnabled` is exactly the two `APPEARANCE_CDP.dark` calls in order, with the params of B5.2.
- T10: `modeOf: () => 'standard'` and `modeOf` absent: `sentTo('Emulation.setEmulatedMedia')` and `sentTo('Emulation.setAutoDarkModeOverride')` are both `[]`.
- T11: a mutable map `{ s1: 'standard' }`; `ensure('s1')`; set `s1: 'dark'`; `await pages.refreshAppearance()`: the two dark calls were sent once. A second `refreshAppearance()` sends nothing more. Set `s1: 'standard'`, refresh: the two `APPEARANCE_CDP.standard` calls (`value: ''`, `{}`) were sent. Throughout, the view's `reloaded` is 0, `stopped` is 0, `loads` is `['about:blank']` and `placements` did not grow (P4).
- T12: two sessions `s1` (p1) and `s2` (p2), map `{ s1: 'standard', s2: 'standard' }`; both ensured; `s2` becomes `'dark'`: refresh sends calls only to `s2`'s view.
- T13: `answers.set('Emulation.setAutoDarkModeOverride', () => { throw new Error('no') })` and `modeOf: () => 'dark'`: `ensure('s1')` still resolves and the page works (`sentTo('Runtime.enable')` has one entry); the page's appearance stays `'standard'`; remove the scripted failure, `refreshAppearance()`: the dark calls are sent again and a following refresh sends nothing.
- T14: `refreshBrowserAppearance()` with no refresher set resolves; with a refresher it is called once per call; a refresher that rejects does not make it reject.

Renderer (`tests/profileFormBrowser.test.ts`, rewritten around the select; `renderToStaticMarkup` like today):
- T15: a Claude profile with no field (`makeProfile({ accountId: 'a1' })`) renders `Built-in browser`, a `<select id="profile-browser"` with the three options `No`, `Standard`, `Dark Mode` in that order, `Standard` selected, the hint `BROWSER_HINT` (apostrophe as `&#x27;`), placed after `Claude in Chrome`; no `role="switch"` for it.
- T16: `browserMode: 'dark'` renders `Dark Mode` selected; `'no'` renders `No` selected.
- T17: `blankProfileValues('a1').browserMode` is `'standard'`; `profileSaveBody({ ...values, browserMode: 'dark' }).browserMode` is `'dark'`; the body has no `browserEnabled` key.
- T18: a Codex profile and a Copilot profile render no `Built-in browser`; `hiddenProfileFields('codex')` and `('copilot')` contain `'browserMode'` and not `'browserEnabled'`.
- T19: the profile screen row: `no` → `<dt>Built-in browser</dt><dd>Off</dd>`, `standard` → `...<dd>On for sessions of this profile</dd>`, `dark` → `...<dd>Dark Mode for sessions of this profile</dd>`; no field → the Standard text.
- Every other test that names `browserEnabled` (`tests/profilesValidation.test.ts`, `tests/accountsProviderView.test.ts`, `tests/accountsProviderCopilotView.test.ts`, `tests/browserPanelTabs.test.ts` only where it builds a profile) is updated to `browserMode` with the same intent; `panelTabsFor`'s own boolean input stays.

**Mutation (required):** in `pages.ts` `start()`, leave out the `applyAppearance` call (or send only the first of the two dark calls): T9 must fail (and T11 for the second case). Run the suite red, restore, green.

## Smoke

Step 0, the probe: `npx electron scripts/probe-browser-dark.mjs --user-data-dir="$(mktemp -d)"` prints `RESULT ok`, exit code 0 (B0).

Then, like slice 138's smoke (scratch folders only, no real account, `Test-*` profiles, the fake SDK, a test copy on 9333; stop only the smoke's own pid and the http server it started):

```
scripts/build-app-copy.sh --adhoc
python3 -m http.server 8766 --bind 127.0.0.1 --directory scripts/fixtures/browser-dark &
CLAUNES_HOME="$(mktemp -d)" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<that bundle>" scripts/smoke.sh 9333
```

Read the window with `node scripts/read-window.mjs 9333`, change it with `scripts/eval-window.mjs`.

1. Create the profiles `Test-Std` and `Test-Dark` (account: any `Test-*` account of the scratch home). The form shows `Built-in browser` with `Standard` selected for both; set `Test-Dark` to `Dark Mode` and save; the screen row reads `Dark Mode for sessions of this profile`.
2. A session on `Test-Std`: `browser call navigate {"url":"http://127.0.0.1:8766/plain.html"}`, then the page pixel (600, 400) read over the remote debugging port is light (255,255,255). The same on a session of `Test-Dark`: dark (18,18,18), and the Browser tab shows the page dark. (`matchMedia` is false for Standard only on a light OS: Standard follows macOS, which stays so.)
3. With the `Test-Dark` session still open: change `Test-Dark` to `Standard`, save, then read the pixel of the open page: light (255) at once, with no navigation (the live change, B5.4). Back to Dark Mode, save: dark (18) again, and `browser call run_javascript {"code":"document.title"}` before any new navigation still answers the title of the page that was open (no reload, P4).
4. Migration: quit the test copy (its own pid), then with `node -e` edit `<CLAUNES_HOME>/profiles.json`: on `Test-Std` set `browserEnabled: false` and delete `browserMode`; on `Test-Dark` delete `browserMode` and set `browserEnabled: true`. Run plain `scripts/smoke.sh` again on the same home (`SMOKE_RESTART` needs a live pid, and the copy was quit): `Test-Std` shows `Built-in browser: Off` and a new session of it has no Browser tab; `Test-Dark` shows `On for sessions of this profile`. After saving any profile change, `profiles.json` has `browserMode` on every profile and no `browserEnabled` key anywhere.
5. A plain chat on the scratch account: after navigating to the fixture the page pixel is light (255,255,255), not dark.

### Manual steps for waldo

Not blocking. After the next deploy: put one real profile on Dark Mode and open Business Central and one site you use daily in the Browser tab; tell me where the darkening looks wrong (images, charts, a page that is both dark and inverted). That tells us whether Dark Mode should later become "preference only".

## User guide and changelog

- `docs/user/browser.md`: the last paragraph before `## Limits` is replaced by: `In the profile form, **Built-in browser** is a choice of three. **Standard** gives the sessions of that profile the browser. **Dark Mode** gives the same browser and shows pages dark; sites with a dark theme use it and Claunes darkens the others, so Claude's screenshots are dark too. **No** turns the browser off. A profile you had switched on is on Standard, one you had switched off is on No. No and the others take effect when a session starts; between Standard and Dark Mode the change reaches a page that is already open at once, without reloading it. Plain chats always use Standard.`
- `docs/user/profiles.md`: line 19 keeps `**Built-in browser**` in its list; line 28 becomes `- **Built-in browser** is Standard by default; choose Dark Mode for dark pages or No to turn it off. No takes effect when a session starts. **Claude in Chrome** is off by default and only works in the installed app.`
- `CHANGELOG.md`, under `## Unreleased`: `- The built-in browser is now a choice per profile: No, Standard or Dark Mode, which shows web pages dark. Profiles that had it on are on Standard, profiles that had it off are on No.`

## Files

Owned (no other slice edits them): `src/main/browser/appearance.ts`, `scripts/probe-browser-dark.mjs`, `scripts/fixtures/browser-dark/**`, `tests/browserMode.test.ts`, `tests/browserDark.test.ts`.

Edited, one concern each: `src/shared/browser.ts` (B1, B5.2), `src/shared/contracts.ts` (`BrowserMode`, `BROWSER_MODES`; `Profile.browserEnabled` replaced by `browserMode`; the `NewProfile`/`ProfileChanges` pick; the one non-add-only edit, no other
open slice reads the field: `grep -rn browserEnabled src` lists exactly the files below), `src/main/profiles/store.ts` and `migrateV1.ts` (B2), `src/main/ipc/profiles.ts` (B3, B5.6), `src/main/browser/pages.ts` (B5.3, B5.4), `src/main/browser/instance.ts` (B5.1, B5.5),
`src/main/sessions/manager.ts:2279` (B4), the renderer files of B6, the tests named in Tests, `tests/fakes/fakeBrowserHost.ts`, `docs/user/browser.md`, `docs/user/profiles.md`, `CHANGELOG.md`, `docs/SDK-FACTS.md` (B0). Shared one-liners: `docs/slices/STATUS.md` (row 155),
`docs/slices/README.md` (table row), `DECISIONS.md` (the six decisions, at release).

## Done when

README rules 1-5; the probe passed and its results are in `docs/SDK-FACTS.md`; `npm test`, `npm run typecheck`, `npm run build`; the mutation ran red then green; the smoke passed; the STATUS row is `done`; the review by `claunes-reviewer` returned LAND; then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (B0: the CDP calls are probed first.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
