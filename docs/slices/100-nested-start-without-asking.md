---
slice: 100
title: Nested start without asking
parts: 100a, 100b
depends: 62, 78, 83
notWith:
owns.100a: tests/nestedStartGrant.test.ts, tests/accountsNestSwitch.test.ts
edits.100a: src/shared/contracts.ts, src/main/sessions/permissions.ts, src/main/sessions/manager.ts, src/main/profiles/store.ts, src/main/profiles/accountsApi.ts, src/main/sessionLinks/server.ts
owns.100b: src/renderer/src/accounts/NestedSessionsCard.tsx, tests/nestStartCards.test.ts, tests/nestedSessionsCard.test.ts
edits.100b: src/renderer/src/chat/PermissionCard.tsx, src/renderer/src/chat/codex/codexCardView.ts, src/renderer/src/chat/copilot/copilotCardView.ts, src/renderer/src/accounts/provider.ts, src/renderer/src/accounts/AccountScreen.tsx
---

# Slice 100: Nested start without asking

Released (decisions 1162-1171). Depends on: 62 (nested sessions), 78 (Codex nesting), 83 (Copilot nesting). Decisions: 21, 581-604 (585 revised), 677, 823, 826,
895, 1161. Owns: see frontmatter.

## Goal

Today every `start_session` call shows a card (decision 585), so a parent that starts several nested sessions makes waldo click "Allow once"
every time. Afterwards (1) the start card of Claude, Codex and Copilot parents has a second button "Allow for this session": later starts
of that parent go through without a card until Claunes quits; (2) every account (subscription) has a switch "Start nested sessions without
asking", default off: on, no session of that account shows the start card. Each start that skips the card still leaves a resolved line in
the parent. Out of scope: the Agent Brain panel's Allow/Deny (it keeps answering Allow once), scheduled runs (they get no `start_session`,
decision 1014), the 5-open-children cap (decision 583, unchanged), the child's permission mode (decision 586, unchanged), any rule written
into an account's config dir (decisions 62, 63, 69: never).

## Verified against the code (2026-11-24, f7af6ed)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The start card is raised by `startNested` through `broker.ask`, for all three engines, tool names `NEST_TOOL`, `CodexStartSession`, `CopilotStartSession` | `src/main/sessions/manager.ts:1577-1615` | The grant and the switch are checked here, before `broker.ask` |
| The cap is checked before and again after the card | `manager.ts:1588`, `:1615` | Both checks stay; a skipped card still runs the first check |
| The broker turns an answer into a `PermissionResult`; `startNested` reads only `behavior` | `src/main/sessions/permissions.ts:18-34`, `manager.ts:1614` | `behavior` cannot tell Allow once from Allow for this session: the raw answer must be read |
| `answer()` keeps the raw answer in `codexAnswers` only for hosted (Codex, Copilot) sessions; `startNested` reads its id only for those | `manager.ts:733-742`, `:1606-1613`, `:2471` | Keep the raw answer for every start card, Claude too |
| `PermissionRequest` has `hasSuggestions` (SDK rules offered), no other button flag | `src/shared/contracts.ts:455-465` | Add an optional flag; `hasSuggestions` stays the SDK's |
| The Claude card shows "Allow for this session" only with `hasSuggestions` | `src/renderer/src/chat/PermissionCard.tsx:63-67` | Also with the new flag |
| Codex and Copilot start cards have Allow once and Deny only | `codexCardView.ts:80-92`, `copilotCardView.ts:56-74` | Add the button there |
| Resolved labels: Claude `Allowed for this session`, Codex and Copilot `Allowed for the session` | `PermissionCard.tsx:14-27`, `codexCardView.ts:131-145`, `copilotCardView.ts:110-124` | New labels for a skipped card come from the request flag, before the answer switch |
| A resolved line is a `permission_request` event plus a `permission_resolved` event; the model pairs them by request id | `contracts.ts:487-488`, `src/renderer/src/chat/model.ts:168-177` | A skipped card appends both events itself, without the broker |
| `parseAnswer` (renderer answers) accepts `allow_once`, `allow_session`, `deny`, `answer`, `stop` | `src/main/sessions/validate.ts:131-146` | No new answer kind: the renderer cannot claim "allowed by the account setting" |
| Accounts live in `profiles.json`, loaded as stored objects; `updateAccount` copies named fields only | `src/main/profiles/store.ts:116-130`, `:274-275` | Add the field to `AccountChanges` and `updateAccount`; stored without a migration |
| `accounts.update` passes only the label | `src/main/profiles/accountsApi.ts:49`, `contracts.ts:706` | A new method `accounts.setNestWithoutAsking`; contracts add-only |
| IPC methods are registered per key and the renderer API is a Proxy | `src/main/ipc/registry.ts:12-16`, `src/shared/ipc.ts:26-30` | A new `accounts` method needs no preload or registry edit |
| The manager reads accounts through `deps.getAccount` | `manager.ts:166`, `:988` | The switch is read at every start, so a change takes effect at the next start |
| Account screen cards come from `accountCards(account)`, the same order for every screen | `src/renderer/src/accounts/provider.ts:23-26`, `AccountScreen.tsx:229-252` | New kind `nesting` after `usage` for all three providers |
| `NESTED_MAX_OPEN` is 5 | `src/shared/nestedSessions.ts:3` | Used in the switch hint text |
| `START_DESCRIPTION` says "The user approves it first." | `src/main/sessionLinks/server.ts:30-31` | No longer always true: reworded (B9) |

## Behaviour

**B1. The session grant (100a, `manager.ts`).** A new private field `nestGrants = new Set<SessionId>()` on the manager, in memory only (P3:
until Claunes quits; decision 21: nothing written). A parent id is added when its start card is answered `allow_session`. It is never stored,
never copied to a continuation (P7) and never removed while the app runs; a change of the parent's permission mode keeps it (P4).

**B2. The account switch (100a).** `Account.nestWithoutAsking?: boolean`, absent means off (P2: default off). Set only through
`accounts.setNestWithoutAsking(id, on)`, which calls `store.updateAccount(id, { nestWithoutAsking: on })` and returns the account. It applies to
Claude, Codex and Copilot accounts alike (P1). It lives in `profiles.json`, never in the account's config dir.

**B3. `startNested` order (100a, `manager.ts`).** After the existing input checks and the first cap check (unchanged texts):
1. `by = this.nestGrants.has(parentId) ? 'session' : this.deps.getAccount(parent.summary.accountId)?.nestWithoutAsking === true ? 'account' : null`
   (the session grant wins when both hold).
2. `by !== null`: no card. Build a `PermissionRequest` exactly as the broker would (`id: randomUUID()`, same `toolName`, `input`, `decisionReason`
   as the card, `hasSuggestions: false`, `blockedPath: null`, `createdAt` now) plus `autoAllowed: by`; append
   `{ type: 'permission_request', request }` then `{ type: 'permission_resolved', requestId: request.id, answer: { kind: 'allow_once' } }`
   to the parent with `this.append`, publish, and go on to the second cap check and the start. The parent's status and `needsMeSince` do not
   change.
3. `by === null`: the card as today, with `offersSession: true` passed to `broker.ask` (B4). After the answer, `allow_session` adds `parentId`
   to `nestGrants`, then the start goes on as for `allow_once`. Any non-allow answer gives the existing refusal text.

**B4. The card flag (100a, `permissions.ts`).** `AskOptions.offersSession?: boolean`; `ask` copies it to `PermissionRequest.offersSession` only
when true (absent otherwise, so other cards' events are unchanged). `toResult` is unchanged: with no suggestions `allow_session` already
returns a plain allow.

**B5. Raw answers (100a, `manager.ts`).** `answer()` keeps the raw answer in `codexAnswers` when the session is hosted **or** the request's
`toolName` is `NEST_TOOL`; `startNested` reads the request id and the raw answer for all three start tools and deletes it in its `finally`
as today.

**B6. Card buttons (100b).** Label `Allow for this session` (P6) for all three start cards, tone plain, answer `{ kind: 'allow_session' }`:
- Claude `PermissionCard.tsx`: the existing button shows when `request.hasSuggestions || request.offersSession === true`.
- `codexCardView.ts` `CodexStartSession`: buttons `Allow once`, `Allow for this session`, `Deny`, in that order.
- `copilotCardView.ts` `startView`: buttons `Allow once`, `Allow for this session`, `Deny`, in that order. No note box, no Stop (unchanged).

**B7. Resolved lines (100b, P5).** When `request.autoAllowed` is set, the resolved label is `Allowed for this session` (`'session'`) or
`Allowed by the account setting` (`'account'`), in all three cards, before the answer switch. A start card answered with the button keeps
the existing labels (`Allowed for this session` on Claude, `Allowed for the session` on Codex and Copilot).

**B8. Account screen (100b, P8, P9).** `accountCards` returns `nesting` right after `usage` for all three providers:
Claude `['login','usage','nesting','folder','extensions','profiles','delete']`, Codex and Copilot `['login','usage','nesting','folder','profiles','delete']`.
`NestedSessionsCard.tsx` renders `<section className="card" aria-label="Nested sessions">` with heading `Nested sessions`, a checkbox labelled
`Start nested sessions without asking` (checked = `account.nestWithoutAsking === true`), and the hint
`Sessions on this account can start up to 5 nested sessions each without a card. Off, a card asks first, which stops a prompt injection from starting sessions on this subscription.`
(the 5 from `NESTED_MAX_OPEN`). Toggling calls `api.accounts.setNestWithoutAsking(account.id, checked)` and then the screen's refresh; while
the call runs the checkbox is disabled; an error shows with `friendlyError` in the card.

**B9. Tool description (100a, `server.ts`).** `START_DESCRIPTION` becomes:
`Start a nested Claunes session for a task: a real session on this profile, in this folder, shown under this one. The user may have to approve it first. Returns its link at once; you get a message when that task ends.`
`INSTRUCTIONS` is unchanged (decision 387 deferral).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface Account {
  // ...
  /** Slice 100 (B2): start nested sessions of this account's sessions without a card. Absent = off. Stored in profiles.json only. */
  nestWithoutAsking?: boolean
}
export interface PermissionRequest {
  // ...
  /** Slice 100 (B4): the start card offers "Allow for this session". */
  offersSession?: boolean
  /** Slice 100 (B3): no card was shown; this start was allowed by the session grant or the account switch. */
  autoAllowed?: 'session' | 'account'
}
// in ClaunesApi['accounts']:
    /** Slice 100 (B2): turns the account switch on or off; returns the account. */
    setNestWithoutAsking(id: AccountId, on: boolean): Promise<Account>

// src/main/sessions/permissions.ts
export interface AskOptions { /* ... */ offersSession?: boolean }

// src/main/profiles/store.ts
export type AccountChanges = /* existing */ & Partial<Pick<Account, 'nestWithoutAsking'>>

// src/main/profiles/accountsApi.ts: throws 'Invalid value' unless `on` is a boolean
setNestWithoutAsking: async (id, on) => store.updateAccount(parseId(id), { nestWithoutAsking: parseBoolean(on) })

// src/renderer/src/accounts/provider.ts
export type AccountCardKind = /* existing */ | 'nesting'
```

## Decisions

Follows 21 (nothing written to shared settings), 62, 63, 69 (nothing in a config dir), 581-604 (nesting; 585 revised by P1-P9), 677, 823,
826, 895 (start cards, widened by P6), 1014 (runs have no `start_session`), 1161 (three-digit ids).

- **P1** (decision 1162) Engines: Claude, Codex and Copilot all get the session button and the account switch. (waldo: All three)
- **P2** (decision 1163) The per-account switch is a toggle on the account screen, default off, stored in Claunes' own `profiles.json`. No card button sets it. (waldo: Account screen toggle)
- **P3** (decision 1164) "Allow for this session" lasts until Claunes quits, in memory only. (waldo: Until app quits)
- **P4** (decision 1165) A change of the parent's permission mode keeps the grant. (waldo: Grant stays)
- **P5** (decision 1166) A start without a card leaves a resolved line: `Allowed for this session` or `Allowed by the account setting`. (waldo: Resolved line)
- **P6** (decision 1167) Button label `Allow for this session` on all three start cards. (waldo)
- **P7** (decision 1168) A continuation (handover) does not keep the grant; it asks again unless its account has the switch on. (waldo: No, asks again)
- **P8** (decision 1169) Switch label `Start nested sessions without asking` with the warning hint of B8. (waldo: Short + warning)
- **P9** (decision 1170) The switch is its own card `Nested sessions`, right after Usage, on every provider. (waldo: Own card after Usage)
- **P10** (decision 1171) Cut: 100a main, then 100b renderer. (waldo)

Decision 585 is revised: the card shows in every permission mode unless the parent holds a session grant (P3) or its account has the switch
on (P2).

## Tests (Red first)

100a, `tests/nestedStartGrant.test.ts` (fake SDK, temp `CLAUNES_HOME`, the harness of `tests/nestedManager.test.ts`):
- Claude parent, start card answered `allow_session`: a child starts; a second `start_session` creates a second child with no pending request; the parent's events hold a second `permission_request` with `autoAllowed: 'session'` followed by its `permission_resolved` `allow_once`.
- Claude parent, first card answered `allow_once`: the second start shows a pending card again (`broker.pending(parent)` length 1).
- The first card's `permission_request` has `offersSession: true`; a Bash card of the same session has no `offersSession` key.
- Account `nestWithoutAsking: true`: the first start makes no pending request and the event has `autoAllowed: 'account'`; with both grant and switch, `autoAllowed` is `'session'`.
- The switch turned off between two starts (no grant): the second start shows a card.
- With 5 open children and the grant, the sixth start returns the cap text and appends no `permission_request`.
- A grant on parent A does not skip the card of parent B on the same account.
- A continuation of a granted parent shows the card on its first start.
- Codex parent (`CodexStartSession`) answered `allow_session`: the second start has no card and `autoAllowed: 'session'`; same for a Copilot parent (`CopilotStartSession`).
- A changed parent permission mode after the grant: the next start has no card (P4).
- `nestedServer.test.ts` (edited, one line): the start tool's description equals the B9 text.

100a, `tests/accountsNestSwitch.test.ts` (temp `profiles.json`):
- `setNestWithoutAsking(id, true)` returns the account with `nestWithoutAsking: true`; a new `ProfileStore` on the same file reads it back; `false` stores `false`.
- `setNestWithoutAsking(id, 'yes')` throws `Invalid value`; an unknown id throws `This account no longer exists.`
- The account's config dir holds no new file after the call (listing before and after equal).

100b, `tests/nestStartCards.test.ts`:
- `codexCardView` of `CodexStartSession` has button labels `['Allow once','Allow for this session','Deny']`; `copilotCardView` of `CopilotStartSession` the same.
- `codexAnsweredLabel`/`copilotAnsweredLabel` paths: a request with `autoAllowed: 'account'` resolves to `Allowed by the account setting`, `'session'` to `Allowed for this session`; without it, `allow_session` stays `Allowed for the session`.
- Claude `PermissionCard` rendered with `offersSession: true, hasSuggestions: false` shows a button `Allow for this session`; with neither it does not.

100b, `tests/nestedSessionsCard.test.ts`:
- `accountCards` for a Claude, a Codex and a Copilot account gives the B8 lists.
- The card renders the label, the hint with `5`, unchecked for an account without the field; clicking calls `setNestWithoutAsking(id, true)` once.

**Mutation (100a):** in `startNested`, drop `this.nestGrants.has(parentId) ? 'session' :` so only the switch counts. Must fail
"Claude parent, start card answered `allow_session` ...".

## Smoke

On a test copy only: `CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh` (scratch `--user-data-dir`, `CLAUNES_TEST_COPY=1`, fake SDK, a `Test-Nest`
profile on a `Test-*` account).
1. `sessions.send(parent, 'nest One|say hi')`: one pending `mcp__claunes-links__start_session` request with `offersSession: true`; answer
   `{ kind: 'allow_session' }`: child `One` exists.
2. `sessions.send(parent, 'nest Two|say hi')`: no pending request; child `Two` exists; the parent's events end with a `permission_request`
   with `autoAllowed: 'session'` and its `permission_resolved`.
3. A second parent on the same account: `nest Three|x` shows a card. Deny it. `accounts.setNestWithoutAsking(<account>, true)`, then
   `nest Four|x`: no card, `autoAllowed: 'account'`. The account's config dir listing is unchanged.
4. Screenshot the account screen: the `Nested sessions` card is between Usage and Folder and checked. Restart with `SMOKE_RESTART=<pid>`:
   the switch is still on; parent 1's next start shows a card again (grant gone, P3) unless the switch is on, so turn it off first.

## Manual steps for waldo

On a build copy (`scripts/build-app-copy.sh`), a real Claude session: ask "do this in a nested session: list the files here" twice; pick
"Allow for this session" the first time, see no card the second time and a line `Allowed for this session`. Turn the account switch on and
check a new session starts a child with `Allowed by the account setting`. Codex and Copilot the same if you have such an account.

## Files

- 100a owns `tests/nestedStartGrant.test.ts`, `tests/accountsNestSwitch.test.ts`; edits `src/shared/contracts.ts` (add-only), `src/main/sessions/permissions.ts`, `src/main/sessions/manager.ts` (`startNested`, `answer`, one field), `src/main/profiles/store.ts` (`AccountChanges`, `updateAccount`), `src/main/profiles/accountsApi.ts` (one method), `src/main/sessionLinks/server.ts` (`START_DESCRIPTION`), `tests/nestedServer.test.ts` (one assertion).
- 100b owns `src/renderer/src/accounts/NestedSessionsCard.tsx`, `tests/nestStartCards.test.ts`, `tests/nestedSessionsCard.test.ts`; edits `PermissionCard.tsx`, `codexCardView.ts`, `copilotCardView.ts`, `provider.ts`, `AccountScreen.tsx` (one `case 'nesting'`).
- 100b after 100a (it reads the new contract fields and API method).

## Done when

README rules updated (the nested sessions paragraph names the button and the switch), `STATUS.md` rows `done`, `claunes-reviewer` returns LAND
for each part, then the coder lands on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
