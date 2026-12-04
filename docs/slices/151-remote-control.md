---
slice: 151
title: Remote Control for sessions
parts: 151a, 151d, 151b, 151c
depends: 122a, 63
owns.151a: scripts/probe-remote-control-core.ts, tests/probeRemoteControl.test.ts
edits.151a: scripts/probe-remote-control.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md
owns.151d: tests/probeRemoteControlSources.test.ts
edits.151d: scripts/probe-remote-control-core.ts, scripts/probe-remote-control.ts, tests/probeRemoteControl.test.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md
owns.151b: src/main/sessions/remoteControl.ts, tests/{remoteControlLaunch,remoteControlSetup,remoteControlManager,profilesRemoteControl}.test.ts
edits.151b: src/main/setups/options.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/profiles/store.ts, src/main/profiles/migrateV1.ts, src/main/ipc/profiles.ts, src/shared/contracts.ts, CLAUDE.md, docs/SDK-FACTS.md, docs/slices/STATUS.md, tests/{sessionsRunFiles,sessionsSetup,setupsOptions,chatManager,overviewTitles,usageRun,sessionsManager}.test.ts
owns.151c: src/renderer/src/profiles/remoteControlSwitch.ts, src/renderer/src/profiles/RemoteControlConfirm.tsx, tests/{profilesRemoteControlSwitch,profilesRemoteControlConfirm}.test.ts
edits.151c: src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/profiles/ProfileScreen.tsx, src/renderer/src/profiles/validation.ts, src/renderer/src/accounts/provider.ts, src/renderer/src/styles.css, tests/{accountsProvider,profilesValidation,profilesProviderForm,accountsProviderView}.test.ts, docs/slices/STATUS.md
---

# Slice 151: Remote Control for sessions

`queued`. First version by Gunter Peeters 2026-12-04 (decisions 1668-1684, recorded as "Gunter for waldo" without asking waldo); revised and released by waldo on 2026-12-04, who
answered every choice (P1-P13 below are decisions 1685-1697; they supersede 1668-1677 and confirm 1678-1684). 151a (the probe) is done (f822230). Depends on: 122a (the probe script A2 this slice extends), 63 (Claude in Chrome:
the per-profile switch this slice copies). Decisions followed: 16, 39, 62, 63, 65, 80, 581, 606-615, 1417-1441 (122), 1657 (scheduled runs excluded, as for prompt suggestions). Owns: see the frontmatter.
Order: 151a (done), 151d, then waldo's live run M1, then 151b, then 151c.

**2026-12-04, waldo:** this slice is Gunter's to build. waldo's builds of 151a and 151d were reverted (the probe files are back to their state before 151a, and the "Remote Control (slice 151)" section of `docs/SDK-FACTS.md` is removed), so every part starts from scratch; all four rows are `blocked (left for Gunter ...)` and Gunter sets a row to `todo` when he starts it. Where this spec says "(done)" or "waldo's live run", read: not done, and Gunter's run.

## Goal

A profile gets a switch "Remote Control" (default off, confirmed when turned on). With it on, every real project session and nested session of that profile starts the Claude CLI's own Remote
Control bridge, so the Claude mobile app (tab Code) and claude.ai/code can attach to the session that runs on this Mac. Scheduled runs never start it. With the switch off, no Claude process
Claunes starts can start the bridge, whatever else is configured (your `/config`, an org default).

Out of scope, by name: a per-session or per-account switch (P1); scheduled runs (P2); a chip, a session address or a QR code in the chat (P6); keeping the Mac awake for the bridge (P4); showing or
answering phone-sent messages in a new way (what the stream does with them is probed and written down only); starting or stopping the bridge in a running session (`/remote-control`, a control
request: the setting is read at launch); `claude remote-control` server mode; the `--remote-control` flag route (probed only, P3); Remote Control of Codex and Copilot sessions; changing `claude`
processes of the terminal tab; the remote host feature of slice 122 (a switch on a client Mac does not reach a host's profile differently from any other profile field).

## Verified against the code (2026-12-04, commit f822230)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Every Claude session is a child `claude` started through the SDK `query()`; `launch()` builds its `Options` | `src/main/sessions/manager.ts:2215` (`setup`), `:2248` (Chrome `extraArgs`) | The bridge can only be switched through settings or argv at launch (1678) |
| The SDK `Settings` has `remoteControlAtStartup?: boolean` ("Start Remote Control bridge automatically each session") and `disableRemoteControl?: boolean` ("Disable Remote Control (claude.ai/code, `claude remote-control`, `--remote-control`/`--rc`, auto-start, and the in-session toggle). Typically set in managed settings.") | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:10121-10123`, `:7979-7981`, both inside `export declare interface Settings` (`:7413`); `Options.settings?: string \| Settings` at `:2407`; SDK 0.3.327 | Both keys are typed settings; they travel in the run-file settings (decision 80) |
| The docs describe auto-start for "every interactive session"; `remoteControlAtStartup: true` in project or local settings is ignored; plans Pro, Max, Ultra, Team, Enterprise (Team and Enterprise: an Owner enables it); claude.ai login only, no API key; no gateway or `ANTHROPIC_BASE_URL`; not with Zero Data Retention or HIPAA; the transcript is stored on Anthropic's servers while connected; the local process must stay running | `https://code.claude.com/docs/en/remote-control`, read 2026-12-04 by the first spec session (the last third of the page came back as a summary, not verbatim) | The hint and notice texts (B4, B8) name the plans, the Owner step and the login. Whether a **headless** SDK session starts the bridge is NOT in the docs: the probe |
| The bundled CLI is 2.1.327 and has `claude remote-control` and `--remote-control [name]` ("Start an interactive session with Remote Control enabled") | `docs/SDK-FACTS.md`, section "Remote Control (slice 151)" (observed by the first spec session on darwin-x64, re-checked on arm64 by the reviewer of 151a) | `--remote-control` says "interactive": the flag route may not work headless (probe B) |
| In the bundled CLI (arm64, 2.1.327), `remoteControlAtStartup` stands in a list with `copyFullResponse`, `autoUploadSessions` and other global-config names; the CLI also knows `remote_control_auto_enable ... because of the org/GB default rather than an explicit remoteControlAtStartup setting`, a `remote_control_policy_lock_reason` for org policy or managed settings, and reads `projectSettings` and `localSettings` `remoteControlAtStartup` with `if(n===!1\|\|o===!1)return{value:!1,source:"project_or_local_false"}` | `strings -a node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude \| grep -o '.\{160\}remoteControlAtStartup.\{160\}'` (2026-12-04, this revision; read, not observed live) | Besides `/config`, an org or feature-flag default can turn the bridge on: P9 forces it off. A `false` in local settings looks like a second off key: 151d probes it as route `local-false` |
| Real sessions start with `settingSources: ['project', 'local']` (title runs `[]`); the landed probe starts every route with `settingSources: []` | `src/main/setups/options.ts:220`, `:289`; `scripts/probe-remote-control-core.ts:70` | The probe does not see what a session sees: 151d gives its routes the session's sources (P3) |
| `sessionSetupContent` is pure and its tests assert `settings` with `toEqual` (`{}` and the telemetry shapes) | `src/main/setups/options.ts:208-292`; `tests/setupsOptions.test.ts:133-172,204` | The bridge keys are NOT added there. They are merged in `sessionSetupOptions` (the function that writes the run file), so those tests stay as they are |
| `sessionSetupOptions` writes `settings` and the MCP configs as 0600 files and passes the settings **path**; it is the one place every settings run file is made | `src/main/setups/options.ts:194-205`; `src/main/setups/runFiles.ts:78-100`; decision 80 | Merge the bridge key here. No settings object ever becomes argv |
| Five code paths start a `claude` with `sessionSetupOptions`: the session (`setupOptions`), the command-list run, the chat, the title run and the usage run | `manager.ts:2215`, `:1153`, `:2298`, `:2319`, `:2328`; `src/main/overview/titles.ts:82`; `src/main/usage/usageRun.ts:83` | The default (no `remoteControl` input) is "off": all five get `disableRemoteControl: true` unless a real session passes `remoteControl: true` (P9, 1679) |
| `buildSessionEnv` keeps only the allow-listed variables and refuses `CLAUDE_CODE_*`, `ANTHROPIC_BASE_URL` and every credential name | `src/main/profiles/env.ts:11-24`, `:89-97` | `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, `CLAUDE_CODE_DISABLE_FEATURE_FLAGS` and a gateway URL cannot reach a session, so none of them silently blocks the bridge; the login is the account's claude.ai login (decision 16) |
| `launch()` knows `profile`, `chat` and `resume`; `setup` is built at `:2215`, but `scheduled = Boolean(summary.scheduleId)` only at `:2222`; the Chrome flag's text goes through `this.notice(live, level, text)`; nested children and scheduled runs reach `launch()` through `startSession` with their parent's or schedule's profile | `manager.ts:2180-2248`; `docs/slices/63-claude-in-chrome.md` (B1-B4); decision 581 | Decide the bridge in `launch()` before `setup` is built; compute `scheduled` there (move the line up, its later use stays) |
| `chromeAllowed` is a `SessionManagerDeps` field set in `singleton.ts` | `manager.ts:207-208`; `singleton.ts:135-137` | `remoteControlAllowed` is a second dep set the same way |
| A test copy is `CLAUNES_TEST_COPY=1` or `CLAUNES_FAKE_SDK=1` | `src/shared/testCopy.ts:10-12` | `remoteControlAllowed = !isTestCopy(process.env)` (P5) |
| A profile setting is a field of the profile in `profiles.json`: type, default in `create`, copy in `update` and `hydrate`, validation in `parseNewProfile`; no DB migration | `src/shared/contracts.ts:162,170`; `src/main/profiles/store.ts:172,202,256`; `src/main/profiles/migrateV1.ts:28`; `src/main/ipc/profiles.ts:61-64` | `remoteControlEnabled` follows `chromeEnabled` line by line |
| The profile form: Chrome switch (checkbox with `role="switch"`, label, hint), the screen row, the blank values, the save body, the hidden fields for Codex and Copilot accounts | `ProfileForm.tsx:58,316-324`; `ProfileScreen.tsx:59,91-95`; `validation.ts:15,32`; `src/renderer/src/accounts/provider.ts:50,54,123` | 151c copies these places; the switch is hidden for a Codex or Copilot account |
| An inline confirm already exists as `role="alertdialog"` markup with two buttons | `src/renderer/src/theme/ThemeEditor.tsx:233-245` | The confirm of P7 is a small component of the same shape (own CSS class) |
| `translate` returns `[]` for a message type it does not know | `src/main/sessions/translate.ts:119-120` | A new system message the bridge may add cannot break a session; one test proves it |
| `bypassPermissions` is never offered | `manager.ts:368-372` | A phone-sent prompt meets the session's normal permission rules; nothing to add here |
| The bridge's own `caffeinate` was seen in the CLI code but not in a headless run | `docs/slices/46-keep-mac-awake.md:24` | P4: slice 46 is untouched; the probe only records `pmset` (fact for a later slice) |
| The landed probe (151a): `routeOptions(route, input)` with the routes `setting`, `flag`, `plain`, `disabled`; `cwd` is the scratch folder; `run(argv, env, deps)`; the fixture mode prints one line per route then `fixture: ok`; 15 tests | `scripts/probe-remote-control-core.ts:9-10,64-80`; `scripts/probe-remote-control.ts:36-41,66-90,174`; `tests/probeRemoteControl.test.ts:50,140` | 151d extends these; the test at `:50` asserts `settingSources: []` and changes |
| The "No telemetry or network calls of the app's own" rule names three exceptions (slices 50, 112, 122), the last ending `... and a test copy and a real copy never attach to each other.` | `CLAUDE.md:32` | P10: the fourth exception is appended to that line |
| `DECISIONS.md` is append-only; a superseded row gets a note in its own text | `docs/slices/README.md:166`; decision 86's text `(model superseded by 89: Opus; agent superseded by 119: ...)` | P12 |

## Behaviour

### Step 1: the probe (151a, done)

151a extended `scripts/probe-remote-control.ts` with the routes `setting`, `flag`, `plain` and `disabled`, a hold, a fixture mode and the pure helpers in `scripts/probe-remote-control-core.ts`
(see the table above). Its behaviour stays as landed, except for what 151d changes.

### Step 2: the probe sees what a session sees (151d, before waldo's M1)

1. **Setting sources.** In `routeOptions` (`scripts/probe-remote-control-core.ts`), every route starts with `settingSources: ['project', 'local']` instead of `[]`: the sources of a real session
   (`src/main/setups/options.ts:289`). Nothing else of the existing routes changes (`cwd` stays the scratch folder, so the project settings are `<scratch>/.claude/settings.json` and the local settings
   `<scratch>/.claude/settings.local.json`; the probe writes neither except for route `local-false`).
2. **New route `local-false`.** `RouteName` and `ROUTES` gain `'local-false'` (order: `setting`, `flag`, `plain`, `disabled`, `local-false`). Its options: no run-file settings, no `extraArgs`; before
   returning, `routeOptions` writes `<scratch>/.claude/settings.local.json` holding `{"remoteControlAtStartup":false}` (folder created with `recursive: true`; plain file, it holds no secret). It answers
   question D: does `false` in local settings keep the bridge off when `/config` turns it on? Information only; this slice does not use it unless waldo decides so after M1.
3. **Usage and texts.** The usage text of `parseArgs` and the header of `probe-remote-control.ts` list the five routes. The fixture mode prints five route lines, then `fixture: ok`; for
   `local-false` it also prints `localSettingsKeys: ["remoteControlAtStartup"]` (read back from the file it wrote in its scratch folder).
4. **SDK-FACTS.** In section "Remote Control (slice 151)": the fixture line is updated for five routes and the new setting sources; the live placeholders become six:
   `setting`, `flag`, `plain` (each with `/config` off), then with `/config` on: `plain`, `disabled`, `local-false`. Each stays `(not run)`.
5. **Gate for 151b and 151c** (replaces the gate of the first version). After M1 the section holds the six JSON lines and waldo's verdict. 151b starts only when:
   - **G1** route `setting`: `listedByUser: 'y'` and `resultOk: true` (a headless session started the bridge from the setting).
   - **G2** route `disabled` with `/config` on: `listedByUser: 'n'` and `resultOk: true`, **and** one of:
     - route `plain` with `/config` on gives `listedByUser: 'y'` (the `/config` source reaches a session, and the disable key beats it); or
     - route `plain` with `/config` on gives `listedByUser: 'n'`: the `/config` source does not reach a Claunes session at all. The verdict line says so; G2 counts as passed.
   If G1 fails, stop and report to waldo: the route would have to change, and that is a new spec decision. If G2 fails (`disabled` gives `y`), stop and report: "off means off" (P9) cannot be done with
   `disableRemoteControl`; the line of `local-false` is the information for that decision. Never improvise another route (1682).

### Part 151b: main process

**B1 Profile field `remoteControlEnabled`.** `Profile.remoteControlEnabled?: boolean` (absent = off), added to the `NewProfile` Pick. `ProfileStore.create`: `input.remoteControlEnabled ?? false`;
`update`: copied when defined; `hydrate`: `p.remoteControlEnabled ?? false`; `StoredProfile` in `migrateV1.ts` gets the optional field. `parseNewProfile` in `src/main/ipc/profiles.ts` accepts only a boolean:
`"remoteControlEnabled" must be true or false.` (a `ProfileError`, like `chromeEnabled`). A profile on a Codex or Copilot account keeps the field untouched (the form never sends it, B8 of 151c).

**B2 Which session gets the bridge (`src/main/sessions/remoteControl.ts`).**

```
remoteControlLaunch({ chat, scheduled, enabled, allowed }) -> 'off' | 'on' | 'skipped'
```

`chat`, `scheduled` or not `enabled` -> `'off'`; otherwise `allowed` -> `'on'`, not `allowed` -> `'skipped'`. `remoteControlAllowed(env)` is `!isTestCopy(env)` (P5). In `launch()`, before `setup` is built:
compute `const scheduled = Boolean(summary.scheduleId)` there (moved up from `manager.ts:2222`; its later uses stay), then
`const rc = remoteControlLaunch({ chat, scheduled, enabled: profile?.remoteControlEnabled === true, allowed: this.deps.remoteControlAllowed === true })`. A session of a deleted profile (`profileGone`,
`profile` undefined) is `'off'`. `setupOptions(...)` gets one more argument `remoteControl: boolean` (`rc === 'on'`); the command-list run (`manager.ts:1153`), the chat, the title run and the usage run pass nothing.
Nested children reach `launch()` with their parent's profile and follow the same rule; a scheduled run of a profile that is on is `'off'` and shows nothing (P2, P6); a resume runs `launch()` again and reads the
profile's value at that moment (1678).

**B3 The settings (`sessionSetupOptions`).** `SessionSetupInput` gets `remoteControl?: boolean`. After `sessionSetupContent` returns `settings`, and before the run file is written:

1. `on = input.remoteControl === true && (input.purpose === undefined || input.purpose === 'session')` (a title, bare or chat purpose is never `on`, whatever the caller passes).
2. A copy of `settings` (or `{}`) without the keys `remoteControlAtStartup` and `disableRemoteControl` (they may come from the shared `~/.claude/settings.json`; `injectable()` stays as it is).
3. `on`: add `remoteControlAtStartup: true`. Not `on`: add `disableRemoteControl: true`.
4. Write that object as the run file settings. The settings file now always exists, so `Options.settings` is always a path.

Nothing else in the settings changes (telemetry override, plugin configs, `disableAllHooks` of a chat stay).

**B4 Notices (`launch()`, through `this.notice`, once per launch, after the setup is built).** Exact texts, constants in `remoteControl.ts`:

- `rc === 'on'`: info, `REMOTE_CONTROL_NOTICE` = `Remote Control requested for this session. Open the Claude app and tap Code, or go to claude.ai/code. It needs a claude.ai Pro, Max, Ultra, Team or Enterprise login.` (P11)
- `rc === 'skipped'`: info, `REMOTE_CONTROL_SKIPPED_TEXT` = `Remote Control is on for this profile, but this is a test copy and left it off.` (1680)
- `rc === 'off'`: no notice (also for a scheduled run of a profile that is on, P6).

**B5 Wiring.** `SessionManagerDeps.remoteControlAllowed?: boolean`; `singleton.ts` sets `remoteControlAllowed: remoteControlAllowed(process.env)` next to `chromeAllowed`. No Windows exclusion (1684).

**B6 CLAUDE.md (P10).** Append to the "No telemetry or network calls of the app's own" line (`CLAUDE.md:32`), after its last sentence, exactly the text in Interfaces. No other line of CLAUDE.md changes; no separate bullet.

**B7 Existing tests.** After B3, run `npm test`. A test that fails only because a run-file settings object now holds `disableRemoteControl: true` (or, for a title or usage run, now has a settings file) is fixed by
expecting that key; no production code changes for it. Expected: the tests of the frontmatter list. Any other failure: stop and report.

### Part 151c: renderer

**B8 Form switch (`ProfileForm.tsx`).** `ProfileFormValues.remoteControlEnabled: boolean` (`validation.ts`: blank = `false`; `initial()` = `profile.remoteControlEnabled ?? false`; `profileSaveBody` sends it).
A `label.field.row` after the Chrome switch, hidden when `hiddenProfileFields(provider)` holds `'remoteControlEnabled'` (Codex and Copilot accounts; add the name to `HiddenProfileField` and to the list at `provider.ts:54`):

- label: `Remote Control`
- hint (P11): `Lets the Claude mobile app and claude.ai/code open this profile's sessions (not scheduled runs). Needs a claude.ai login on a Pro, Max, Ultra, Team or Enterprise plan; on Team and Enterprise an Owner must allow it first. The Mac must stay awake. Takes effect when a session starts or resumes. Off also blocks Remote Control turned on anywhere else.`

**B9 Confirm (`remoteControlSwitch.ts`, `RemoteControlConfirm.tsx`).** Pure state `{ value: boolean, confirming: boolean }` and `remoteControlSwitch(state, action)` with actions `'check'`, `'uncheck'`, `'confirm'`, `'cancel'`:

| State | Action | Result |
|---|---|---|
| value false | `check` | `{ value: false, confirming: true }` (the switch does not turn on yet) |
| confirming | `confirm` | `{ value: true, confirming: false }` |
| confirming | `cancel` | `{ value: false, confirming: false }` |
| value true | `uncheck` | `{ value: false, confirming: false }` (no confirm when turning off) |
| any other | any other | the state, unchanged |

While `confirming`, the form shows `RemoteControlConfirm`: an element with `role="alertdialog"`, `aria-label="Turn on Remote Control"`, class `profile-confirm`, the paragraph (P7)
`Turn on Remote Control for this profile? Its sessions (not scheduled runs) can then be opened in the Claude app and on claude.ai/code. While a session is connected, its conversation is stored on Anthropic's servers, and anyone signed in to this claude.ai account can send prompts and answer tool prompts, including approving commands and file edits.`
and two buttons: `Turn on` (class `button primary`, type `button`) and `Cancel` (class `button`, type `button`). One block of `.profile-confirm` CSS is appended to `src/renderer/src/styles.css` (padding, border and gap as `.theme-editor-confirm` has).
Saving the form while `confirming` saves the unchanged value (the switch is still off).

**B10 Profile screen.** After the Chrome row: `<dt>Remote Control</dt><dd>On for sessions of this profile</dd>` or `<dd>Off</dd>`, shown only for a Claude account (same condition as `showBrowser`, `ProfileScreen.tsx:59`).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface Profile {
  /** Slice 151 (P1): project and nested sessions of this profile start the Remote Control bridge; scheduled runs never. Absent = off. */
  remoteControlEnabled?: boolean
}
export type NewProfile = Pick<Profile, 'name' | 'color' | 'icon'> &
  Partial<Pick<Profile, /* ...existing... */ 'remoteControlEnabled'>>

// src/main/sessions/remoteControl.ts
export const REMOTE_CONTROL_NOTICE: string
export const REMOTE_CONTROL_SKIPPED_TEXT: string
export type RemoteControlLaunch = 'off' | 'on' | 'skipped'
export function remoteControlLaunch(input: { chat: boolean; scheduled: boolean; enabled: boolean; allowed: boolean }): RemoteControlLaunch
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

// scripts/probe-remote-control-core.ts (151a, extended by 151d)
export type RouteName = 'setting' | 'flag' | 'plain' | 'disabled' | 'local-false'
export const ROUTES: readonly RouteName[]   // in that order
```

`remoteControlSwitch.ts`:

```ts
export interface RemoteControlSwitchState { value: boolean; confirming: boolean }
export type RemoteControlSwitchAction = 'check' | 'uncheck' | 'confirm' | 'cancel'
export function remoteControlSwitch(state: RemoteControlSwitchState, action: RemoteControlSwitchAction): RemoteControlSwitchState
```

CLAUDE.md text (151b, appended to the line of the "No telemetry or network calls of the app's own" rule, after `... and a test copy and a real copy never attach to each other.`, one space before it):

```
A fourth exception (slice 151): with a profile's Remote Control switch on, a real copy's Claude sessions (not scheduled runs, chats or helper runs) start the claude CLI's own Remote Control connection to Anthropic, which stores the conversation there and takes prompts from another device; every other Claude process Claunes starts gets disableRemoteControl: true; tests, probes and smokes never turn it on except waldo's own live probe run; nothing reads, logs or copies a session address or token of it.
```

## Decisions

Decisions already numbered that this spec follows: 16 (nothing outranks the login), 39 (session-level settings override), 62-65, 80 (secrets and settings only through run files), 581 (a nested session runs on its parent's
profile), 606-615 (slice 63, the per-profile switch), 1417-1441 (slice 122: Remote Control only probed, which this slice follows up), 1657 (scheduled runs excluded from prompt suggestions).

Choices waldo made on 2026-12-04 in the revision (decisions 1685-1697). Rows 1668-1684 stay and carry `(superseded by N)` or `(confirmed by waldo in 1697)` in their text (P12).

- **1685** (P1) (supersedes 1668) The switch is per profile (`remoteControlEnabled` in `profiles.json`), default off, like Chrome. Not per session, not per account.
- **1686** (P2) (supersedes 1669) Project sessions and nested children of that profile get the bridge; scheduled runs never. Never a plain chat, a title run, a usage run or the command-list run.
- **1687** (P3) (supersedes 1670) The probe comes first: 151a (done), then 151d (the probe's routes get the sessions' setting sources `['project', 'local']`, plus route `local-false`), then waldo's live run M1, which gates 151b and 151c with G1 and G2 as in Step 2. Only the setting route is implemented; the flag and `local-false` routes are probed for information.
- **1688** (P4) (supersedes 1671) Slice 46 (keep the Mac awake) is not changed. The hint says the Mac must stay awake.
- **1689** (P5) (supersedes 1672) Any real copy may start the bridge (the installed app and a `builds/<stamp>/` copy); never a test copy (`CLAUNES_TEST_COPY=1` or `CLAUNES_FAKE_SDK=1`).
- **1690** (P6) (supersedes 1673) The only cue in Claunes is one info notice per launch (B4); a scheduled run of a profile that is on shows nothing. No chip, no address, no QR code.
- **1691** (P7) (supersedes 1674) Turning the switch on asks for a confirmation with the text of B9 (it names the excluded scheduled runs and the approval of commands and file edits); turning it off does not.
- **1692** (P8) (supersedes 1675) The switch is called "Remote Control".
- **1693** (P9) (supersedes 1676) Off means off: a session of a profile with the switch off, and every other Claude process Claunes starts, gets `disableRemoteControl: true` and no `remoteControlAtStartup`, overriding the user's own `/config` value and an org or feature-flag default; the key is also stripped from the shared `~/.claude` settings copy. It stands or falls with probe G2.
- **1694** (P10) (supersedes 1677) CLAUDE.md names Remote Control as a fourth explicit exception inside the "No telemetry or network calls" rule, with the text of Interfaces; no separate bullet.
- **1695** (P11) The hint (B8) and the notice (B4) texts as written there: they name the Ultra plan, the Owner step on Team and Enterprise, claude.ai/code and the excluded scheduled runs.
- **1696** (P12) The revision is recorded as new rows that supersede 1668-1677 (and confirm 1678-1684); the old rows get a note in their text, as decision 86 notes 89 and 119. They are not rewritten.
- **1697** (P13) (confirms 1678-1684) The first version's defaults stay as written: 1678 read at launch and resume only; 1679 the hard off sits in `sessionSetupOptions`; 1680 the test-copy notice; 1681 hidden for Codex and Copilot accounts; 1682 no fallback route when G1 or G2 fails; 1683 the notice says "requested", not "connected"; 1684 no Windows exclusion.

## Tests (Red first)

### 151a (done)

As landed: `tests/probeRemoteControl.test.ts` (15 tests).

### 151d (`tests/probeRemoteControlSources.test.ts`, no login, temp dirs only; plus edits of `tests/probeRemoteControl.test.ts`)

1. For all five routes `routeOptions(route, ...)` returns `settingSources` equal to `['project', 'local']`.
2. `routeOptions('local-false', ...)`: `<scratch>/.claude/settings.local.json` exists and parses to `{ remoteControlAtStartup: false }`; `options.settings` and `options.extraArgs` are `undefined`.
3. `routeOptions` for `setting`, `flag`, `plain` and `disabled` writes no `<scratch>/.claude` folder.
4. `ROUTES` equals `['setting', 'flag', 'plain', 'disabled', 'local-false']`; `parseArgs(['--live', scratch, '--route', 'local-false'])` returns route `local-false`; the error text of a bad route lists all five.
5. `run(['--fixture'], {})` resolves to `0`; its output holds five route lines, the `local-false` line with `localSettingsKeys` `["remoteControlAtStartup"]`, then `fixture: ok`; no route line holds `remoteControlAtStartup` or `disableRemoteControl` in its argv text.
6. In `tests/probeRemoteControl.test.ts`: the test at `:50` asserts `settingSources: ['project', 'local']` instead of `[]`; the fixture test at `:140` expects five routes. No other existing assertion changes.

**Mutation (151d):** in `routeOptions`, give the `local-false` route the settings sources `[]` back (`settingSources: route === 'local-false' ? [] : ['project', 'local']`); test 1 must fail. Revert.

### 151b

`tests/remoteControlLaunch.test.ts`
1. `remoteControlLaunch` for the sixteen `(chat, scheduled, enabled, allowed)` combinations: `'on'` only for `(false, false, true, true)`; `'skipped'` only for `(false, false, true, false)`; `'off'` for the other fourteen.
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
16. A scheduled run of a profile that is on, with `remoteControlAllowed: true`: `disableRemoteControl: true` and no `remoteControlAtStartup`; no Remote Control notice of either text (P2, P6).
17. The command-list run of a profile that is on (the slash menu's list): its run file holds `disableRemoteControl: true`.
18. A resume whose profile is gone: `disableRemoteControl: true`, no Remote Control notice.
19. A stream message `{ type: 'system', subtype: 'remote_control_state' }` from the fake SDK: no event, no thrown error, the session stays `working` then `idle` as for any other turn.
20. CLAUDE.md: line 32 (the "No telemetry or network calls" line) contains the text of Interfaces exactly once, after `never attach to each other.`; no other line of CLAUDE.md contains `Remote Control`.

`tests/profilesRemoteControl.test.ts`
21. `ProfileStore.create` without the field stores `remoteControlEnabled: false`; with `true` stores `true`; `update({ remoteControlEnabled: true })` changes only that field; a `profiles.json` written before this slice hydrates to `false`.
22. `parseNewProfile({ ..., remoteControlEnabled: 'yes' })` throws `"remoteControlEnabled" must be true or false.`; `true` and `false` pass.

**Mutation (151b):** in `remoteControlLaunch`, drop the `scheduled` condition; tests 1 and 16 must fail. A second mutation, checked once: in `sessionSetupOptions` keep the shared `remoteControlAtStartup` under off; test 7 must fail. Revert both.

### 151c

`tests/profilesRemoteControlSwitch.test.ts` (static markup, the mocks of `tests/profilesChromeSwitch.test.ts`)
23. A new profile's form shows the label `Remote Control` with the hint of B8 word for word, and its switch is unchecked; a profile with `remoteControlEnabled: true` shows it checked.
24. A profile on a Codex account (and one on a Copilot account) shows no Remote Control switch; `hiddenProfileFields('codex')` and `('copilot')` hold `'remoteControlEnabled'`, `('claude')` is `[]`.
25. The profile screen shows `<dt>Remote Control</dt><dd>On for sessions of this profile</dd>` for true and `<dd>Off</dd>` for false and absent; nothing for a Codex account.
26. `blankProfileValues(null).remoteControlEnabled` is `false`; `profileSaveBody` carries `remoteControlEnabled` unchanged.
27. `remoteControlSwitch`: each row of the table in B9 (`check` from off gives `{ value: false, confirming: true }`; `confirm` gives `{ value: true, confirming: false }`; `cancel` gives `{ value: false, confirming: false }`; `uncheck` from on gives
    `{ value: false, confirming: false }`; `confirm` without `confirming` and `uncheck` from off change nothing).

`tests/profilesRemoteControlConfirm.test.ts`
28. `RemoteControlConfirm` markup holds `role="alertdialog"`, `aria-label="Turn on Remote Control"`, the paragraph of B9 word for word, and the buttons `Turn on` and `Cancel`; with the form in the confirming state the switch still reads unchecked.

Existing tests fixed for the new field only: `tests/{accountsProvider,profilesValidation,profilesProviderForm,accountsProviderView}.test.ts`.

**Mutation (151c):** let `remoteControlSwitch` set `value: true` on `check`; test 27 must fail. Revert.

## Smoke

Scratch `CLAUNES_HOME` and `--user-data-dir`, the fake SDK, `Test-*` profiles only; set `CLAUNES_HOME` on the launch command itself. `scripts/smoke.sh` does all three (a test copy: yellow banner, `TEST COPY` in the title).
Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy with `scripts/build-app-copy.sh --adhoc` and pass `SMOKE_APP=<bundle>`; add `CLAUNES_FAKE_STEP_MS=20` on the launch command. Never the installed app, `/Applications` or the running copy.

- **S1 (151b)**: in the test copy, a `Test-RC` profile created with `remoteControlEnabled: true`; start a session; its run file (`<scratch>/run/<id>/settings.json`, read while the session runs) holds `"disableRemoteControl":true`
  and no `remoteControlAtStartup` (a test copy); the chat shows the info notice `Remote Control is on for this profile, but this is a test copy and left it off.` once.
- **S2 (151c)**: in the same test copy, open the profile form of `Test-RC`: the switch `Remote Control` is on; uncheck it, then check it: the confirm with the text of B9, `Turn on` and `Cancel` appears and the switch stays off until
  `Turn on`; `Cancel` leaves it off. Save and open the profile screen: `Remote Control` shows `On for sessions of this profile` or `Off` as chosen.
- **S3 (151c)**: a `Test-*` profile on a Codex account shows no Remote Control switch and no screen row.
- **S4 (151d)**: `node out/probe/remote-control.mjs --fixture` (built with the `rolldown` line of the script header) prints the five routes (the `local-false` line with `localSettingsKeys`) and `fixture: ok`, exit 0,
  and leaves no `claunes-remote-control*` folder in the temp dir.

### Manual steps for waldo

- **M1 (after 151d lands, before 151b starts; from a normal Terminal window, never from a session)**: use a `Test-*` account in a scratch `CLAUNES_HOME` that is logged in on an eligible plan (the setup of 122a's M2),
  with your phone signed in to the same claude.ai account. Build the probe as its header says, then run
  `PROBE_CONFIG_DIR=<config dir of the account> node out/probe/remote-control.mjs --live <scratch> --route setting --hold 90`, look at claude.ai/code and the Claude app (Code tab) during the hold, send one message from the phone, answer `y` or `n`.
  Repeat with `--route flag` and `--route plain` (expect `n`). Then, in a Terminal with `CLAUDE_CONFIG_DIR=<that account dir> claude`, open `/config`, set "Enable Remote Control for all sessions" on, quit, and run
  `--route plain` (the control), `--route disabled` (G2) and `--route local-false` (information). Set the `/config` value back off afterwards. Paste the six JSON lines and your verdict (G1, G2 as in Step 2) into
  `docs/SDK-FACTS.md`, section "Remote Control (slice 151)", then set the 151b row to `todo` only if G1 and G2 hold.
- **M2 (after 151c lands, not blocking)**: in an installed or `builds/` copy, turn the switch on for one profile, start a session, open the Claude app > Code: the session is listed with the computer icon; send a message from the
  phone and note what Claunes shows (the answer goes into SDK-FACTS and may open a follow-up slice for the chip, the address and the keep-awake hold).

## Files

151a (done): owns `scripts/probe-remote-control-core.ts`, `tests/probeRemoteControl.test.ts`; edited `scripts/probe-remote-control.ts`, `docs/SDK-FACTS.md`, `docs/slices/STATUS.md`.

151d: owns `tests/probeRemoteControlSources.test.ts`; edits `scripts/probe-remote-control-core.ts` (`RouteName`, `ROUTES`, `routeOptions`, the usage text of `parseArgs`), `scripts/probe-remote-control.ts` (header, the fixture
line of `local-false`), `tests/probeRemoteControl.test.ts` (the two assertions of test 6), `docs/SDK-FACTS.md` (the fixture line and the six placeholders of Step 2 rule 4, in the slice 151 section only), `docs/slices/STATUS.md` (own row).

151b: owns `src/main/sessions/remoteControl.ts` and `tests/{remoteControlLaunch,remoteControlSetup,remoteControlManager,profilesRemoteControl}.test.ts`; edits `src/main/setups/options.ts` (`SessionSetupInput`, the merge in `sessionSetupOptions`),
`src/main/sessions/manager.ts` (`SessionManagerDeps`, `launch()`, `setupOptions`), `src/main/sessions/singleton.ts` (one dep line), `src/main/profiles/{store,migrateV1}.ts`, `src/main/ipc/profiles.ts`, `src/shared/contracts.ts` (add-only), `CLAUDE.md`
(the appended sentence of B6 only), `docs/SDK-FACTS.md` (a line that 151b is built on G1 and G2), the tests of the frontmatter list (expectations only), `docs/slices/STATUS.md`.

151c: owns `src/renderer/src/profiles/{remoteControlSwitch.ts,RemoteControlConfirm.tsx}` and its two tests; edits `ProfileForm.tsx`, `ProfileScreen.tsx`, `validation.ts`, `src/renderer/src/accounts/provider.ts`, `src/renderer/src/styles.css` (one appended block),
the four existing tests named above, `docs/slices/STATUS.md`. Renderer only; no IPC change (the profile channel carries the new field through `NewProfile`).

Shared files: `src/shared/contracts.ts`, `docs/SDK-FACTS.md`, `docs/slices/STATUS.md`, `CLAUDE.md` (exempt from the overlap check). `src/preload` is untouched.

## Done when

Per part: `npm test`, `npm run typecheck` and `npm run build` pass; the part's mutation was shown failing and reverted; its smoke output matches; its `STATUS.md` row is `done`; `claunes-reviewer` returned LAND; then the coder lands on main.
151d after 151a (done); waldo's M1 then frees 151b (its row stays `blocked (M1: ...)` until G1 and G2 are written down); 151c after 151b. M2 does not block anything.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (the probe and M1 gate 151b; the binary facts of this revision are marked as read, not observed).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app (M1 uses a `Test-*` account in a scratch home, and its `/config` change is made by `claude` itself in that account's dir).
