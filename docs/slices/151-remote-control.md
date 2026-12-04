---
slice: 151
title: Remote Control for sessions
parts: 151a, 151b, 151c
depends: 122a, 63
notWith: 150a
owns.151a: scripts/probe-remote-control-core.ts, tests/probeRemoteControl.test.ts
edits.151a: scripts/probe-remote-control.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md
owns.151b: src/main/sessions/remoteControl.ts, tests/{remoteControlLaunch,remoteControlSetup,remoteControlManager,profilesRemoteControl}.test.ts
edits.151b: src/main/setups/options.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/profiles/store.ts, src/main/profiles/migrateV1.ts, src/main/ipc/profiles.ts, src/shared/contracts.ts, CLAUDE.md, docs/SDK-FACTS.md, docs/slices/STATUS.md, tests/{sessionsRunFiles,sessionsSetup,setupsOptions,chatManager,overviewTitles,usageRun,sessionsManager}.test.ts
owns.151c: src/renderer/src/profiles/remoteControlSwitch.ts, src/renderer/src/profiles/RemoteControlConfirm.tsx, tests/{profilesRemoteControlSwitch,profilesRemoteControlConfirm}.test.ts
edits.151c: src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/profiles/ProfileScreen.tsx, src/renderer/src/profiles/validation.ts, src/renderer/src/accounts/provider.ts, src/renderer/src/styles.css, tests/{accountsProvider,profilesValidation,profilesProviderForm,accountsProviderView}.test.ts, docs/slices/STATUS.md
---

# Slice 151: Remote Control for sessions

`queued`, released by waldo 2026-12-04 (decisions 1668-1684: P1-P10 below are 1668-1677, the spec session's defaults D1-D7 are 1678-1684). Depends on: 122a (the probe script A2 this slice extends),
63 (Claude in Chrome: the per-profile switch this slice copies). Never beside 150a (both edit `manager.ts` and `singleton.ts`). Decisions followed: 16, 39, 62, 63, 65, 80,
581, 606-615, 1417-1441 (122). Owns: see the frontmatter.

## Goal

A profile gets a switch "Remote Control" (default off, confirmed when turned on). With it on, every real session of that profile starts the Claude CLI's own Remote Control
bridge, so the Claude mobile app (tab Code) and claude.ai/code can attach to the session that runs on this Mac. With it off, no Claude process Claunes starts can start the
bridge, whatever else is configured.

Out of scope, by name: a per-session or per-account switch (P1); a chip, a session address or a QR code in the chat (P6); keeping the Mac awake for the bridge (P4); showing or
answering phone-sent messages in a new way (what the stream does with them is probed in 151a and written down only); starting or stopping the bridge in a running session
(`/remote-control`, a control request: the setting is read at launch); `claude remote-control` server mode; the `--remote-control` flag route (probed only, P3); Remote Control of
Codex and Copilot sessions; changing `claude` processes of the terminal tab; the remote host feature of slice 122 (a switch on a client Mac does not reach a host's profile
differently from any other profile field).

## Verified against the code (2026-12-04, commit b2c1076)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Every Claude session is a child `claude` started through the SDK `query()`; `launch()` builds its `Options` | `src/main/sessions/manager.ts:2213` (`setup`), `:2246-2252` (`pathToClaudeCodeExecutable`, `includePartialMessages`) | The bridge can only be switched through settings or argv at launch (D1) |
| The SDK `Settings` has `remoteControlAtStartup?: boolean` ("Start Remote Control bridge automatically each session") and `disableRemoteControl?: boolean` ("Disable Remote Control (claude.ai/code, `claude remote-control`, `--remote-control`/`--rc`, auto-start, and the in-session toggle). Typically set in managed settings.") | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:10121-10123`, `:7979-7981`, both inside `export declare interface Settings` (`:7413`); `Options.settings?: string \| Settings` at `:2407`; SDK 0.3.327 | Both keys are typed settings; they travel in the run-file settings (decision 80) |
| The docs describe auto-start for "every interactive session"; `remoteControlAtStartup: true` in project or local settings is ignored; plans Pro, Max, Ultra, Team, Enterprise (Team and Enterprise: an Owner enables it); claude.ai login only, no API key; no gateway or `ANTHROPIC_BASE_URL`; not with Zero Data Retention or HIPAA; the transcript is stored on Anthropic's servers while connected; the local process must stay running | `https://code.claude.com/docs/en/remote-control`, read 2026-12-04 (the last third of the page came back as a summary, not verbatim) | The hint text (B3.3) names the plan and login. Whether a **headless** SDK session starts the bridge is NOT in the docs: step 1 (151a) |
| The bundled CLI is 2.1.327 and has `claude remote-control` (options `--name`, `--spawn`, `--continue`, `--session-id`, `--settings`) and `--remote-control [name]` ("Start an interactive session with Remote Control enabled") | `node_modules/@anthropic-ai/claude-agent-sdk-darwin-x64/claude --version` and `remote-control --help` on a scratch `HOME`/`CLAUDE_CONFIG_DIR` (2026-12-04); `docs/SDK-FACTS.md:976` | 151a copies these lines into SDK-FACTS. `--remote-control` says "interactive": the flag route may not work headless (probe B) |
| The name `remoteControlAtStartup` also sits in two lists of the minified binary, next to `autoUploadSessions` and `copyFullResponse` (what the lists are is NOT verified), and the docs say `/config` "Enable Remote Control for all sessions" is the same setting | `strings -a node_modules/@anthropic-ai/claude-agent-sdk-darwin-x64/claude \| grep -o '.\{80\}remoteControlAtStartup.\{80\}'` (2026-12-04) | The account's `/config` may be a second source that is not in the run file: P9 needs probe C to show that `disableRemoteControl` wins over it |
| `sessionSetupContent` is pure and its tests assert `settings` with `toEqual` (`{}` and the telemetry shapes) | `src/main/setups/options.ts:208-292`; `tests/setupsOptions.test.ts:133-172,204` | The bridge keys are NOT added there. They are merged in `sessionSetupOptions` (the function that writes the run file), so those tests stay as they are |
| `sessionSetupOptions` writes `settings` and the MCP configs as 0600 files and passes the settings **path**; it is the one place every settings run file is made | `src/main/setups/options.ts:194-205`; `src/main/setups/runFiles.ts:78-100`; decision 80 | Merge the bridge key here. No settings object ever becomes argv |
| Five code paths start a `claude` with `sessionSetupOptions`: the session (`setupOptions`), the command-list run, the chat, the title run and the usage run | `manager.ts:2213`, `:1153`, `:2298`, `:2319`, `:2328`; `src/main/overview/titles.ts:82`; `src/main/usage/usageRun.ts:83` | The default (no `remoteControl` input) is "off": all five get `disableRemoteControl: true` unless a real session passes `remoteControl: true` (P9, D2) |
| `buildSessionEnv` keeps only the allow-listed variables and refuses `CLAUDE_CODE_*`, `ANTHROPIC_BASE_URL` and every credential name | `src/main/profiles/env.ts:11-24`, `:89-97` | `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, `CLAUDE_CODE_DISABLE_FEATURE_FLAGS` and a gateway URL cannot reach a session, so none of them silently blocks the bridge; the login is the account's claude.ai login (decision 16) |
| `launch()` knows `profile`, `chat` and `resume`; the Chrome flag is decided there and its text goes through `this.notice(live, level, text)`; nested children and scheduled runs reach `launch()` through `startSession` with their parent's or schedule's profile | `manager.ts:2180-2237`; `docs/slices/63-claude-in-chrome.md` (B1-B4); decision 581 | Decide the bridge in `launch()`, before `setup` is built (`setup` is made at `:2213`, the Chrome flag only at `:2228`) |
| `chromeAllowed` is a `SessionManagerDeps` field set in `singleton.ts` | `manager.ts:207-208`; `singleton.ts:135-137` | `remoteControlAllowed` is a second dep set the same way |
| A test copy is `CLAUNES_TEST_COPY=1` or `CLAUNES_FAKE_SDK=1` | `src/shared/testCopy.ts:10-12` | `remoteControlAllowed = !isTestCopy(process.env)` (P5) |
| A profile setting is a field of the profile in `profiles.json`: type, default in `create`, copy in `update` and `hydrate`, validation in `parseNewProfile`; no DB migration | `src/shared/contracts.ts:162,170`; `src/main/profiles/store.ts:172,202,256`; `src/main/profiles/migrateV1.ts:28`; `src/main/ipc/profiles.ts:61-64` | `remoteControlEnabled` follows `chromeEnabled` line by line |
| The profile form: Chrome switch (checkbox with `role="switch"`, label, hint), the screen row, the blank values, the save body, the hidden fields for Codex and Copilot accounts | `ProfileForm.tsx:58,316-324`; `ProfileScreen.tsx:59,91-95`; `validation.ts:15,32`; `src/renderer/src/accounts/provider.ts:50,54,123` | 151c copies these places; the switch is hidden for a Codex or Copilot account |
| An inline confirm already exists as `role="alertdialog"` markup with two buttons | `src/renderer/src/theme/ThemeEditor.tsx:233-245` | The confirm of P7 is a small component of the same shape (own CSS class) |
| `translate` returns `[]` for a message type it does not know | `src/main/sessions/translate.ts:119-120` | A new system message the bridge may add cannot break a session; one test proves it |
| `bypassPermissions` is never offered | `manager.ts:368-372` | A phone-sent prompt meets the session's normal permission rules; nothing to add here |
| The bridge's own `caffeinate` was seen in the CLI code but not in a headless run | `docs/slices/46-keep-mac-awake.md:24` | P4: slice 46 is untouched; the probe only records `pmset` (fact for a later slice) |
| The probe A2 exists (live only, `--live <scratch>`, one string prompt, records subtypes and init field names); the helpers `refuseInSession`, `checkRemotePath`, `refuseHome`, `report` and `bin` are in place; `PromptQueue` takes `push` and `close` | `scripts/probe-remote-control.ts:1-80`; `scripts/probe-panel-common.ts:13,108`; `scripts/probe-remote-common.ts`; `src/main/sessions/input.ts:7-34` | 151a extends it. A string prompt ends the process after the first turn, so a hold needs a `PromptQueue` |
| `docs/SDK-FACTS.md:977` says the A1/A2 live run was never made | `docs/SDK-FACTS.md:977` | The whole slice stands on the M1 run of step 1 |
| Slice 150a is in progress and edits `manager.ts`, `singleton.ts` and `contracts.ts`; 149 edits `src/main/remote/**` only | `docs/slices/STATUS.md` rows 149a, 150a; frontmatter of `150-prompt-suggestions.md` | `notWith: 150a`; no overlap with 149 |

## Behaviour

### Step 1: the probe (151a, before any code of 151b)

The unknown behind the whole slice: does a headless `claude` (the SDK `query()`, as Claunes runs it) start the bridge when `remoteControlAtStartup` is set, and does
`disableRemoteControl` keep it off when something else turns it on? 151a extends `scripts/probe-remote-control.ts` (the helpers in the new
`scripts/probe-remote-control-core.ts`, which a test imports) and waldo runs it live (M1). The coder runs only the fixture mode and stops there.

**Routes** (one run each; the first positional argument after `--live` stays the scratch folder as today):

| Route | Options of the run | Question it answers |
|---|---|---|
| `setting` | run-file settings `{"remoteControlAtStartup":true}` | A: does a headless session start the bridge from the setting? |
| `flag` | `extraArgs: { 'remote-control': null }`, no settings file | B: does the flag work headless? (information; this slice does not use it) |
| `plain` | no settings, no `extraArgs` | baseline; with the account's `/config` setting on, it shows the "something else turns it on" case |
| `disabled` | run-file settings `{"disableRemoteControl":true}` | C: does the disable key beat that other source? R: does a session with it run normally (a `result` that is not an error)? |

**Run**: `query()` with `prompt` = a `PromptQueue` holding one user message `Reply with the word ok.`; `persistSession: false`; `env` from `buildSessionEnv()`; `settingSources: []`;
`pathToClaudeCodeExecutable: bin`. After the first `result` the run stays open for `--hold <seconds>` (default 90, minimum 0, maximum 600), then `queue.close()`.
During the hold the probe prints to stderr `probe: check claude.ai/code and the Claude app (Code tab) now: is a session of this Mac listed? Send one message from the phone if it is.`
After the hold it reads one line from stdin on a terminal (`listed? [y/n/skip]`; no terminal: `skip`).

**Printed** (one JSON line through `report()`, probe `A2`): `{ probe: 'A2', ok, facts: { route, subtypes, initFieldNamesWithRemoteOrBridge, typesAfterResult, resultOk, listedByUser, caffeinateAssertions, holdSeconds } }`.
`typesAfterResult` is a map from `type` or `type/subtype` to a count of the messages that arrived after the first `result` (what the stream does with phone-sent turns; names only, never a text).
`caffeinateAssertions` is the number of lines with `caffeinate` in `pmset -g assertions` taken once, midway through the hold (`null` off macOS or when `pmset` fails). `ok` is `resultOk`.
Never printed: the prompt, an answer, a session address, a token. A run in a Claunes session or with `CLAUDECODE` set is refused (`refuseInSession`); a scratch or config dir near a real home is refused (exit 2, as today).

**Fixture mode** (`--fixture`, no login, nothing spawned): prints, for each route, `route`, `settingsKeys`, `extraArgKeys` and the `argvExposure()` text of the options it builds, then one line `fixture: ok`.
It proves that no settings object reaches argv and writes nothing outside a scratch folder.

**Gate for 151b and 151c.** After M1, `docs/SDK-FACTS.md` section "Remote Control (slice 151)" holds the five JSON lines and waldo's verdict. 151b starts only when:

- **G1** route `setting`: `listedByUser: 'y'` and `resultOk: true` (a headless session started the bridge from the setting);
- **G2** route `disabled` with the account's `/config` setting on: `listedByUser: 'n'` and `resultOk: true`, and route `plain` under the same condition `listedByUser: 'y'` (the control: the other source is real, and the disable key beats it).

If G1 fails, stop and report to waldo: the route would have to change (flag route or another design) and that is a new spec decision. If G2 fails, stop and report: "off means off" (P9) cannot be done with
`disableRemoteControl` and needs another answer. Never improvise another route.

### Part 151b: main process

**B1 Profile field `remoteControlEnabled`.** `Profile.remoteControlEnabled?: boolean` (absent = off), added to the `NewProfile` Pick. `ProfileStore.create`: `input.remoteControlEnabled ?? false`;
`update`: copied when defined; `hydrate`: `p.remoteControlEnabled ?? false`; `StoredProfile` in `migrateV1.ts` gets the optional field. `parseNewProfile` in `src/main/ipc/profiles.ts` accepts only a boolean:
`"remoteControlEnabled" must be true or false.` (a `ProfileError`, like `chromeEnabled`). A profile on a Codex or Copilot account keeps the field untouched (the form never sends it, B6 of 151c).

**B2 Which session gets the bridge (`src/main/sessions/remoteControl.ts`).**

```
remoteControlLaunch({ chat, enabled, allowed }) -> 'off' | 'on' | 'skipped'
```

`chat` or not `enabled` -> `'off'`; `enabled` and `allowed` -> `'on'`; `enabled` and not `allowed` -> `'skipped'`. `remoteControlAllowed(env)` is `!isTestCopy(env)` (P5). In `launch()` (before `setup` is built):
`const rc = remoteControlLaunch({ chat, enabled: profile?.remoteControlEnabled === true, allowed: this.deps.remoteControlAllowed === true })`. A session of a deleted profile (`profileGone`, `profile` undefined) is `'off'`.
`setupOptions(...)` gets one more argument `remoteControl: boolean` (`rc === 'on'`); the command-list run (`manager.ts:1153`), the chat, the title run and the usage run pass nothing.
Nested children and scheduled runs reach `launch()` with their profile and follow the same rule (P2); a resume runs `launch()` again and reads the profile's value at that moment (D1).

**B3 The settings (`sessionSetupOptions`).** `SessionSetupInput` gets `remoteControl?: boolean`. After `sessionSetupContent` returns `settings`, and before the run file is written:

1. `on = input.remoteControl === true && (input.purpose === undefined || input.purpose === 'session')` (a title, bare or chat purpose is never `on`, whatever the caller passes).
2. A copy of `settings` (or `{}`) without the keys `remoteControlAtStartup` and `disableRemoteControl` (they may come from the shared `~/.claude/settings.json`; `injectable()` stays as it is).
3. `on`: add `remoteControlAtStartup: true`. Not `on`: add `disableRemoteControl: true`.
4. Write that object as the run file settings. The settings file now always exists, so `Options.settings` is always a path.

Nothing else in the settings changes (telemetry override, plugin configs, `disableAllHooks` of a chat stay).

**B4 Notices (`launch()`, through `this.notice`, once per launch, after the setup is built).** Exact texts, constants in `remoteControl.ts`:

- `rc === 'on'`: info, `REMOTE_CONTROL_NOTICE` = `Remote Control requested for this session. Open the Claude app and tap Code. It needs a claude.ai Pro, Max, Team or Enterprise login.`
- `rc === 'skipped'`: info, `REMOTE_CONTROL_SKIPPED_TEXT` = `Remote Control is on for this profile, but this is a test copy and left it off.` (D3)
- `rc === 'off'`: no notice.

**B5 Wiring.** `SessionManagerDeps.remoteControlAllowed?: boolean`; `singleton.ts` sets `remoteControlAllowed: remoteControlAllowed(process.env)` next to `chromeAllowed`. No Windows exclusion (D7).

**B6 CLAUDE.md.** One bullet is added to "Safety rules" (P10), text in Interfaces.

**B7 Existing tests.** After B3, run `npm test`. A test that fails only because a run-file settings object now holds `disableRemoteControl: true` (or, for a title or usage run, now has a settings file) is fixed by
expecting that key; no production code changes for it. Expected: the tests of the frontmatter list. Any other failure: stop and report.

### Part 151c: renderer

**B8 Form switch (`ProfileForm.tsx`).** `ProfileFormValues.remoteControlEnabled: boolean` (`validation.ts`: blank = `false`; `initial()` = `profile.remoteControlEnabled ?? false`; `profileSaveBody` sends it).
A `label.field.row` after the Chrome switch, hidden when `hiddenProfileFields(provider)` holds `'remoteControlEnabled'` (Codex and Copilot accounts; add the name to `HiddenProfileField` and to the list at `provider.ts:54`):

- label: `Remote Control`
- hint: `Lets the Claude mobile app and claude.ai/code attach to sessions of this profile. Needs a claude.ai login on a Pro, Max, Team or Enterprise plan, and the Mac must stay awake. Takes effect when a session starts or resumes. Off also blocks any other Remote Control setting for these sessions.`

**B9 Confirm (`remoteControlSwitch.ts`, `RemoteControlConfirm.tsx`).** Pure state `{ value: boolean, confirming: boolean }` and `remoteControlSwitch(state, action)` with actions `'check'`, `'uncheck'`, `'confirm'`, `'cancel'`:

| State | Action | Result |
|---|---|---|
| value false | `check` | `{ value: false, confirming: true }` (the switch does not turn on yet) |
| confirming | `confirm` | `{ value: true, confirming: false }` |
| confirming | `cancel` | `{ value: false, confirming: false }` |
| value true | `uncheck` | `{ value: false, confirming: false }` (no confirm when turning off) |
| any other | any other | the state, unchanged |

While `confirming`, the form shows `RemoteControlConfirm`: an element with `role="alertdialog"`, `aria-label="Turn on Remote Control"`, class `profile-confirm`, the paragraph
`Turn on Remote Control for this profile? While a session is connected, its conversation is stored on Anthropic's servers, and anyone signed in to this claude.ai account in the Claude app can send prompts and answer tool prompts.`
and two buttons: `Turn on` (class `button primary`, type `button`) and `Cancel` (class `button`, type `button`). One block of `.profile-confirm` CSS is appended to `src/renderer/src/styles.css` (padding, border and gap as `.theme-editor-confirm` has).
Saving the form while `confirming` saves the unchanged value (the switch is still off).

**B10 Profile screen.** After the Chrome row: `<dt>Remote Control</dt><dd>On for sessions of this profile</dd>` or `<dd>Off</dd>`, shown only for a Claude account (same condition as `showBrowser`, `ProfileScreen.tsx:59`).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface Profile {
  /** Slice 151 (P1): sessions of this profile start the Remote Control bridge. Absent = off. */
  remoteControlEnabled?: boolean
}
export type NewProfile = Pick<Profile, 'name' | 'color' | 'icon'> &
  Partial<Pick<Profile, /* …existing… */ 'remoteControlEnabled'>>

// src/main/sessions/remoteControl.ts
export const REMOTE_CONTROL_NOTICE: string
export const REMOTE_CONTROL_SKIPPED_TEXT: string
export type RemoteControlLaunch = 'off' | 'on' | 'skipped'
export function remoteControlLaunch(input: { chat: boolean; enabled: boolean; allowed: boolean }): RemoteControlLaunch
export function remoteControlAllowed(env: Record<string, string | undefined>): boolean
/** The two keys that decide the bridge, as `sessionSetupOptions` merges them (B3 steps 2-3). Never changes its input. */
export function withRemoteControlSettings(settings: Record<string, unknown> | undefined, on: boolean): Record<string, unknown>

// src/main/setups/options.ts
export interface SessionSetupInput extends SetupContentInput {
  /** Slice 151 (B3): the session asks for the bridge. Honoured only for the session purpose; everything else gets `disableRemoteControl: true`. */
  remoteControl?: boolean
}

// src/main/sessions/manager.ts
export interface SessionManagerDeps {
  /** Slice 151 (P5): false in a test copy; only then may a session start the bridge. */
  remoteControlAllowed?: boolean
}
// private setupOptions(sessionId, profile, account, loginShellPath, accountServers = {}, remoteControl = false)

// scripts/probe-remote-control-core.ts (151a)
export type RouteName = 'setting' | 'flag' | 'plain' | 'disabled'
export const ROUTES: readonly RouteName[]
export interface ProbeArgs { mode: 'live' | 'fixture'; scratch?: string; route: RouteName; holdSeconds: number }
export function parseArgs(argv: string[]): ProbeArgs | { error: string }
export function routeOptions(route: RouteName, input: { scratch: string; configDir: string; runFiles: RunFiles; env: Record<string, string> }): Partial<Options>
export function summarise(messages: ReadonlyArray<Record<string, unknown>>): { subtypes: string[]; initFieldNamesWithRemoteOrBridge: string[]; typesAfterResult: Record<string, number>; resultOk: boolean }
```

`remoteControlSwitch.ts`:

```ts
export interface RemoteControlSwitchState { value: boolean; confirming: boolean }
export type RemoteControlSwitchAction = 'check' | 'uncheck' | 'confirm' | 'cancel'
export function remoteControlSwitch(state: RemoteControlSwitchState, action: RemoteControlSwitchAction): RemoteControlSwitchState
```

CLAUDE.md bullet (151b, after the built-in browser bullet):

```
- Remote Control (slice 151): the bridge is the `claude` child's own connection to Anthropic, off unless the profile's switch is on, and then only in a real copy (never with
  `CLAUNES_TEST_COPY=1` or `CLAUNES_FAKE_SDK=1`). It stores the session's conversation on Anthropic's servers and takes prompts from another device. Every Claude process Claunes starts gets
  `disableRemoteControl: true` from `sessionSetupOptions` unless a real session's switch is on; never read, log or copy a session address or token of the bridge.
```

## Decisions

Decisions already numbered that this spec follows: 16 (nothing outranks the login), 39 (session-level settings override), 62-65, 80 (secrets and settings only through run files), 581 (a nested session runs on its parent's
profile), 606-615 (slice 63, the per-profile switch), 1417-1441 (slice 122: Remote Control only probed, which this slice follows up).

Choices waldo made on 2026-12-04:

- **1668** (P1) The switch is per profile (`remoteControlEnabled` in `profiles.json`), default off, like Chrome. Not per session, not per account.
- **1669** (P2) Every launch of a real Claude session of that profile gets the bridge: project sessions, nested children and scheduled runs. Never a plain chat, a title run, a usage run or the command-list run.
- **1670** (P3) The probe comes first: 151a (extended probe A2, waldo's live run M1) gates 151b and 151c. Only the setting route is implemented; the flag route is probed for information.
- **1671** (P4) Slice 46 (keep the Mac awake) is not changed. The hint says the Mac must stay awake.
- **1672** (P5) Any real copy may start the bridge (the installed app and a `builds/<stamp>/` copy); never a test copy (`CLAUNES_TEST_COPY=1` or `CLAUNES_FAKE_SDK=1`).
- **1673** (P6) The only cue in Claunes is one info notice per launch (B4). No chip, no address, no QR code.
- **1674** (P7) Turning the switch on asks for a confirmation (B9); turning it off does not.
- **1675** (P8) The switch is called "Remote Control".
- **1676** (P9) Off means off: a session of a profile with the switch off, and every other Claude process Claunes starts, gets `disableRemoteControl: true` and no `remoteControlAtStartup`; the key is also stripped from the shared
  `~/.claude` settings. It stands or falls with probe G2.
- **1677** (P10) CLAUDE.md gets one safety bullet (Interfaces).

Defaults the spec session chose without asking (released with the spec):

- **1678** (D1) The switch is read at launch and resume only; a running session keeps what it started with (the setting has no live toggle in the SDK; `applyFlagSettings` is not used).
- **1679** (D2) The hard off sits in `sessionSetupOptions`, the one function every `claude` session start goes through, so it also covers the chat, title, usage and command-list runs (the CLI's `/config` value could otherwise
  register a remote session for a title run).
- **1680** (D3) A test copy with the switch on shows `REMOTE_CONTROL_SKIPPED_TEXT`, like slice 63's `CHROME_SKIPPED_TEXT`.
- **1681** (D4) The switch and its screen row are hidden for Codex and Copilot accounts.
- **1682** (D5) If G1 or G2 fail, the slice stops (no fallback route is built).
- **1683** (D6) The notice only says the bridge was requested: nothing in the stream is known to report that it connected.
- **1684** (D7) No Windows exclusion: the bridge has no native host or global state; the `pmset` line of the probe is macOS only.

## Tests (Red first)

### 151a (`tests/probeRemoteControl.test.ts`, no login, temp dirs only)

1. `routeOptions('setting', …)`: `options.settings` is a string path under `<scratch>/run/probe-rc/settings.json`; the file parses to `{ remoteControlAtStartup: true }`, mode `0o600`; `options.extraArgs` is `undefined`.
2. `routeOptions('flag', …)`: `options.extraArgs` equals `{ 'remote-control': null }`; `options.settings` is `undefined`.
3. `routeOptions('disabled', …)`: the settings file parses to `{ disableRemoteControl: true }`.
4. `routeOptions('plain', …)`: no `settings`, no `extraArgs`.
5. For all four routes `argvExposure(options)` (from `src/main/setups/argv.ts`) shows no `remoteControlAtStartup` and no `disableRemoteControl` text: the keys live in the file only.
6. `parseArgs(['--live', scratch, '--route', 'setting', '--hold', '30'])` returns `{ mode: 'live', scratch, route: 'setting', holdSeconds: 30 }`; `parseArgs(['--fixture'])` returns mode `fixture`;
   `['--live', scratch, '--route', 'bogus']`, `['--live', scratch, '--hold', '601']`, `['--live', scratch, '--hold', '-1']` and `[]` each return `{ error }`.
7. `summarise([...])` on a fixture list (system init with a key `remote_control_x`, an assistant message, a `result` `is_error: false`, then a `user`, an `assistant` and a `system/foo`): `subtypes` `['init','foo']`,
   `initFieldNamesWithRemoteOrBridge` `['remote_control_x']`, `typesAfterResult` `{ user: 1, assistant: 1, 'system/foo': 1 }`, `resultOk` true.
8. The live entry refuses inside a session: `run(['--live', scratch], { CLAUNES_AGENTS_SESSION: '1', PROBE_CONFIG_DIR: cfg })` resolves to a non-zero code and spawns nothing; `run(['--fixture'], {})` resolves to `0` and prints `fixture: ok` (`run` is exported from `probe-remote-control.ts`).
9. A scratch or config dir inside a real home (`~/.claude`, built from `homedir()` only as a string, never read) makes `run` exit 2.

**Mutation (151a):** make the `disabled` route write `{ remoteControlAtStartup: false }` instead of `{ disableRemoteControl: true }`; test 3 must fail. Revert.

### 151b

`tests/remoteControlLaunch.test.ts`
1. `remoteControlLaunch` for the eight `(chat, enabled, allowed)` combinations: `'on'` only for `(false, true, true)`; `'skipped'` only for `(false, true, false)`; `'off'` for the other six.
2. `remoteControlAllowed({ CLAUNES_TEST_COPY: '1' })` false; `{ CLAUNES_FAKE_SDK: '1' }` false; `{}` true.
3. `REMOTE_CONTROL_NOTICE` and `REMOTE_CONTROL_SKIPPED_TEXT` equal the strings of B4 exactly.
4. `withRemoteControlSettings({ a: 1, remoteControlAtStartup: true }, false)` is `{ a: 1, disableRemoteControl: true }`; `({ disableRemoteControl: true }, true)` is `{ remoteControlAtStartup: true }`; `(undefined, true)` is `{ remoteControlAtStartup: true }`; the input object is not changed.

`tests/remoteControlSetup.test.ts` (`sessionSetupOptions` with a recording `RunFiles`, as `tests/setupsOptions.test.ts` builds it)
5. `remoteControl: true`, purpose session: the written settings hold `remoteControlAtStartup: true` and no `disableRemoteControl`; `options.settings` is the written path.
6. `remoteControl` absent and `false`: the written settings hold `disableRemoteControl: true` and no `remoteControlAtStartup`.
7. Shared `settings.json` with `remoteControlAtStartup: true`, switch off: the written settings hold `disableRemoteControl: true` and no `remoteControlAtStartup` (P9).
8. Shared `settings.json` with `disableRemoteControl: true`, switch on: the written settings hold `remoteControlAtStartup: true` and no `disableRemoteControl`.
9. Purposes `title`, `bare` and `chat` with `remoteControl: true`: `disableRemoteControl: true` (never on).
10. The telemetry override and the `pluginConfigs` of the account stay in the settings with the bridge key added; `argvExposure(options)` shows neither bridge key.

`tests/remoteControlManager.test.ts` (the harness `createHarness`, as `tests/sessionsChromeManager.test.ts`; read the run file with `h.runFile(id, 'settings.json')`)
11. Profile on, `remoteControlAllowed: true`: a started session's settings hold `remoteControlAtStartup: true`; its events hold the info notice `REMOTE_CONTROL_NOTICE` exactly once; after `closeRun` and a resume it holds it again (once per launch).
12. Profile on, `remoteControlAllowed` false: settings hold `disableRemoteControl: true`; the notice is `REMOTE_CONTROL_SKIPPED_TEXT`.
13. Profile off: `disableRemoteControl: true`; no Remote Control notice.
14. A plain chat of an account (started as `tests/chatManager.test.ts` does): `disableRemoteControl: true`, no notice.
15. A nested child started from a session of a profile that is on (as the nested test of `sessionsChromeManager.test.ts`): `remoteControlAtStartup: true`.
16. A scheduled run of a profile that is on: `remoteControlAtStartup: true`.
17. The command-list run of a profile that is on (the slash menu's list): its run file holds `disableRemoteControl: true`.
18. A resume whose profile is gone: `disableRemoteControl: true`, no Remote Control notice.
19. A stream message `{ type: 'system', subtype: 'remote_control_state' }` from the fake SDK: no event, no thrown error, the session stays `working` then `idle` as for any other turn.

`tests/profilesRemoteControl.test.ts`
20. `ProfileStore.create` without the field stores `remoteControlEnabled: false`; with `true` stores `true`; `update({ remoteControlEnabled: true })` changes only that field; a `profiles.json` written before this slice hydrates to `false`.
21. `parseNewProfile({ …, remoteControlEnabled: 'yes' })` throws `"remoteControlEnabled" must be true or false.`; `true` and `false` pass.

**Mutation (151b):** in `remoteControlAllowed`, return `true` always (or in `launch()`, pass `allowed: true`); test 2 (and 12) must fail. A second mutation, checked once: in `sessionSetupOptions` keep the shared `remoteControlAtStartup` under off; test 7 must fail. Revert both.

### 151c

`tests/profilesRemoteControlSwitch.test.ts` (static markup, the mocks of `tests/profilesChromeSwitch.test.ts`)
22. A new profile's form shows the label `Remote Control` with the hint of B8, and its switch is unchecked; a profile with `remoteControlEnabled: true` shows it checked.
23. A profile on a Codex account (and one on a Copilot account) shows no Remote Control switch; `hiddenProfileFields('codex')` and `('copilot')` hold `'remoteControlEnabled'`, `('claude')` is `[]`.
24. The profile screen shows `<dt>Remote Control</dt><dd>On for sessions of this profile</dd>` for true and `<dd>Off</dd>` for false and absent; nothing for a Codex account.
25. `blankProfileValues(null).remoteControlEnabled` is `false`; `profileSaveBody` carries `remoteControlEnabled` unchanged.
26. `remoteControlSwitch`: each row of the table in B9 (`check` from off gives `{ value: false, confirming: true }`; `confirm` gives `{ value: true, confirming: false }`; `cancel` gives `{ value: false, confirming: false }`; `uncheck` from on gives
    `{ value: false, confirming: false }`; `confirm` without `confirming` and `uncheck` from off change nothing).

`tests/profilesRemoteControlConfirm.test.ts`
27. `RemoteControlConfirm` markup holds `role="alertdialog"`, `aria-label="Turn on Remote Control"`, the paragraph of B9 word for word, and the buttons `Turn on` and `Cancel`; with the form in the confirming state the switch still reads unchecked.

Existing tests fixed for the new field only: `tests/{accountsProvider,profilesValidation,profilesProviderForm,accountsProviderView}.test.ts`.

**Mutation (151c):** let `remoteControlSwitch` set `value: true` on `check`; test 26 must fail. Revert.

## Smoke

Scratch `CLAUNES_HOME` and `--user-data-dir`, the fake SDK, `Test-*` profiles only; set `CLAUNES_HOME` on the launch command itself. `scripts/smoke.sh` does all three (a test copy: yellow banner, `TEST COPY` in the title).
Never the installed app, `/Applications` or the running copy.

- **S1 (151b)**: `CLAUNES_HOME=<scratch> scripts/smoke.sh`, then read the profile file the smoke made: a `Test-RC` profile created with `remoteControlEnabled: true`; start a session in the app; the session's run file
  (`<scratch>/run/<id>/settings.json`, read while the session runs) holds `"disableRemoteControl":true` and no `remoteControlAtStartup` (a test copy); the chat shows the info notice
  `Remote Control is on for this profile, but this is a test copy and left it off.` once.
- **S2 (151c)**: in the same test copy, open the profile form of `Test-RC`: the switch `Remote Control` is on; uncheck it, then check it: the confirm with `Turn on` and `Cancel` appears and the switch stays off until `Turn on`;
  `Cancel` leaves it off. Save and open the profile screen: `Remote Control` shows `On for sessions of this profile` or `Off` as chosen.
- **S3**: a `Test-*` profile on a Codex account shows no Remote Control switch and no screen row.
- **S4 (151a)**: `node out/probe/remote-control.mjs --fixture` (built with the `rolldown` line of the script header) prints the four routes and `fixture: ok`, exit 0, and writes nothing outside its scratch folder.

### Manual steps for waldo

- **M1 (before 151b starts; from a normal Terminal window, never from a session)**: use a `Test-*` account in a scratch `CLAUNES_HOME` that is logged in on an eligible plan (the setup of 122a's M2). Build the probe as its header says, then run
  `PROBE_CONFIG_DIR=<config dir of the account> node out/probe/remote-control.mjs --live <scratch> --route setting --hold 90`, look at claude.ai/code and the Claude app (Code tab) during the hold, send one message from the phone, answer `y` or `n`.
  Repeat with `--route flag` and `--route plain` (expect `n` unless `/config` is on). Then, in a Terminal with `CLAUDE_CONFIG_DIR=<that account dir> claude`, open `/config`, set "Enable Remote Control for all sessions" on, quit, and run
  `--route plain` (expect `y`: the control) and `--route disabled` (expect `n`: G2). Set the `/config` value back off afterwards. Paste the five JSON lines and your verdict into `docs/SDK-FACTS.md`, section "Remote Control (slice 151)", then free 151b
  (`node scripts/slice-queue.mjs release 151b` after setting its row to `todo`) only if G1 and G2 hold.
- **M2 (after 151c lands, not blocking)**: in an installed or `builds/` copy, turn the switch on for one profile, start a session, open the Claude app > Code: the session is listed with the computer icon; send a message from the phone and note what Claunes
  shows (the answer goes into SDK-FACTS and may open a follow-up slice for the chip, the address and the keep-awake hold).

## Files

151a: owns `scripts/probe-remote-control-core.ts`, `tests/probeRemoteControl.test.ts`; edits `scripts/probe-remote-control.ts` (exports `run(argv, env): Promise<number>`, uses the core, adds the routes, the hold and the fixture mode; the file calls `run` and `process.exit` only when it is the entry file, `import.meta.url === pathToFileURL(process.argv[1]).href`, so the test can import it), `docs/SDK-FACTS.md`
(new section "Remote Control (slice 151)": the facts of the verification table above, copied, and the fixture result), `docs/slices/STATUS.md` (own row).

151b: owns `src/main/sessions/remoteControl.ts` and `tests/{remoteControlLaunch,remoteControlSetup,remoteControlManager,profilesRemoteControl}.test.ts`; edits `src/main/setups/options.ts` (`SessionSetupInput`, the merge in `sessionSetupOptions`),
`src/main/sessions/manager.ts` (`SessionManagerDeps`, `launch()`, `setupOptions`), `src/main/sessions/singleton.ts` (one dep line), `src/main/profiles/{store,migrateV1}.ts`, `src/main/ipc/profiles.ts`, `src/shared/contracts.ts` (add-only), `CLAUDE.md`
(one bullet), `docs/SDK-FACTS.md` (a line that 151b is built on G1 and G2), the tests of the frontmatter list (expectations only), `docs/slices/STATUS.md`.

151c: owns `src/renderer/src/profiles/{remoteControlSwitch.ts,RemoteControlConfirm.tsx}` and its two tests; edits `ProfileForm.tsx`, `ProfileScreen.tsx`, `validation.ts`, `src/renderer/src/accounts/provider.ts`, `src/renderer/src/styles.css` (one appended block),
the four existing tests named above, `docs/slices/STATUS.md`. Renderer only; no IPC change (the profile channel carries the new field through `NewProfile`).

Shared files: `src/shared/contracts.ts`, `docs/SDK-FACTS.md`, `docs/slices/STATUS.md`, `CLAUDE.md` (exempt from the overlap check). `src/preload` is untouched.

## Done when

Per part: `npm test`, `npm run typecheck` and `npm run build` pass; the part's mutation was shown failing and reverted; its smoke output matches; its `STATUS.md` row is `done`; `claunes-reviewer` returned LAND; then the coder lands on main.
151a first and alone; waldo's M1 then frees 151b (its row stays `blocked (M1: …)` until G1 and G2 are written down); 151c after 151b. M2 does not block anything.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions (the `D<n>` defaults are listed for waldo to strike).
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (step 1 is the probe, and 151b is blocked on it).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app (M1 uses a `Test-*` account in a scratch home, and its `/config` change is made by `claude` itself in that account's dir).
