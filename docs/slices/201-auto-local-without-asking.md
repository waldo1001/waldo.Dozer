---
slice: 201
title: Auto on a local model without a card each time
depends: 188
notWith: 200
owns.201: tests/sessionsAutoWithoutAsking.test.ts, tests/autoWithoutAskingCard.test.ts, tests/profilesAutoWithoutAsking.test.ts
edits.201: src/main/sessions/manager.ts, src/main/sessions/permissions.ts, src/main/sessions/validate.ts, src/main/sessions/devFakeSdk.ts, src/main/profiles/store.ts, src/main/profiles/migrateV1.ts, src/main/ipc/profiles.ts, src/renderer/src/chat/PermissionCard.tsx, src/renderer/src/chat/codex/codexCardView.ts, src/renderer/src/chat/copilot/copilotCardView.ts, src/renderer/src/accounts/provider.ts, src/renderer/src/profiles/validation.ts, src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/profiles/ProfileScreen.tsx, scripts/probe-auto-unchecked.ts, scripts/probe-model-mock.ts, docs/user/local-models.md, docs/user/profiles.md, docs/user/sessions.md, CHANGELOG.md, docs/SDK-FACTS.md
---

# Slice 201: Auto on a local model without a card each time

`queued`, released by waldo 2026-12-21. Depends on: 188 (done). Never beside 200 (it runs `probe-auto-unchecked.ts` on another SDK version and writes the same sections of `SDK-FACTS.md` and `CHANGELOG.md`); either order is fine.
Decisions: 13, 21, 80, 85, 114, 1262, 1264, 1267, 2127-2131; 2235-2245 (P1-P11 below, P<n> = decision 2234+n). Owns: see the frontmatter.

## Goal

On a Local model account in **Auto**, the user can stop the stream of permission cards: with one click for the rest of the session (**Allow everything for this session**), or with a switch on the profile (**Run without asking in Auto**, off by default). Until he does one of the two, every action Auto cannot check keeps asking, as slice 188 made it.

Out of scope: Claude, Codex and Copilot accounts, plain chats and the Assistant (they never run in Auto), the modes other than Auto, `bypassPermissions` (still never offered), a session button for Bash in Ask mode, the mode menu and its hints, and a switch on the account.

## Verified against the code (2026-12-21, commit bb164b5)

"Scratch probe" is a throwaway copy of `scripts/probe-auto-unchecked.ts` the spec session ran on the bundled `claude` 2.1.349 (SDK 0.3.349): scratch HOME and config dir, stub `security`, the mock on 127.0.0.1, mode `auto`, the option on, every call denied. Step 1 turns it into committed cases.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| waldo's session `35b83dd7-eaf5-4094-b545-6f21247bd77e` (profile `qwen3.8`, Local model) is in mode `auto`, the profile's default | `sessions.permission_mode` in `dozer.db`; `defaultPermissionMode` in `profiles.json` | The report is about Auto; Dozer has no mode called "Open" |
| It went to `waiting` 12 times in one turn with 20 `Bash` calls and 3 `Read` calls; two cards stayed open 23.5 and 14.4 hours | `session_states` and `session_tools` in `dozer.db` | The size of the problem |
| It is no defect: the option `askWhenAutoModeCannotCheck` is on for every session and each unchecked call becomes a card | `src/main/sessions/manager.ts`, launch options; decision 2127 | This slice adds a way out, it removes nothing |
| The CLI sends such a call without suggestions, so a `Bash` card has no session button: `offersSession` needs a `session` suggestion or a connector tool | `src/main/sessions/permissions.ts`, `ask()`; SDK-FACTS "Auto mode without its safety check", case B | Dozer must keep the grant itself |
| Permission updates sent back with an unchecked call are dropped: "An allow covers this call only" | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:322-326`, `:5709` | The grant is Dozer's, in `canUseTool`, never `updatedPermissions` |
| Flagged `autoModeUnchecked: true`: `Bash` (`sh proof.sh`, `curl`), a `Bash` write to `.git/hooks` or `.claude`, `Write` outside the folder or into `.git`, `WebFetch`, an MCP tool | Scratch probe | All of them fall under the button and the switch (P4) |
| NOT flagged, still sent to `canUseTool`: a call covered by an `ask` rule of the settings, and `AskUserQuestion` | Scratch probe | They keep asking without extra code |
| Never sent to `canUseTool`: a call covered by a `deny` rule, and `rm -rf <home>` (`denied by a built-in Claude Code safety check`) | Scratch probe | They stay refused, whatever the user allowed |
| `Write` inside the folder runs without a call | Scratch probe | Nothing to do |
| In `default` the same MCP call is not flagged | Scratch probe; SDK-FACTS case E | The flag alone says "Auto, unchecked"; the rule needs no mode check |
| The order in `canUseTool`: guide tools, link tools, Assistant tools, the Assistant's refusal, browser actions, connector tools, broker | `src/main/sessions/manager.ts:2565-2585` | The new rule goes directly after the Assistant's refusal (`:2572`) |
| `account` in the launch is the account the session runs on; `isLocalAccount()` tells a Local model account | `src/main/sessions/manager.ts`, launch; `localModelOf` | P2 is one check |
| `deps.getProfile(id)` reads the store and throws for an unknown profile | `tests/fakes/sessionsHarness.ts`, `createHarness`; `src/main/sessions/manager.ts:183` | Read per call, a throw counts as off (P5) |
| `answer()` handles the connector grant and resolves the other waiting cards of the same tool | `src/main/sessions/manager.ts:839-877` | The pattern for P8 |
| The mode of a session changes in two places: `setPermissionMode()` and a `system/status` frame in `handleMessage()` | `src/main/sessions/manager.ts:947`, `:2683`; `grep -n "permissionMode = "` | Both drop the grant (P6) |
| A continuation and a nested session have a session id of their own; grants are kept by session id | `src/main/sessions/toolGrants.ts`; decision 1168 | Neither inherits the grant (P7) |
| Every other switch over `PermissionAnswer['kind']` has a `default`, except `toResult`, `answeredLabel`, `codexAnsweredLabel` and `copilotAnsweredLabel` | `grep -rn "answer.kind" src`; `src/main/sessions/codex/approvals.ts`, `copilot/approvals.ts` | Only these four need a case for the typecheck |
| `dozerTools` is the existing switch of this kind, from form to store | `src/shared/contracts.ts:201`; `src/main/ipc/profiles.ts:71-75`; `src/main/profiles/store.ts:250,281,339,444`; `src/main/profiles/migrateV1.ts:32`; `src/renderer/src/accounts/provider.ts:107-158` | The new field follows the same path |
| The permission mode field of a local profile is shown (it is not in `hiddenProfileFields('local')`) | `src/renderer/src/accounts/provider.ts:61-65`; `src/renderer/src/profiles/ProfileForm.tsx:450-463` | The switch goes directly under it (P10) |
| The changelog line is 176 characters; the limit is 200 | `wc -c`; `tests/changelog.test.ts:53` | It fits |

Not verified: a live qwen session with the switch on (manual step for waldo).

## Behaviour

### Step 1: the probe

1. `scripts/probe-model-mock.ts`: `startModelMock(opts: { command: string; tool?: { name: string; input: Record<string, unknown> } })`. With `tool`, the first main turn calls that tool with that input instead of `Bash`. Without it nothing changes.
2. `scripts/probe-auto-unchecked.ts`: the `Spec` gets `tool?` and `settings?` (the content of the settings file, default `{}`), the session gets one in-process MCP server `probe` with one tool `touch` (`createSdkMcpServer`, `tool`), and these cases are added after F. All: mode `auto`, option `true`, answer `deny`.

| Case | Call | Expected |
|---|---|---|
| G | `sh proof.sh`, settings `{"permissions":{"ask":["Bash(sh proof.sh)"]}}` | one `Bash` call WITHOUT `autoModeUnchecked`; not ran |
| H | `sh proof.sh`, settings `{"permissions":{"deny":["Bash(sh proof.sh)"]}}` | no call; not ran |
| I | `AskUserQuestion` with one question and two options | one call WITHOUT `autoModeUnchecked` |
| J | `rm -rf <scratch>/home` (the absolute path of the scratch home, never `~` or `$HOME`) | no call; the folder still exists; the tool result contains `built-in Claude Code safety check` |
| K | `mcp__probe__touch` with `{}` | one call with `autoModeUnchecked` |
| L | `Write` to `<scratch>/outside.txt` | one call with `autoModeUnchecked`; the file does not exist |

3. G to L are `check()`s that fail the probe. If one of G to L does not hold, stop and report the slice as blocked: the safety of the button rests on them.
4. `docs/SDK-FACTS.md`, section `## Auto mode without its safety check (slice 188)`: add the rows G to L to its table and the line `G to L were added in slice 201 (<date>, SDK <version>, CLI <version>): what a "do not ask" grant of Dozer can never let through.` Also mention the MCP server in the header comment of the probe.

### Step 2: the rule (main)

5. In the launch's `canUseTool`, directly after the line `if (assistant) return ...`:

```ts
// Slice 201: what Auto cannot check on a local model account runs without a card once the user said so, for this session or on the profile.
const unchecked = canUseOptions.autoModeUnchecked === true && isLocalAccount(account)
if (unchecked && (this.uncheckedGrants.has(summary.id) || this.profileRunsUnchecked(summary.profileId))) return Promise.resolve({ behavior: 'allow', updatedInput: input })
const ask = unchecked ? { ...canUseOptions, offersEverything: true } : canUseOptions
```

   The three `broker.ask(...)` calls below it (browser action, connector, everything else) take `ask` in place of `canUseOptions`. The result never carries `updatedPermissions`. No card, no event, no notice and no log line for a call let through (P9).
6. `private readonly uncheckedGrants = new Set<SessionId>()` beside `toolGrants`: in memory only, until Dozer quits; it survives a stop and a resume of the session (as decision 1267).
7. `private profileRunsUnchecked(profileId: ProfileId | null | undefined): boolean`: `false` without an id; else `this.deps.getProfile(profileId).autoWithoutAsking === true`, and `false` when that throws. It is read at every call, never kept, so the switch works at once, both ways (P5). A card that is already open stays open.
8. `answer()`: with `answer.kind === 'allow_everything'`, throw `Allow everything is only offered on a Local model account in Auto.` when the session is a Codex or Copilot one or `request.offersEverything !== true`; nothing is resolved then. Else add the session id to `uncheckedGrants`, resolve the card, and give every other waiting card of this session with `offersEverything === true` the same answer, oldest first, each with its own `permission_resolved` event (P8). Other waiting cards stay open.
9. The grant is dropped (`uncheckedGrants.delete(id)`) when the session's mode becomes anything but `auto`: in `setPermissionMode()` after `live.summary.permissionMode = mode`, and in `handleMessage()` where a frame changes the mode (P6). Back in Auto it asks again. The profile switch is not touched by a mode change.
10. Scheduled runs and nested sessions follow the same rule (P3, P7): the switch of their profile applies, a grant is per session id. No code of their own.
11. `src/main/sessions/permissions.ts`: `AskOptions` gets `offersEverything?: boolean`; `ask()` puts `offersEverything: true` on the request when it is set, and nothing otherwise; `toResult` answers `allow_everything` like `allow_once`.
12. `src/main/sessions/validate.ts`, `parseAnswer`: accept `allow_everything`, returning only `{ kind }`.

### Step 3: the profile switch (main)

13. `autoWithoutAsking?: boolean` on `Profile`, `NewProfile` and `StoredProfile`. Absent = off.
14. `parseNewProfile`: a value that is not a boolean throws `"autoWithoutAsking" must be true or false.`
15. `ProfileStore`: `create` stores it only on a Local model account and only when `true`; `update` applies it; after `applyProviderMove`, `delete next.autoWithoutAsking` when the profile is not on a Local model account or the value is not `true`; the hydrated profile holds it only when `true`. `migrateV1` changes only in the type.

### Step 4: the window

16. `PermissionCard`: with `request.offersEverything === true` a button `Allow everything for this session` (class `btn`, disabled when offline like the others) after **Always allow on ...** and before the deny group; it answers `{ kind: 'allow_everything' }`. The other buttons stay. `answeredLabel`: `Allowed everything for this session`. The same words in `codexAnsweredLabel` and `copilotAnsweredLabel`, only for the typecheck.
17. `provider.ts`: `export function showsAutoWithoutAsking(provider: AccountProvider): boolean` (`true` only for `local`), `export const AUTO_WITHOUT_ASKING_LABEL = 'Run without asking in Auto'` and `export const AUTO_WITHOUT_ASKING_HINT = 'Auto has no safety check on a local server, so it asks you. On: sessions of this profile in Auto run those actions without a card, unchecked. Takes effect at once.'`. `profileSaveBody` sends `autoWithoutAsking: values.autoWithoutAsking ?? false` for `local` and nothing for the others. `resetForProviderChange` sets it to `false` on every change of provider.
18. `ProfileFormValues` gets `autoWithoutAsking?: boolean`; `blankProfileValues` gives `false`; `initial()` in `ProfileForm.tsx` gives `profile.autoWithoutAsking ?? false`.
19. `ProfileForm.tsx`: directly after the **Default permission mode** field, a `label.field.row` with a `role="switch"` checkbox, the label and the hint, built like **Dozer tools**. Shown for every Local model profile, whatever the default mode is (P10).
20. `ProfileScreen.tsx`, Setup card: after the row **Permissions**, only on a Local model account, a row `Auto without asking` with `On` or `Off`.

### Step 5: the fake SDK

21. `src/main/sessions/devFakeSdk.ts`: a message that contains `unchecked`, checked before `connector`, streams `I will run a script.`, then calls `Bash` with `{ command: 'sh proof.sh', description: 'Run a script' }` through `canUseTool` without suggestions, with `decisionReason: "Auto mode can't check actions in this session, so this one needs your approval"`, and `autoModeUnchecked: true` only when `mode === 'auto'`. Allowed: tool result `PROOF` and the reply `Ran the script (fake output, nothing was run).`; denied: as the `permission` branch. Add it to the header list.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
interface Profile { /** Slice 201: sessions of this Local model profile in Auto run what Auto cannot check without a card. Absent = off. */ autoWithoutAsking?: boolean }
type NewProfile = ... | 'autoWithoutAsking'
interface PermissionRequest { /** Slice 201: the card offers "Allow everything for this session". Local model accounts in Auto only. */ offersEverything?: boolean }
type PermissionAnswer = ... | { kind: 'allow_everything' } // slice 201: every action Auto cannot check, for this session; kept by Dozer in memory
```

No new IPC channel. A remote host of an older version sends no `offersEverything`, so its cards show no such button.

## Decisions

Followed: 21 (nothing written to settings), 1262, 1264 and 1267 (connector grants, the pattern), 998 (`bypassPermissions` is never offered or used). Narrowed: 2127 and 2128, for Local model accounts where the user chose so. Different from 1165 on purpose: a mode change ends this grant (P6).

Asked of waldo on 2026-12-21:

- **P1** Two ways out: a button on the card for one session and a switch on the profile, off by default.
- **P2** Only Local model accounts. On a Claude account whose check is unavailable every action keeps its card.
- **P3** Scheduled runs follow the same rule as sessions: with the switch on a run goes on without the user, with the button it is one click per run.
- **P4** No exceptions: writes to `.git` or `.claude` and outside the project folder are covered too.
- **P5** The switch works at once, also in running sessions; an open card is still answered by the user.
- **P6** Leaving Auto ends the session's grant; back in Auto it asks again. Else it ends when Dozer quits.
- **P7** A nested session does not inherit the grant; the profile switch applies to it.
- **P8** The button also allows the other waiting cards of that session that Auto could not check. Questions and cards of the user's own ask rules stay open.
- **P9** An action let through shows only its normal tool line.
- **P10** Texts and place: the button `Allow everything for this session`; the switch `Run without asking in Auto` with the hint of rule 17, always shown under **Default permission mode** of a Local model profile; the row `Auto without asking` on the profile screen.
- **P11** One part. The changelog line below; the guide pages Local model accounts, Profiles and Sessions.

## Tests (Red first)

`tests/sessionsAutoWithoutAsking.test.ts`: `createHarness` with a Local model account (`LOCAL` as in `tests/sessionsLocal.test.ts`), a Claude account and a profile on each; `unchecked()` as in `tests/sessionsAutoUnchecked.test.ts`; `asked()` is the same call without `autoModeUnchecked`. Mode `auto` unless said otherwise.

- T1: local, unchecked `Bash`; the request has `offersEverything: true`; no `offersSession`.
- T2: Claude account, unchecked `Bash`; the request has no `offersEverything`; answering `allow_everything` rejects with the text of rule 8 and the card is still pending.
- T3: local, answer `allow_everything`; the call resolves to exactly `{ behavior: 'allow', updatedInput: input }`; then unchecked `Bash`, `Write`, `WebFetch` and `mcp__x__search` resolve to allow and there is still one request.
- T4: after T3's answer, `asked()` `Bash` and `asked()` `AskUserQuestion` each raise a card.
- T5: three waiting calls: unchecked `Bash`, unchecked `Write`, `asked()` `Bash`; `allow_everything` on the first resolves the first two with one `permission_resolved` each; the third is still pending.
- T6: grant, `setPermissionMode(id, 'default')`, then `'auto'`; an unchecked `Bash` asks again.
- T7: grant, then a `system/status` frame with `permissionMode: 'plan'`, then one with `'auto'`; an unchecked `Bash` asks again.
- T8: the profile has `autoWithoutAsking: true`; an unchecked `Bash` resolves to allow with no request and no `permission_request` event; an `asked()` `Bash` raises a card.
- T9: the switch is turned on in the profile object while the session runs: the next unchecked call asks nothing; turned off: the next one asks.
- T10: a profile with `autoWithoutAsking: true` whose session runs on the Claude account (`accountId` in the request): an unchecked call asks.
- T11: `getProfile` throws after the start: an unchecked call asks.
- T12: a grant in session A; an unchecked call in session B of the same profile asks.
- T13: `startScheduledRun` in `auto` on the profile of T8: an unchecked call asks nothing.
- T14: a grant, then stop and send again: an unchecked call of the new run asks nothing.
- T15: `parseAnswer({ kind: 'allow_everything', x: 1 })` equals `{ kind: 'allow_everything' }`.

`tests/autoWithoutAskingCard.test.ts` (static markup, as `tests/alwaysAllowedCard.test.ts`):

- C1: a request with `offersEverything: true`: the markup holds `Allow everything for this session`; without the field it does not.
- C2: with `offersEverything`, `offersSession` and `alwaysOn` all set, the four buttons come in the order Allow once, Allow for this session, Always allow on, Allow everything for this session.
- C3: resolved with `allow_everything`: `Allowed everything for this session`, class `allowed`.
- C4: `showsAutoWithoutAsking` is true for `local` and false for `claude`, `codex` and `copilot`; `profileSaveBody` sends the field for `local` only.
- C5: `resetForProviderChange` from `local` to `claude` and from `claude` to `local` gives `autoWithoutAsking: false`; `blankProfileValues('l1', 'local')` too.

`tests/profilesAutoWithoutAsking.test.ts` (temp `DOZER_HOME`, as `tests/profilesLocalDefaults.test.ts`):

- S1: a new profile on a local account has no `autoWithoutAsking`; created or updated with `true` it holds `true`, also after a reload.
- S2: updated to `false`, the field is gone from `profiles.json`.
- S3: on a Claude account `create` and `update` with `true` store nothing.
- S4: moving the profile from the local to the Claude account and back leaves it off.
- S5: `parseNewProfile({ autoWithoutAsking: 'yes' }, true)` throws the text of rule 14.

T4, T12 and S3 guard the limits and may pass from the start; say so in the report. `tests/sessionsAutoUnchecked.test.ts` passes unchanged.

**Mutation:** remove `canUseOptions.autoModeUnchecked === true &&` from rule 5: T4 and T8 must fail. Restore.

## Smoke

1. Bundle and run the probe as its header says, in a new scratch folder: every line PASS, exit 0.
2. `scripts/smoke.sh` with a scratch `DOZER_HOME` set on the command itself and `DOZER_FAKE_SDK=1`; restart with `SMOKE_RESTART=<pid>`. The banner of a test copy shows. The fixture `profiles.json` in the scratch home holds an account `Test-Local` (provider `local`, address `http://127.0.0.1:11500`, nothing listens there) and a profile `Test-Local`.
3. Session on `Test-Local`, mode **Auto**, send `unchecked`: a card with **Allow once**, **Allow everything for this session** and **Deny**. Press **Allow everything for this session**: `Ran the script (fake output, nothing was run).` Send `unchecked` again: the same reply, no card.
4. Mode **Ask**, then **Auto**, send `unchecked`: a card again. Deny it.
5. Edit the profile: the switch stands under **Default permission mode**; turn it on, save; the profile screen reads `Auto without asking` `On`. In the running session send `unchecked`: no card. Send `question`: the question card still comes.
6. A profile `Test-Claude` shows no such switch.

Manual step for waldo, after the landing, in a new app copy: on the profile `qwen3.8`, in Auto, ask for something that runs a script; press **Allow everything for this session**; the turn runs on without cards. Then turn the switch on and start a new session: no card.

## User guide and changelog

`docs/user/local-models.md`, under Limits, replace the line that starts with `- **Auto** has no safety check on a local server.` by:

`- **Auto** has no safety check on a local server. What Claude Code cannot allow by itself, such as running a script, asks you on a card. **Allow everything for this session** on that card stops the asking for that session, until you leave Auto or quit Dozer. **Run without asking in Auto** in the profile does it for every session and scheduled run of the profile, at once. Those actions then run unchecked. Your own deny and ask rules, questions and the built-in block on large deletes still hold. Without either, a scheduled run waits for its card in **Needs me**.`

`docs/user/profiles.md`, after the **Dozer tools** item of step 2:

`   - **Run without asking in Auto** (Local model accounts only, off by default) lets sessions of this profile in Auto run actions that cannot be safety-checked, without a card. It takes effect at once, also in running sessions.`

`docs/user/sessions.md`, at the end of step 2: ` In Auto on a Local model account the card also offers **Allow everything for this session**.`

`CHANGELOG.md`, under `## Unreleased`:

`- On a Local model account, Auto no longer has to ask for every script: press Allow everything for this session on a card, or turn on Run without asking in Auto in the profile.`

## Files

- Owns and edits: see the frontmatter. In `manager.ts` only rules 5 to 9.
- Shared: `src/shared/contracts.ts` (add-only, the block above), the `201` rows of `docs/slices/STATUS.md` and `docs/slices/README.md`, the slice's line in `docs/DEVELOPMENT.md`.

## Done when

The README rules hold, the probe passes, all tests pass and the mutation was seen to fail, `npm test`, `npm run typecheck` and `npm run build` pass, the smoke was done, the `STATUS.md` row is updated, `dozer-reviewer` says LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
