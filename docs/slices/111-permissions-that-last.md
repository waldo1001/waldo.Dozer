---
slice: 111
title: Permissions that last
parts: 111
depends: 100
owns.111: src/main/sessions/toolGrants.ts, src/renderer/src/accounts/AlwaysAllowedCard.tsx, tests/toolGrants.test.ts, tests/toolGrantsManager.test.ts, tests/accountsAlwaysAllowed.test.ts, tests/alwaysAllowedCard.test.ts
edits.111: src/main/sessions/permissions.ts, src/main/sessions/manager.ts, src/main/sessions/validate.ts, src/main/sessions/singleton.ts, src/main/sessions/devFakeSdk.ts, src/main/sessions/codex/approvals.ts, src/main/sessions/copilot/approvals.ts, src/main/profiles/store.ts, src/main/profiles/accountsApi.ts, src/renderer/src/chat/PermissionCard.tsx, src/renderer/src/chat/codex/codexCardView.ts, src/renderer/src/chat/copilot/copilotCardView.ts, src/renderer/src/accounts/AccountScreen.tsx, src/renderer/src/accounts/provider.ts, src/renderer/src/chat/fixtures.ts, tests/sessionsPermissions.test.ts, tests/fakes/sessionsHarness.ts
---

# Slice 111: Permissions that last

`queued`, released by waldo 2026-11-25. Depends on: 100 (done). Decisions: 21, 62, 63, 69, 320, 1162-1171 stand except where 1259-1269 (P1-P11 below, in order) revise them; revises 21 (a lasting
grant now exists, for connector tools only, stored by Claunes, never in a config dir) and 320 (a connector tool asks on each use unless granted).

## Goal

1. Bug: "Allow for this session" on a connector tool (`mcp__*`) now really holds for that session. Today it acts as "Allow once"
   (screenshot of waldo, 2026-11-25: `mcp__claude_ai_waldo_wtf__search` answered "Allowed for this session", the next `search` asked again).
2. Feature: a third button "Always allow on <account>" on a Claude permission card for an `mcp__*` tool. The grant lasts across sessions,
   chats and restarts for every session and chat on that account, and is listed and removable on the account screen in a new card
   "Always allowed tools".

Out of scope: Bash, Edit, Write and every non-`mcp__` tool (they keep today's path); input patterns; grants for a whole connector; Codex and
Copilot cards and sessions; a settings-page list; any write into a config dir.

## Verified against the code (2026-11-25, 0acf9df)

| Fact | Where | Consequence |
|---|---|---|
| "Allow for this session" forwards only SDK suggestions with `destination === 'session'`; with none it is a plain allow | `src/main/sessions/permissions.ts:24-26` `toResult` | Root cause of the bug for MCP tools: their suggestions do not carry `session`, so nothing is remembered. The fix must not depend on suggestions. |
| The card shows "Allow for this session" when `hasSuggestions` (any destination) or `offersSession` | `src/renderer/src/chat/PermissionCard.tsx:66`; `hasSuggestions` set at `permissions.ts:66` | The button shows while it does nothing; P2 makes it show only when it works. |
| Claude sessions and chats raise every card through `canUseTool` → `this.broker.ask(summary.id, toolName, input, canUseOptions)`; link tools skip it | `src/main/sessions/manager.ts:1916-1919` | The grant check goes here, before `broker.ask`. |
| Codex and Copilot raise their cards through their own runners, not this `canUseTool` | `src/main/sessions/codex/approvals.ts:95`, `src/main/sessions/copilot/runner.ts:347` | Claude-only scope (P8) is just this one call site. |
| A precedent: the nested-start card keeps Claunes's own session grant `nestGrants: Set<SessionId>`, in memory until quit, and reads the raw answer through `codexAnswers` | `manager.ts:1606-1638`, `manager.ts:2496-2500`, `manager.ts:742` | Same pattern for tool grants; `answer()` sees the raw `PermissionAnswer` directly at `manager.ts:736-746`. |
| `manager.answer(id, requestId, answer)` resolves one request and appends `permission_resolved` | `manager.ts:736-746` | Resolving other waiting cards of the same tool (P4) goes here. |
| `broker.pending(sessionId)` lists waiting requests oldest first | `permissions.ts:103-105` | Used to find other waiting cards of the same tool. |
| `parseAnswer` accepts `allow_once`, `allow_session`, `deny`, `answer`, `stop` | `src/main/sessions/validate.ts:131-147` | Must accept `allow_always`. |
| `PermissionAnswer` and `PermissionRequest` live in contracts (add-only) | `src/shared/contracts.ts:457-482` | Add `allow_always`, `alwaysOn`. |
| Switches over `answer.kind` without a default that must stay exhaustive | `PermissionCard.tsx:18-28` `answeredLabel`, `codexCardView.ts:132-145` `codexAnsweredLabel`, `copilotCardView.ts:111-124` `copilotAnsweredLabel`, `codex/approvals.ts:16-22`, `copilot/approvals.ts:127-142` | Each gets an `allow_always` case (B9). |
| Account fields live in `profiles.json` via `ProfileStore.updateAccount`; `nestWithoutAsking` is the precedent | `src/main/profiles/store.ts:34`, `store.ts:116-131`, `contracts.ts:55` | `alwaysAllowedTools` is stored the same way (P5). Nothing in a config dir (decisions 62, 63, 69). |
| `validateAccount` runs on every update | `store.ts:371-377` | Validation of the new field goes there. |
| `api.accounts` handlers come from `createAccountsApi` and are registered generically per method | `src/main/profiles/accountsApi.ts:46-60`, `src/main/ipc/accounts.ts:15-28`, `src/main/ipc/registry.ts:12-16` | A new method in `ClaunesApi['accounts']` plus its handler is all the IPC needs; preload is generic. |
| Manager reads the account at each call through `deps.getAccount`, wired in the singleton | `manager.ts:166`, `src/main/sessions/singleton.ts:97` | A removed grant takes effect at the next call of a running session. |
| The account screen renders cards from `accountCards(account)`; Claude list is `['login','usage','nesting','folder','extensions','profiles','delete']` | `src/renderer/src/accounts/provider.ts:23-26`, `AccountScreen.tsx:233-262` | New kind `always` after `nesting`, Claude accounts only. |
| Tool cards show `mcp__claude_ai_waldo_wtf__search` as `waldo_wtf · search` through `toolCardHead(name, input).name` | `src/renderer/src/chat/toolCardHead.ts:21-36` | Row label of the account card (P7). |
| Fake SDK `requestPermission(toolName, input, { suggestions })` calls the real `canUseTool`; `suggestions: true` gives one `session` rule | `tests/fakes/fakeSdk.ts:54-64` | Tests drive grants through it; harness `getAccount` at `tests/fakes/sessionsHarness.ts:68-69`. |

## Behaviour

B1. Grantable tool (`src/main/sessions/toolGrants.ts`, `isGrantableTool(toolName)`): true when the name starts with `mcp__` and is at most
256 characters. Every other tool keeps today's behaviour unchanged.

B2. Session grants (`toolGrants.ts`, class `SessionToolGrants`): a map session id → set of tool names, in memory only, kept until Claunes
quits (P9); it survives a stop and restart of that session within the same app run. One instance on `SessionManager`, field `toolGrants`.

B3. The check (`manager.ts`, the `canUseTool` option at :1916): for a Claude session or chat, before `broker.ask`, when
`isGrantableTool(toolName)` and (`toolGrants.has(sessionId, toolName)` or the session's account has `toolName` in `alwaysAllowedTools`),
resolve at once with `{ behavior: 'allow', updatedInput: input }`. No card, no `permission_request` or `permission_resolved` event, no
notice (P6). The account is read with `deps.getAccount(summary.accountId)` at each call, so a removal applies at the next call.

B4. Card offers (`permissions.ts`, `PermissionBroker.ask`): `offersSession` is set when `options.offersSession` (unchanged for the nest card),
or any suggestion has `destination === 'session'`, or `isGrantableTool(toolName)`. `alwaysOn` is set to the account label when the manager
passes `options.alwaysOn` (new `AskOptions` field); the manager passes it only for a grantable tool on a Claude account (not Codex, not
Copilot). `hasSuggestions` stays as it is.

B5. Card (`PermissionCard.tsx`): buttons in this order: `Allow once` (primary), `Allow for this session` when `request.offersSession === true`
(no longer when only `hasSuggestions`), `Always allow on ${request.alwaysOn}` when `request.alwaysOn` is a non-empty string, then the
deny note and `Deny` as today. Answers: `{ kind: 'allow_once' }`, `{ kind: 'allow_session' }`, `{ kind: 'allow_always' }`.

B6. Resolved line (`answeredLabel` in `PermissionCard.tsx`): `allow_always` → `Always allowed on ${request.alwaysOn}`, or
`Always allowed on this account` when `alwaysOn` is absent. Others unchanged.

B7. Answer (`manager.answer`, :736):
- `allow_always` on a request that is not grantable, has no `alwaysOn`, or belongs to a Codex or Copilot session: throw
  `Always allow is only offered for connector tools.` before resolving anything.
- `allow_always` (valid): call `deps.addAlwaysAllowedTool(accountId, toolName)` first; if it throws, rethrow and resolve nothing (the card
  stays open with the error). Then resolve as allow (B8).
- `allow_session` on a grantable request of a Claude session or chat: `toolGrants.add(sessionId, toolName)`. The nest card keeps its own path.
- Then, for `allow_session` and `allow_always` on a grantable tool: every OTHER waiting request of the same session with the same `toolName`
  is resolved with the same answer (`broker.answer` + `permission_resolved` event each), oldest first (P4).

B8. `toResult` (`permissions.ts`): `allow_always` → `{ behavior: 'allow', updatedInput: input }`, never `updatedPermissions` (nothing goes to
the CLI's settings). `allow_session` unchanged.

B9. Exhaustive switches: `codexAnsweredLabel` and `copilotAnsweredLabel` return `Always allowed` for `allow_always`; `codex/approvals.ts` and
`copilot/approvals.ts` treat `allow_always` exactly like `allow_once` (never sent: B7 refuses it for those sessions).

B10. Store (`store.ts`): `Account.alwaysAllowedTools?: string[]`; absent means none. New methods
`addAlwaysAllowedTool(id, toolName): Account` (adds if missing, keeps the list sorted A-Z with `localeCompare` on the raw name, persists) and
`removeAlwaysAllowedTool(id, toolName): Account` (removes if present; absent is a no-op that returns the account; an empty list is stored as
the field removed). `validateAccount` throws `ProfileError` with:
- `Only connector tools (mcp__...) can be always allowed.` for an entry failing `isGrantableTool`,
- `An account can always allow at most 500 tools.` above 500 entries.
Duplicates cannot occur (add is idempotent). Unknown or deleted account: the existing `This account no longer exists.`

B11. API (`accountsApi.ts`): `removeAlwaysAllowedTool(id, toolName)` → `store.removeAlwaysAllowedTool(parseId(id), toolName)`; a toolName
that is not a string throws `Invalid tool name`. There is no IPC "add": adding happens only through a card answer (B7), wired in
`singleton.ts` as `addAlwaysAllowedTool: (accountId, tool) => void getProfileStore().addAlwaysAllowedTool(accountId, tool)` (synchronous,
throws through).

B12. Account card (`src/renderer/src/accounts/AlwaysAllowedCard.tsx`, kind `always` in `accountCards` right after `nesting`, Claude accounts
only; Codex and Copilot lists unchanged). Literal texts (P10):
- title `Always allowed tools`
- hint `Connector tools that sessions and chats on this account use without asking. Remove one and it asks again on its next use.`
- empty `None yet. Use "Always allow on <label>" on a permission card to add one.` with the account's label in place of `<label>`
- one row per tool, sorted by raw name A-Z: the friendly name `toolCardHead(name, {}).name` (e.g. `waldo_wtf · search`), below it the raw
  name in small muted text, and a button `Remove`. Remove is instant (P11): calls `api.accounts.removeAlwaysAllowedTool`, then the screen's
  `refresh`; while it runs that row's button is disabled; an error shows under the list as `form-error` with `friendlyError(e)`.
  Section `aria-label="Always allowed tools"`, same structure as `NestedSessionsCardView` (pure view + wrapper, bridge passed in).

B13. Dev fake (`src/main/sessions/devFakeSdk.ts`, `scriptTurn`, checked before the `permission` branch at :522): a message containing
`connector` streams `I will search the fake docs connector.`, yields a tool use `mcp__fake_docs__search` with input `{ query: 'claunes' }`
and asks through `canUseTool` with one suggestion `{ type: 'addRules', rules: [{ toolName }], behavior: 'allow', destination: 'localSettings' }`
(the shape that hides the bug; only this branch, `ask` gets an optional suggestions argument). Allowed: tool result `3 fake results` and
text `Found 3 results (fake).`; denied: as the Bash branch.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface PermissionRequest {
  // ...existing
  /** Slice 111 (B4): the card offers "Always allow on <alwaysOn>"; the account label. Claude, mcp__ tools only. */
  alwaysOn?: string
}
export type PermissionAnswer =
  // ...existing members
  /** Slice 111: lasting grant of this mcp__ tool on the session's account (stored in profiles.json, never in a config dir). */
  | { kind: 'allow_always' }
export interface Account {
  // ...existing
  /** Slice 111 (B10): mcp__ tool names allowed without a card on every session and chat of this account. Absent = none. */
  alwaysAllowedTools?: string[]
}
// ClaunesApi['accounts']
removeAlwaysAllowedTool(id: AccountId, toolName: string): Promise<Account>

// src/main/sessions/toolGrants.ts
export const GRANTABLE_MAX = 256
export function isGrantableTool(toolName: string): boolean
export class SessionToolGrants {
  add(sessionId: SessionId, toolName: string): void
  has(sessionId: SessionId, toolName: string): boolean
}

// src/main/sessions/permissions.ts
export interface AskOptions { /* ...existing */ alwaysOn?: string }

// src/main/sessions/manager.ts
export interface SessionManagerDeps {
  // ...existing
  /** Slice 111 (B7): stores a lasting grant on the account; throws on a store error. Absent in tests that do not need it: allow_always then throws `Always allow is not available.` */
  addAlwaysAllowedTool?(accountId: AccountId, toolName: string): void
}

// src/main/profiles/store.ts
addAlwaysAllowedTool(id: AccountId, toolName: string): Account
removeAlwaysAllowedTool(id: AccountId, toolName: string): Account
```

## Decisions

Standing: 21 (nothing written to CLI settings; session grants in memory), 62/63/69 (Claunes writes nothing into a config dir), 80 (no secrets
in argv; untouched), 320 (connectors in chats; revised by P1), 1164 (in-memory session grant pattern), 1167 (raw answer read by the manager).

Choices of waldo, 2026-11-25, numbered 1259-1269 in order:
- P1. Scope of a lasting grant: per account; every session and chat on that account. Revises 21 and 320 for `mcp__` tools.
- P2. Session fix: for `mcp__` tools Claunes keeps its own in-memory session grant by exact tool name; other tools keep today's SDK path and
  show "Allow for this session" only when the SDK offers a `session` rule.
- P3. Granularity: one exact tool name per grant; never a whole connector, never input patterns.
- P4. Answering one card with "Allow for this session" or "Always allow" resolves every other waiting card of that session for the same tool.
- P5. Storage: field `alwaysAllowedTools` on the account in `profiles.json`.
- P6. A call allowed by a grant shows nothing extra: only its normal tool card.
- P7. Account card row: friendly name plus the raw name muted below, sorted by raw name A-Z.
- P8. Claude sessions and chats only; Codex and Copilot unchanged.
- P9. A session grant lasts until Claunes quits (in memory), surviving a session stop and restart.
- P10. Button `Always allow on <account>`; resolved `Always allowed on <account>`; card texts as in B12.
- P11. Remove is instant, no confirmation. One part.

## Tests (Red first)

`tests/toolGrants.test.ts`
- T1 `isGrantableTool('mcp__claude_ai_waldo_wtf__search')` → true; `'Bash'`, `'mcp_x'`, `'Edit'` → false; `'mcp__' + 'a'.repeat(300)` → false.
- T2 `new SessionToolGrants()`: add('s1','mcp__a__b') then has('s1','mcp__a__b') true, has('s2','mcp__a__b') false, has('s1','mcp__a__c') false.

`tests/sessionsPermissions.test.ts` (extend)
- T3 `toResult({kind:'allow_always'}, {q:1}, {suggestions:[session rule]})` → `{behavior:'allow', updatedInput:{q:1}}` with no `updatedPermissions`.
- T4 broker `ask(…, 'mcp__a__b', …, {suggestions:[localSettings rule]})` → request `offersSession === true`; `ask(…, 'Bash', …, {suggestions:[localSettings rule]})` → `offersSession` absent, `hasSuggestions` true; `ask(…, 'Bash', …, {suggestions:[session rule]})` → `offersSession === true`.
- T5 `parseAnswer({kind:'allow_always'})` → `{kind:'allow_always'}`.

`tests/toolGrantsManager.test.ts` (sessionsHarness, fake SDK, temp `CLAUNES_HOME`)
- T6 Claude session: `requestPermission('mcp__x__search', {q:'a'})` raises a card with `offersSession: true` and `alwaysOn` = account label; answer `allow_session`; a second `requestPermission('mcp__x__search', {q:'b'})` resolves `allow` with no new `permission_request` event.
- T7 Same, then `requestPermission('mcp__x__send', …)` still raises a card (exact name only).
- T8 Two cards for `mcp__x__search` waiting; answer the first `allow_session` → both promises resolve `allow` and two `permission_resolved` events carry `allow_session`.
- T9 Answer `allow_always` → `addAlwaysAllowedTool` dep called once with (accountId, 'mcp__x__search'); a new session on the same account whose harness account has `alwaysAllowedTools: ['mcp__x__search']` resolves `allow` without a card.
- T10 `allow_always` on a `Bash` card → throws `Always allow is only offered for connector tools.` and the card is still pending.
- T11 `addAlwaysAllowedTool` throws `boom` → `answer` rejects with `boom`, the request is still pending.
- T12 Session grant survives restart: `allow_session`, stop the session, send again (relaunch), `requestPermission('mcp__x__search')` → allow without card.
- T13 Chat (plain chat on the account): `mcp__x__search` card offers `alwaysOn`; after `allow_session` the next call has no card.
- T14 Bash card with only a `localSettings` suggestion: `offersSession` absent and `alwaysOn` absent.
- T15b `devFakeSdk` (B13): a turn `connector` calls `canUseTool` with `mcp__fake_docs__search` and a `localSettings` suggestion.
- T15 Account grant removed between calls (harness account's list emptied) → the next call raises a card.

`tests/accountsAlwaysAllowed.test.ts` (ProfileStore on a temp `profiles.json`)
- T16 add 'mcp__b__x' then 'mcp__a__y' then 'mcp__b__x' → `alwaysAllowedTools` `['mcp__a__y','mcp__b__x']`; reloading the store from disk gives the same.
- T17 add 'Bash' → throws `Only connector tools (mcp__...) can be always allowed.`, file unchanged.
- T18 501st add → throws `An account can always allow at most 500 tools.`
- T19 remove the only entry → field absent on the account; remove an absent name → returns the account unchanged.
- T20 `createAccountsApi(...).removeAlwaysAllowedTool(id, 42)` → throws `Invalid tool name`.

`tests/alwaysAllowedCard.test.ts` (pure view, `renderToStaticMarkup`, as `tests/nestedSessionsCard.test.ts`)
- T21 empty list on account `Dynex` → contains `None yet. Use "Always allow on Dynex" on a permission card to add one.`
- T22 list `['mcp__claude_ai_waldo_wtf__search','mcp__a__b']` → rows in order `a · b` then `waldo_wtf · search`, each with its raw name and a `Remove` button.
- T23 `accountCards({})` contains `always` right after `nesting`; `accountCards({provider:'codex'})` and `{provider:'copilot'}` do not contain `always`.
- T24 `PermissionCard` (static render) with `offersSession: true, alwaysOn: 'Dynex'` shows `Allow once`, `Allow for this session`, `Always allow on Dynex`; with `hasSuggestions: true` and no `offersSession` it does not show `Allow for this session`; answered `allow_always` shows `Always allowed on Dynex`.

Mutation M1: in `manager.ts` drop the `toolGrants.add` call on `allow_session`; T6 must fail.

## Smoke

1. `scripts/smoke.sh` with `CLAUNES_HOME=$(mktemp -d)` on the command, a `Test-Grants` Claude account and profile, dev fake SDK (B13:
   a message with `connector` raises a `mcp__fake_docs__search` card). The card shows all three allow buttons. Answer
   `Allow for this session`; send `connector` again: no new card, the tool card and `Found 3 results (fake).` appear.
2. Answer a fresh card `Always allow on Test-Grants`; open the account screen of `Test-Grants`: card `Always allowed tools` lists the tool;
   `profiles.json` in the scratch home has `alwaysAllowedTools`; the account's config dir has no changed file (`find <configDir> -newer <marker>` empty).
3. Remove it in the card; the row disappears and the next call asks again.
4. Stop the test copy by its own pid only.

Manual steps for waldo: in the real app on the Dynex chat, `Always allow on Dynex` for `waldo_wtf · search`, then a new chat: no card for search.

## Files

Owned: `src/main/sessions/toolGrants.ts`, `src/renderer/src/accounts/AlwaysAllowedCard.tsx`, the four new test files.
Edits: as in the frontmatter `edits.111`; shared one-line additions to `src/shared/contracts.ts` (Interfaces above), `STATUS.md`, `README.md`.

## Done when

Tests green (`npm test`, `npm run typecheck`), M1 fails T6, smoke passes, `STATUS.md` row `done`, README row updated, `claunes-reviewer`
returns LAND, then landed on main.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
