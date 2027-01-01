---
slice: 262
title: Nested session on another profile, and cardless starts from other accounts
parts: 262a, 262b, 262c
depends: 175, 186, 243, 258
notWith:
owns.262a: tests/crossAccountAllowStore.test.ts, tests/crossAccountAllowCards.test.ts
edits.262a: src/shared/contracts.ts, src/shared/remoteClasses.ts, src/main/profiles/store.ts, src/main/profiles/accountsApi.ts, src/main/sessions/manager.ts, tests/linkedSessionsManager.test.ts, tests/sessionMessagesManager.test.ts
owns.262b: tests/nestedOtherProfile.test.ts, tests/nestedOtherProfileServer.test.ts
edits.262b: src/main/assistant/targets.ts, src/main/sessions/manager.ts, src/main/sessionLinks/service.ts, src/main/sessionLinks/server.ts, src/main/sessionLinks/instance.ts, src/main/sessions/devFakeSdk.ts, tests/linkedSessionsManager.test.ts, tests/linkedSessionsServer.test.ts, tests/assistantTargets.test.ts
owns.262c: src/renderer/src/nested/otherProfile.ts, tests/otherAccountsList.test.ts, tests/nestedProfileTag.test.ts
edits.262c: src/renderer/src/accounts/NestedSessionsCard.tsx, src/renderer/src/accounts/AccountScreen.tsx, src/renderer/src/chat/PermissionCard.tsx, src/renderer/src/chat/codex/codexCardView.ts, src/renderer/src/chat/copilot/copilotCardView.ts, src/renderer/src/nested/NestedRows.tsx, src/renderer/src/nested/nested.css, src/renderer/src/schedules/ScheduledSection.tsx, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/operators/OperatorsSection.tsx, tests/nestedSessionsCard.test.ts, docs/user/linking-sessions.md, docs/user/local-models.md, docs/user/schedules.md, CHANGELOG.md
---

# Slice 262: Nested session on another profile, and cardless starts from other accounts

`now`. Depends on: 175 (linked sessions, `resolveTarget`), 186 (Local model accounts), 243 (Auto passes on), 258 (sessions on another computer, the
cap and re-check helpers in `startNested`). Decisions: 581-604 (nested), 1162-1171 (start without asking), 1381-1398 (messages), 1913-1925 (runs),
1968-1985 (linked), 2088 (local accounts), 2674-2682 (Auto). P1 revises 581, P4 revises 593 for a named profile, P2 and P3 revise 1975 and the
cross-account rule of slice 121. Owns: see frontmatter.

## Goal

A session on a Claude or Local model account can start a **nested session on another profile**, also on another account: `start_session` with a
`profile` and no `space`. The child runs in the parent's folder, shows under the parent and reports back when its task ends, exactly as a nested
session does today. And an account can **let the sessions of other accounts start sessions on it and message its sessions without a card**: a list
of ticked accounts on the paying account's screen.

Trigger (waldo, 2027-01-01): an orchestrator on a local model (no credit limit) that follows up a queue and hands each coding task to a nested
session on a Claude profile, unattended.

Out of scope: Codex and Copilot parents naming a profile (P5), Codex and Copilot profiles as a target (decision 1702), operators'
`start_in_space`, the Dozer Assistant and starts or messages on another computer (P16), an `Allow for this session` button across accounts (P11), a
`model` parameter on `start_session` (P4), any extra limit on cardless starts (P8).

## Verified against the code (2027-01-01, commit 2ed703e, `origin/main`)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `startNested(parentId, input: { title, prompt }, signal)` starts the child with `profileId: p.profileId`, `accountId: p.accountId`, `permissionMode: p.permissionMode` and `{ title, parentSessionId, model: p.model, from }` | `src/main/sessions/manager.ts:2125`, `:2212-2223` | B5 gives it a named profile. |
| `startSession` takes the account from `request.accountId ?? profile.accountId`, and the model from `localModelOf(account) ?? (nested ? nested.model : ...)` | `manager.ts:763` and the lines above it | Passing the target profile's id and `nested.model = profile.defaultModel ?? null` is enough; a local account keeps its one model. No change in `startSession`. |
| The nested card is skipped by `nestGrants` (session) or the parent account's `nestWithoutAsking` | `manager.ts:2163-2168` | Unchanged inside one account. |
| A linked start on another account always asks: `by = crossAccount ? null : ...`, `offersSession: !crossAccount` | `manager.ts:2268-2296` | B3 adds the allow-list. |
| A message to another account always asks: `by = !assistantSender && !crossAccount ? this.cardlessSend(...) : null` | `manager.ts:2957-2969`, `cardlessSend` `:2996` | B4 adds the allow-list, inside the same brake. |
| After the waits of a start the account switch is read again: `accountSwitchGone(starter, by)` returns `This account no longer starts sessions without asking. Try again.` | `manager.ts:2488-2491`, called at `:2206` and `:2315` | B2.3 adds the same second look for the allow-list. |
| A cardless start leaves its resolved line through `autoAllowed`, typed `'session' \| 'account' \| 'space'` | `src/shared/contracts.ts:610`; `manager.ts:2494` (`skippedCard`) | B1.1 adds `'otherAccount'`. |
| The link service refuses a profile without a space: `Give a space with the profile, or leave both out for a nested session.` | `src/main/sessionLinks/service.ts:269` | B5.1 routes it to `startNested`. |
| `resolveTarget` needs a space; the named-profile branch uses the private `usableProfiles`, which accepts Claude and Local model accounts and refuses Codex and Copilot ones | `src/main/assistant/targets.ts:17-21`, `:66`, `:82-99` | B5.2 exports that branch as `resolveProfile`. |
| The manager reaches the targets as `this.deps.assistant?.targets()` | `manager.ts:288`, `:2251` | `startNested` uses the same port. |
| The end notice finds the parent through `parentSessionId` only, and a continuation of a nested session on another account stays nested | `manager.ts:3441` (`deliverToParent`), `:1927` | A child on another account needs nothing new for the notice, the tree or `mark_session_done`. |
| A nested session cannot nest, a chat cannot be a parent | `manager.ts:2136-2137` | Unchanged (P15.7). |
| The Dozer link tools of a session depend on its own profile: `dozerOff = dozerToolsOff({ chat, assistant, profile, account })` | `manager.ts:3661-3667` | A parent on a Local model profile needs **Dozer tools** on; nothing to code. |
| Account settings of this kind: field on `Account`, `store.updateAccount`, `accountsApi.setNestWithoutAsking`, `'accounts:setNestWithoutAsking'` in `FORWARDED`; a list field is persisted as `setAlwaysAllowedTools` does | `contracts.ts:70-72`, `:932`; `src/main/profiles/store.ts:180`, `:503-513`; `src/main/profiles/accountsApi.ts:80`; `src/shared/remoteClasses.ts:25` | B1 follows them; `tests/remoteClassesComplete.test.ts` fails on an unclassified call. |
| The bridge is generic per group (`API_GROUPS` holds `accounts`) | `src/shared/ipc.ts:4` | No preload or ipc edit for a new `accounts` method. |
| The card `Nested sessions` is `NestedSessionsCardView` with `NEST_SWITCH_HINT`; the account screen renders it with `api.accounts.setNestWithoutAsking` | `src/renderer/src/accounts/NestedSessionsCard.tsx:7-37`; `AccountScreen.tsx:263` | B6 adds the list below the switch. |
| The resolved-line labels live in three places | `src/renderer/src/chat/PermissionCard.tsx:17-21`; `chat/codex/codexCardView.ts:155-158`; `chat/copilot/copilotCardView.ts:134-137` | B7. |
| A child row is the arrow, the badge and the title; a remote row has a muted tag `.sp-host` | `src/renderer/src/nested/NestedRows.tsx:29-41`, `:72-77`; `schedules/ScheduledSection.tsx:74-79`; `remote/remote.css:222-237` | B8 adds the profile tag. |
| `NestedRows` is rendered by `SpacesSection.tsx:180` and `OperatorsSection.tsx:113`; `ScheduledSectionView` by `ScheduledSection.tsx:271` | `grep -rn "NestedRows\|<ScheduledSectionView" src/renderer/src` | B8.3 names the three callers. |
| The fake SDK command `nest <title>\|<prompt>` matches `/\bnest ([^\|\n]{1,80})\|([^\n]+)/i` | `src/main/sessions/devFakeSdk.ts:622` | B5.8 uses the word `nestp`, which that pattern does not match. |
| `ProviderTag` renders `Local`, `Codex` or `Copilot`, and nothing for a Claude account | `src/renderer/src/accounts/ProviderTag.tsx:6-10` | The list rows of B6 use it as is. |

## Behaviour

### Part 262a: the allow-list in main

#### B1 Storage and call

1. `src/shared/contracts.ts` (add-only): `Account.allowedFromAccounts?: AccountId[]` (absent = none; stored in `profiles.json` only, never in a
   config dir); `PermissionRequest.autoAllowed` becomes `'session' | 'account' | 'space' | 'otherAccount'`; `DozerApi['accounts']` gains
   `setAllowedFrom(id: AccountId, fromId: AccountId, on: boolean): Promise<Account>`.
2. `ProfileStore.setAllowedFrom(id, fromId, on)` in `src/main/profiles/store.ts`, beside `removeAlwaysAllowedTool`:
   - account `id` missing or deleted: `ProfileError('This account no longer exists.')`;
   - `fromId === id`: `ProfileError('An account cannot allow itself.')`;
   - `on === true` and account `fromId` missing or deleted: `ProfileError('This account no longer exists.')`;
   - the new list is the stored list without ids of accounts that are missing or deleted (P15.4), then with `fromId` appended (on, if absent) or
     removed (off); an empty list deletes the field; persisted with `validateAccount` and `persist` exactly as `setAlwaysAllowedTools` (`:503`).
   - Returns the account.
3. `src/main/profiles/accountsApi.ts`: `setAllowedFrom: async (id, fromId, on) => store.setAllowedFrom(parseId(id), parseId(fromId), parseBoolean(on))`.
4. `src/shared/remoteClasses.ts`: `'accounts:setAllowedFrom'` in `FORWARDED`, right after `'accounts:setNestWithoutAsking'`.

#### B2 The rule (`manager.ts`)

1. `private allowedFrom(sourceAccountId: string | null | undefined, targetAccountId: string): boolean`: true only when both accounts exist
   (`this.deps.getAccount`), neither has a `deletedAt`, the ids differ and `target.allowedFromAccounts?.includes(source.id) === true`.
2. The entry alone decides (P7): the source account's `nestWithoutAsking` and the session grants play no part across accounts.
3. `private allowGone(starter: LiveSession, by: 'session' | 'account' | 'otherAccount' | null, targetAccountId: string): LinkReply | null`: when
   `by === 'otherAccount'` and `allowedFrom(starter.summary.accountId, targetAccountId)` is false, returns
   `{ text: 'That account no longer lets this account start sessions without asking. Try again.', isError: true }`; else `null`. Called right
   after every `accountSwitchGone` call of a start this slice touches.
4. Unticking works from the next start or message; nothing running is stopped (P15.5).

#### B3 Linked start on another account (`startLinked`, `manager.ts:2268-2316`)

1. `by` becomes: `crossAccount ? (this.allowedFrom(starter.summary.accountId, target.account.id) ? 'otherAccount' : null) : <today's expression>`.
2. `by === 'otherAccount'` leaves the resolved line through the existing `by !== null` branch, with `autoAllowed: 'otherAccount'`.
3. `offersSession: !crossAccount` and the `allow_session` grant stay as they are (P11).
4. After `accountSwitchGone(starter, by)` at `:2315`: `const gone = this.allowGone(starter, by, target.account.id); if (gone) return gone`.
5. The mode rule of slice 243 is untouched: a cardless start by the list opens in Auto when the starter is in Auto (P22, as decision 2677).
6. `startLinkedRemote` is not touched (P16).

#### B4 Message to another account (`sendToSession`, `manager.ts:2957-2969`)

1. New `private cardlessCross(sender: LiveSession, targetAccountId: string, pairKey: string): 'otherAccount' | null`: `null` when
   `this.brake.count(pairKey) >= MESSAGE_CARDLESS_MAX`, else `'otherAccount'` when `allowedFrom(sender.summary.accountId, targetAccountId)`, else `null`.
2. `by` becomes: `assistantSender ? null : crossAccount ? this.cardlessCross(sender, subject.summary.accountId ?? '', pairKey) : this.cardlessSend(sender, pairKey)`.
   The types of `by` in `sendCard` and its callers widen to include `'otherAccount'`.
3. `offersSession` stays `!crossAccount && !assistantSender`. The brake counts such a send like any cardless one: after 5 in a row to one
   receiver the card shows again (P3). The notice `This session can now read ...` after a send across accounts stays.
4. Messages to a session on another computer are not touched (P16).

### Part 262b: the nested start on another profile in main

#### B5 `start_session` with a profile and no space

1. `LinkService.start` (`src/main/sessionLinks/service.ts:269`): the line that refuses a profile without a space goes. With `profile !== ''` and no
   space and no computer: `this.deps.startNested(readerId, { title: input.title, prompt: input.prompt, profile: input.profile as string }, signal)`
   (`Nested sessions are not available.` when the dep is absent, as today). `LinkDeps.startNested` and `instance.ts:52` carry `profile?: string`.
2. `src/main/assistant/targets.ts`: new export `resolveProfile(deps, name)`; it holds the named-profile branch of `resolveTarget` (`:91-97`) with
   the same two error strings, and `resolveTarget` calls it. No behaviour of `resolveTarget` changes.
3. `startNested(parentId, input: { title: string; prompt: string; profile?: string }, signal)`. With `named = input.profile?.trim() ?? ''` empty,
   nothing changes. Otherwise, after the title and prompt checks and before the first cap check:
   - a Codex or Copilot parent: refuse `Give a space with the profile, or leave both out for a nested session.` (P5);
   - `this.deps.assistant?.targets()` undefined: refuse `Nested sessions on another profile are not available.`;
   - `resolveProfile(targets, named)` not ok: refuse with its `error`;
   - the resolved profile is the parent's own (`profile.id === parent.summary.profileId`): continue as a plain nested start, as if no profile
     was given (P15.1);
   - else `other = { profile, account }` and `crossAccount = other.account.id !== (parent.summary.accountId ?? '')`.
4. With `other` set, the card differs in three ways:
   - input `{ title: input.title, prompt: input.prompt, profile: other.profile.name }`;
   - decision reason `Starts a nested session on the profile <profile name> (<account label>), in this folder, in <parent.summary.permissionMode> mode. It runs on that subscription.`
     when `crossAccount`, and the same sentence ending `It runs on this subscription.` when only the profile differs (P17);
   - `by`: same account: today's expression (session grant, then the account switch, P15.2); `crossAccount`:
     `this.allowedFrom(parent.summary.accountId, other.account.id) ? 'otherAccount' : null`, the card gets `offersSession: false`, and an
     `allow_session` answer adds nothing to `nestGrants` (P11).
5. After the card and the existing second cap checks and `accountSwitchGone`: `allowGone(parent, by, other.account.id)`; then
   `resolveProfile(targets, other.profile.name)` again: not ok refuses with its error, another profile id or account id refuses
   `The profile changed while the card was open. Call list_profiles and try again.` (P15.6).
6. The start: `startSession({ profileId: other.profile.id, projectPath: p.projectPath, permissionMode: p.permissionMode, firstMessage }, { title, parentSessionId: parentId, model: other.profile.defaultModel ?? null, from })`.
   No `accountId` in the request. The child gets the target profile's setup and the parent's permission mode (P15.3, decision 586). Everything after
   the start (`grantChild`, the notice, the cap, handover, `mark_session_done`) is unchanged.
7. Result text with `other` set: `Started nested session "<title>" on the profile <profile name> (<account label>): dozer://session/<id>. You get a message when this task ends. Watch it with read_session or wait_for_session.`
   and for a scheduled run `Started nested session "<title>" on the profile <profile name> (<account label>): dozer://session/<id>. Wait for it with wait_for_session before report_run.`
   Refusals keep their texts (`The user did not allow this nested session.`, `Could not start the nested session: <message>`).
8. `src/main/sessionLinks/server.ts`: in `START_DESCRIPTION` the sentence
   `Without space: a nested session on this profile, in this folder, shown under this one; you get a message when its task ends.` becomes
   `Without space: a nested session in this folder, shown under this one, on this profile or on the profile you name (from list_profiles); you get a message when its task ends.`
   `PROFILES_DESCRIPTION` becomes `List the Claude profiles a nested or linked session can use, with their account. With computer: those of that computer.`
   Nothing else in the file changes.
9. Fake SDK (`src/main/sessions/devFakeSdk.ts`): a line starting with `nestp <profile>|<title>|<prompt>` calls `start_session` with
   `{ title, prompt, profile }`, checked before the `nest` command; one line in the header comment.

### Part 262c: the window, the guide and the changelog

#### B6 The list in the card `Nested sessions` (`src/renderer/src/accounts/NestedSessionsCard.tsx`)

1. `NEST_SWITCH_HINT`: the sentence `A message to another account on this computer always asks.` becomes
   `A start on or a message to another account on this computer asks, unless that account ticked this one under From other accounts.`
2. Below the switch, inside the same card: `<h4>From other accounts</h4>`, then `<p className="muted small">` with
   `OTHER_ACCOUNTS_HINT = 'Sessions of an account ticked here can start sessions on this account and message its sessions without a card. They run on this subscription. Unticked, a card asks first.'`,
   then one `<label>` per other account: a checkbox, the account label and `<ProviderTag account={other} />`. No other account:
   `<p className="muted small">There is no other account.</p>`.
3. Other accounts: every account of the shell state that is not this one and has no `deletedAt`, every provider (P9), sorted by label
   case-insensitive, ties by id. A box is checked when `account.allowedFromAccounts` holds that id.
4. A click calls `api.accounts.setAllowedFrom(account.id, other.id, checked)` then the shell's `refresh`; while it runs every box of the card is
   disabled; an error shows in the card's existing `form-error` paragraph through `friendlyError`. Exported helper
   `applyAllowFrom(accountId, fromId, on, set, refresh): Promise<string | null>`, shaped like `applyNestSwitch`.
5. `AccountScreen.tsx:263` passes the other accounts and `(id, fromId, on) => api.accounts.setAllowedFrom(id, fromId, on)`.

#### B7 The resolved line

`autoAllowed === 'otherAccount'` reads `Allowed by the other account's setting` in `answeredLabel` (`PermissionCard.tsx`), `codexAnsweredLabel`
and `copilotAnsweredLabel`, one line each beside the `'account'` line.

#### B8 The profile tag on a child row

1. `src/renderer/src/nested/otherProfile.ts`: `otherProfileOf(child, all, profiles, accounts): { name: string; title: string } | null`. `null`
   when the child has no `parentSessionId`, its parent is not in `all`, both have the same `accountId`, or the child's profile or account is
   unknown. Else `name` is the profile name and `title` is `Runs on the profile <profile name> (<account label>)`.
2. `NestedRows` and `ScheduledSectionView` get an optional prop `profileTag?(session: SessionSummary): { name: string; title: string } | null`.
   A child row (`depth === 1`, `isChild`) with a tag renders `<span className="sp-profile" title={tag.title}>{tag.name}</span>` right after the
   title span. Rows of another computer are untouched.
3. `SpacesSection.tsx:180`, `OperatorsSection.tsx:113` and `ScheduledSection.tsx:271` pass
   `(s) => otherProfileOf(s, summaries, profiles, accounts)` from `useOverview()`.
4. `.sp-profile` is appended to `nested.css` with the declarations of `.sp-host` (`remote/remote.css:225-237`).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
interface Account { allowedFromAccounts?: AccountId[] }
interface PermissionRequest { autoAllowed?: 'session' | 'account' | 'space' | 'otherAccount' }
// DozerApi['accounts']
setAllowedFrom(id: AccountId, fromId: AccountId, on: boolean): Promise<Account>

// src/main/profiles/store.ts
setAllowedFrom(id: AccountId, fromId: AccountId, on: boolean): Account

// src/main/assistant/targets.ts
export function resolveProfile(deps: TargetDeps, name: string): { ok: true; profile: Profile; account: Account } | { ok: false; error: string }

// src/main/sessions/manager.ts
async startNested(parentId: SessionId, input: { title: string; prompt: string; profile?: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }>
private allowedFrom(sourceAccountId: string | null | undefined, targetAccountId: string): boolean
private allowGone(starter: LiveSession, by: 'session' | 'account' | 'otherAccount' | null, targetAccountId: string): LinkReply | null
private cardlessCross(sender: LiveSession, targetAccountId: string, pairKey: string): 'otherAccount' | null

// src/main/sessionLinks/service.ts (LinkDeps)
startNested?(parentId: string, input: { title: string; prompt: string; profile?: string }, signal?: AbortSignal): Promise<LinkResult>

// src/renderer/src/nested/otherProfile.ts
export function otherProfileOf(
  child: Pick<SessionSummary, 'parentSessionId' | 'accountId' | 'profileId'>,
  all: readonly Pick<SessionSummary, 'id' | 'accountId'>[],
  profiles: readonly Pick<Profile, 'id' | 'name'>[],
  accounts: readonly Pick<Account, 'id' | 'label'>[]
): { name: string; title: string } | null
```

## Decisions

Follows 583 (one level, cap 5), 586 (the parent's mode), 589-592 (grant and notice), 594 (the parent's folder), 1702 (no Codex or Copilot
target), 1913-1916 (runs), 2677 and 2680 (Auto). Answers by waldo in the spec session, 2027-01-01; P22 under his instruction in that session
"Be autonomous, follow your own recommendations".

| P | Question | Answer |
|---|---|---|
| P1 | Nested session on another profile (revises 581) | `start_session` with a profile and no space starts a nested session on that profile, in any direction between Claude and Local model profiles, also on another account. |
| P2 | Card across accounts (revises 1975) | An allow-list on the target account: the accounts ticked there start and message without a card; every other account gets the card. |
| P3 | What the list covers | Nested starts, linked starts and messages. Messages keep the brake of 5 per pair. |
| P4 | Model (revises 593 for a named profile) | The target profile's default model; a Local model account runs its one model. No `model` parameter. |
| P5 | Parents | Claude and Local model parents. A Codex or Copilot parent that names a profile without a space keeps today's refusal. |
| P6 | Scheduled runs | Same rules; without an entry the card waits in Needs me. |
| P7 | Condition | The entry alone; the starting account's own switch plays no part across accounts. |
| P8 | Extra limit | None beyond the existing caps. |
| P9 | Which accounts | Every account shows the list and every other account can be ticked, all providers. |
| P10 | Placement | Inside the card `Nested sessions`, below the switch. |
| P11 | `Allow for this session` across accounts | Not offered, as today. |
| P12 | Sidebar | A child on another account than its parent shows its profile name as a muted tag, in Spaces, Operators and Scheduled. |
| P13 | List text | Heading `From other accounts`, the hint of B6.2, `There is no other account.` |
| P14 | Resolved line | `Allowed by the other account's setting`, its own `autoAllowed` value. |
| P15 | Small rules | (1) the parent's own profile is a plain nested start; (2) another profile on the same account follows today's same-account card rules; (3) the target profile's setup, the parent's mode; (4) a deleted ticked account is ignored and dropped at the next save; (5) unticking works from the next start or message; (6) the profile is resolved again after the card; (7) a nested session still cannot nest. |
| P16 | Out of scope | Operators, the Assistant and another computer keep their own rules. |
| P17 | Card text | B5.4, naming profile and account; `that subscription` across accounts, `this subscription` otherwise. |
| P18 | Tool texts | B5.7 and B5.8 literally. |
| P19 | Guide and changelog | The lines under "User guide and changelog". |
| P20 | Cut | 262a the list in main, 262b the nested start in main, 262c the window, guide and changelog. |
| P21 | Remaining texts | The hint sentence of B6.1, the refusals of B2.3 and B5.3, `An account cannot allow itself.`, the tag's hover text, the run result of B5.7 and the tip. |
| P22 | Auto and the list | A start that skips the card by the list opens in Auto when its starter is in Auto, as the other cardless starts do (2677). Accepted cost as there. |

## Tests (Red first)

262a:
- T1 `tests/crossAccountAllowStore.test.ts`: temp `DOZER_HOME`, accounts A and B; `setAllowedFrom(A, B, true)` returns A with `allowedFromAccounts: [B]`, twice gives one entry, a reload of the store reads it back; `false` deletes the field.
- T2 same file: `setAllowedFrom(A, A, true)` throws `An account cannot allow itself.`; an unknown or deleted `fromId` with `on` throws `This account no longer exists.`; an unknown `id` throws the same.
- T3 same file: A allows B and C; C is deleted; `setAllowedFrom(A, B, true)` stores `[B]` only.
- T4 same file: `createAccountsApi(...).setAllowedFrom('a', 'b', 'yes')` rejects on the non-boolean; `tests/remoteClassesComplete.test.ts` passes with the new call classified.
- T5 `tests/crossAccountAllowCards.test.ts`: the setup of `tests/linkedSessionsManager.test.ts` with the target profile on account B and `B.allowedFromAccounts = [A]`: `startLinked` raises no card, the starter's log has a `permission_request` with `autoAllowed: 'otherAccount'` and a resolved line, the child runs on B.
- T6 same file: without the entry, and with A's `nestWithoutAsking: true`, the card is raised with no session offer; Deny returns `The user did not allow this linked session.` (the entry alone decides, both ways).
- T7 same file: the entry is removed while the start waits (as the existing `accountSwitchGone` test does for the switch): the result is `That account no longer lets this account start sessions without asking. Try again.` and no session starts.
- T8 same file: the setup of `tests/sessionMessagesManager.test.ts`, sender on A, receiver on B with `allowedFromAccounts: [A]`: five sends are delivered without a card with `autoAllowed: 'otherAccount'`, the sixth raises the card; without the entry the first raises it.
- T9 same file: an Assistant sender with the entry still gets the card.

Mutation (262a): in `allowedFrom`, test `source.allowedFromAccounts?.includes(target.id)` instead of the target's list. T5 and T8 must fail.

262b:
- T10 `tests/nestedOtherProfile.test.ts`: fake SDK, parent on profile PA (account A, a local account), profile PB on Claude account B with `defaultModel: 'sonnet'`, `B.allowedFromAccounts = [A]`: `startNested(parent, { title, prompt, profile: 'PB' })` raises no card; the child has `profileId` PB, `accountId` B, `parentSessionId` the parent, the parent's `projectPath` and `permissionMode`, `model: 'sonnet'`; the result text equals B5.7.
- T11 same file: when the child's turn ends, the parent gets the done notice as for a same-profile child.
- T12 same file: without the entry the card's input holds `profile: 'PB'`, its reason equals the cross-account sentence of B5.4 and it offers no session grant; Deny returns `The user did not allow this nested session.`
- T13 same file: PB2 on the parent's own account with `nestWithoutAsking: true`: no card, `autoAllowed: 'account'`, the reason ends `It runs on this subscription.`, the child runs on PB2 with PB2's default model.
- T14 same file: naming the parent's own profile starts a plain nested child: the card input has no `profile` and the child's model is the parent's.
- T15 same file: an unknown name returns `No Claude profile is named "X". Call list_profiles.`; a Codex parent returns `Give a space with the profile, or leave both out for a nested session.`; a nested parent returns today's refusal.
- T16 same file: the profile moves to another account while the card is open: `The profile changed while the card was open. Call list_profiles and try again.`
- T17 same file: a scheduled run as parent gets the run text of B5.7, and the child counts in `busyChildren`.
- T18 same file: target on a local account: the child's model is the account's model, whatever the profile's default.
- T19 `tests/nestedOtherProfileServer.test.ts`: `LinkService.start` with a profile and no space calls `startNested` with that profile; the description strings equal B5.8.
- T20 `tests/assistantTargets.test.ts` (edit): `resolveProfile` returns the profile, the unknown-name error and the two-profiles error; `resolveTarget`'s existing expectations stay green.
- T21 `tests/linkedSessionsManager.test.ts` (edit): the old expectation of the refusal for a profile without a space is replaced by T19's route.

Mutation (262b): in `startNested`, pass `model: p.model` for a named profile. T10 and T13 must fail.

262c:
- T22 `tests/otherAccountsList.test.ts`: `NestedSessionsCardView` with two other accounts (one local) renders `From other accounts`, the hint, the labels sorted, the `Local` tag, the box of the allowed one checked; with none it renders `There is no other account.`
- T23 same file: a click calls `onAllowFrom(id, true)` once; `applyAllowFrom` calls `set` then `refresh` and returns the friendly error when `set` rejects.
- T24 `tests/nestedSessionsCard.test.ts` (edit): the hint holds the new sentence of B6.1.
- T25 `tests/nestedProfileTag.test.ts`: `otherProfileOf` returns the name and hover text for a child on another account, and `null` for the same account, a missing parent and an unknown profile; `NestedRows` and `ScheduledSectionView` render `.sp-profile` only on such a child row.
- T26 same file: the three label functions return `Allowed by the other account's setting` for `autoAllowed: 'otherAccount'`.

Mutation (262c): in `otherProfileOf`, compare `profileId` instead of `accountId`. T25 must fail (a child on another profile of the same account gets a tag).

## Smoke

`scripts/smoke.sh` with a scratch `DOZER_HOME` and `--user-data-dir`, `DOZER_TEST_COPY=1`, the fake SDK, two accounts with the profiles `Test-A`
and `Test-B`, and one scratch space. Set `DOZER_HOME` on the launch command itself. In the space, a session on `Test-A` with the prompt
`nestp Test-B|Smoke child|hello`: the card names `Test-B` and its account; after Allow the child shows under the parent with the tag `Test-B`, and
the parent gets the notice when it ends. On the account screen of `Test-B`'s account, tick `Test-A`'s account under `From other accounts`, then
send the same prompt again: no card, and the line `Allowed by the other account's setting`. Stop only the smoke's own pid.

Manual steps for waldo: in the real app, turn **Dozer tools** on for a Local model profile, tick that local account on a Claude account, and ask a
session on the local profile in Auto to start a nested session on the Claude profile; check that it starts without a card and reports back.

## User guide and changelog

All in 262c.
- `docs/user/linking-sessions.md`, step 3, appended: `Ask for another profile ("in a nested session on the profile Work") and the child runs on that profile and its account, in the same folder. The card names the profile and the account, and the child's row shows the profile name.`
- Same page, step 6, appended: `Under **From other accounts** in the same card you tick the accounts whose sessions may start sessions on this account and message its sessions without a card. The card then says` followed by `Allowed by the other account's setting` in backticks and a full stop.
- Same page, `## Limits`, the line `A message to a session of **another account** on this computer always asks. ...` becomes `- A start on or a message to **another account** on this computer asks, unless that account ticked yours under **From other accounts**. **Allow for this session** is not offered for it.`
- `docs/user/local-models.md`, under `## Tips`, a new section `### Hand the coding to Claude` with the text `A session on a local model can hand the coding to Claude: ask it to start a nested session on one of your Claude profiles. Tick the local account under **From other accounts** on that Claude account and it starts without a card.`
- `docs/user/schedules.md:47`, appended: `A start on another account asks unless that account ticked the run's account under **From other accounts**.`
- `CHANGELOG.md` under `## Unreleased`: `- A session can now start a nested session on another profile, for example a local model that hands coding to Claude, and an account can let the sessions of other accounts start and message sessions on it without a card.`

## Files

262a owns its two test files and edits the files in `edits.262a`. 262b owns its two test files and edits the files in `edits.262b`. 262c owns
`src/renderer/src/nested/otherProfile.ts` and its two test files and edits the files in `edits.262c`. The parts run in order: 262a and 262b both
edit `manager.ts`, and 262c shows what they store. One-line edits to shared files: `src/shared/contracts.ts` (add-only, 262a).

## Done when

The README rules hold, the three `STATUS.md` rows are done, `dozer-reviewer` returned LAND for each part, and each part landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
