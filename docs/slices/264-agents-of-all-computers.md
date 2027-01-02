---
slice: 264
title: Agents of all computers
parts: 264a, 264b, 264c, 264d
depends: 169, 215, 258, 259
notWith: 260
owns.264a: src/shared/remoteAgents.ts, src/main/brain/agentsView.ts, src/main/brain/loginKey.ts, tests/agentsView.test.ts, tests/agentsHost.test.ts
edits.264a: src/shared/contracts.ts, src/shared/remoteClasses.ts, src/main/brain/snapshot.ts, src/main/ipc/brain.ts, src/main/auth/service.ts, src/main/remote/host.ts, src/main/sessionLinks/service.ts, tests/brainSnapshot.test.ts, tests/remoteOperatorsHost.test.ts, tests/sessionLinksRemoteRead.test.ts, tests/sessionLinksRemoteWait.test.ts
owns.264b: src/main/remote/agentsFeed.ts, src/main/remote/answer.ts, tests/agentsFeed.test.ts, tests/agentsWatch.test.ts, tests/remoteAnswer.test.ts
edits.264b: src/shared/contracts.ts, src/shared/remoteClasses.ts, src/main/remote/watch.ts, src/main/remote/watchInstance.ts, src/main/ipc/remote.ts
owns.264c: src/renderer/src/brain/remote/merge.ts, src/renderer/src/brain/remote/useRemoteAgents.ts, src/renderer/src/brain/remote/useLogins.ts, src/renderer/src/brain/remote/ComputerPicker.tsx, src/renderer/src/brain/remote/RemoteLines.tsx, tests/agentsMerge.test.ts, tests/agentsRemoteView.test.ts
edits.264c: src/renderer/src/brain/BrainScreen.tsx, src/renderer/src/brain/model.ts, src/renderer/src/brain/brain.css, src/renderer/src/brain/lenses/lens.ts, src/renderer/src/brain/lenses/timeline/TimelineLens.tsx, src/renderer/src/brain/lenses/needs/NeedsLens.tsx, src/renderer/src/brain/lenses/quota/quota.ts, src/renderer/src/brain/lenses/quota/QuotaLens.tsx, src/renderer/src/brain/lenses/map/MapLens.tsx, src/renderer/src/shell/Sidebar.tsx, tests/brainQuota.test.ts, tests/brainQuotaView.test.ts, tests/brainNeedsView.test.ts, tests/brainMapView.test.ts, tests/brainTimelineView.test.ts
owns.264d: src/renderer/src/brain/RemoteBrainChat.tsx, tests/agentsRemoteChat.test.ts, tests/agentsRemoteAnswer.test.ts
edits.264d: src/renderer/src/brain/BrainChat.tsx, src/renderer/src/brain/BrainScreen.tsx, src/renderer/src/brain/remote/merge.ts, src/renderer/src/brain/lenses/needs/NeedsLens.tsx, src/renderer/src/remote/RemoteSessionRoute.tsx, tests/agentsMerge.test.ts, docs/user/agents.md, docs/user/remote.md, CHANGELOG.md
---

# Slice 264: Agents of all computers

`queued`. Depends on: 169, 215, 258, 259 (all done). Never beside 260 (P18). Decisions followed: 1131, 1141, 1491 to 1498, 1502 to 1510, 1551 to 1565, 1930 to 1957; P8
revises small rule 12 of spec 258 (decision 2813); P1 to P21 below are decisions 2874 to 2894. Four parts, strictly in order: 264a main (the computer that runs the
sessions), 264b main (the computer that shows them), 264c the six tabs, 264d chat, answers, lines, guide.

## Goal

The Agents screen shows the agents of this window and of every computer under Remote hosts, on all six tabs and in 2D and 3D. The user can narrow it to one computer, chat with
an agent there in the side panel and allow or deny its permissions, without leaving the screen.

Out of scope, by name:
- **A computer that is only connected to this one** and not under Remote hosts (P2).
- **Hand over of a remote session** from the Agents screen (P6); a tab per computer (P3); a remembered picker (P13).
- **Renaming, marking Done or a row menu** for remote agents on this screen.
- **The sidebar's 20 rows per computer** (1498): they stay. Only the Agents screen gets every open session (P10).
- **The lobe layout** (`centres` in `layout.ts`): unchanged; lobes past four stay on the circle it has.
- **Empty texts of the Timeline, Needs me, Quota and Map tabs:** unchanged.

Words used below: the **shown side** is the computer whose data the window's normal calls return (this computer, or the host while the window is switched). Every other source is a
**group**: a host, or `This Mac` (`hostId: null`) while the window is switched.

## Verified against the code (2027-01-02, 3355457, 1.6.1)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The screen takes its sessions, accounts, spaces from `useOverview()`; nothing remote | `src/renderer/src/brain/BrainScreen.tsx` (`BrainScreen`), `useBrainData.ts` | One merge step before `toBrainModel` feeds every tab |
| `toBrainModel` is pure; lobes follow the neurons' accounts, colours follow the index of `accounts` by `createdAt`, then id | `src/renderer/src/brain/model.ts:189`, `lenses/colors.ts` (`accountIndex`) | Remote accounts get a late `createdAt`, so local colours never move |
| Spaces, Timeline, Needs me and Map group by `groupOf({ projectPath }, spaces, chatFolder)` only | `src/renderer/src/brain/lenses/groups.ts:12`, used in `spaces.ts`, `timeline.ts`, `NeedsLens.tsx`, `map.ts` | The merge rewrites `projectPath` of a remote summary; no grouping code changes |
| An empty `projectPath` matches no space and no chat folder | `groups.ts:12`, `src/shared/chat.ts:7` | It lands in `Other spaces` |
| A remote summary of a plain chat has `profileId === ''` | `src/renderer/src/overview/SessionView.tsx:89` | The chat test for remote sessions |
| `mergeRemote(spaces, groups, attached, links)` gives the remote rows per space, skips hidden spaces, merges nothing while attached | `src/renderer/src/remote/spaceMatch.ts` | Reused as it is |
| A background (watch) connection may call only `WATCH_CHANNELS`, and gets only Dozer `session:summary` and `operators:changed` | `src/main/remote/host.ts:55, :353` | One more channel and four more events |
| A test pins `WATCH_CHANNELS` to two names | `tests/remoteOperatorsHost.test.ts:106` | It changes in 264a |
| The host runs a call through `apiRouter.dispatch`, so a channel must be a method of `DozerApi` with a class | `src/main/remote/hostInstance.ts`, `src/main/ipc/router.ts`, `tests/remoteClassesComplete.test.ts` | New methods `brain.agents` and `brain.logins`, class `forwarded` |
| `originKey` is added by the host only to `sessions:listOpen` and `session:summary` | `src/main/remote/host.ts:235, :345` | `brain:agents` gets it too, else no space matches by repo |
| `callOn` runs any call over the live connection, watch or full, also an answer in parts | `src/main/remote/watch.ts:601, :478` | The feed uses it |
| `swap` (watch to full and back) keeps the group's rows and state; `connFailed` and `giveUp` clear them | `src/main/remote/watch.ts:584, :254, :291` | `hold` versus `down` in B4 |
| A connection is refused when the versions differ | `src/main/remote/host.ts` (`onHello`) | No fallback for an older host |
| The start dialog's `open`, `call`, `end` lend the one full connection and give it back; a second `open` cancels the first | `src/main/remote/startDialog.ts:52` | Allow and Deny use it, one at a time |
| A call whose first argument is the inline session's id goes to its computer; `setInline` sets it | `src/main/remote/inline.ts:130` | The panel chat reuses it with no change in main |
| The route of an inline session owns the one ordered chain `link` | `src/renderer/src/remote/RemoteSessionRoute.tsx:15` | 264d exports it; two chains could overtake each other |
| The view keeps its events through `useSessionEvents(id, { hostId })`, which takes the log again when the connection is back | `src/renderer/src/chat/useSessionEvents.ts` | The panel chat does the same |
| `ChatPane` has `offlineReason` | `src/renderer/src/chat/ChatPane.tsx:46` | Sending is off while not connected |
| The login status (email, organization, plan) is cached in the monitor; `AuthService.status()` starts a check | `src/main/auth/monitor.ts:106`, `service.ts:135` | A new `lastStatus` reads the cache only |
| A Claude, Codex and Copilot status carries `email` (Copilot: the GitHub login); a local model account has none | `src/main/auth/status.ts:31`, `codex/auth.ts:62`, `copilot/auth.ts`, `local/check.ts:10` | The login key |
| `usage.get` and `usage.samples` read memory, never the network | `src/main/usage/meter.ts:152`, `samples.ts` | Safe to send (decision 1141 holds) |
| The state history keeps 24 hours and also returns the last state before `since` | `src/main/brain/stateHistory.ts:56` | Done time and Timeline of remote sessions |
| A typed link to another computer and an allowed send there store a grant with the remote id | `src/main/sessionLinks/instance.ts` (`grantRemote`, `grantRead`) | The lines need no new data |
| `buildBrainSnapshot` drops a grant whose target is not an open session here; a test pins that | `src/main/brain/snapshot.ts:42`, `tests/brainSnapshot.test.ts` (`[A, 'gone']`) | A separate list `outside` |
| A read or wait on another computer makes no spark, and two tests pin that | `src/main/sessionLinks/service.ts:199, :210`; `sessionLinksRemoteRead.test.ts`, `sessionLinksRemoteWait.test.ts` | They change in 264a |
| The amber number counts the window's own summaries | `src/renderer/src/shell/Sidebar.tsx:54` | P11 |
| `openRemoteSession(hostId, id)` opens a remote session in this window | `src/renderer/src/overview/OverviewProvider.tsx:178` | `Open session` in the panel |
| `addEventSink` sees every local event before the window gate | `src/main/ipc/registry.ts` | The source for `This Mac` while switched |

No SDK, CLI or Electron behaviour is new here: no probe.

## Behaviour

### 264a: the agents picture of one computer

**B1. `buildAgentsView`** (`src/main/brain/agentsView.ts`, pure).
1. `sessions`: the summaries with `origin === 'dozer'` and no `trashedAt` that are not `done`, plus each `done` one whose newest history change is `done` at or after `now - 24 h` (P10, P16). In the order of `summaries()`. No limit.
2. Each session's `accountId` is the account it recorded when that account is live, else the live account of its profile, else `null`.
3. `accounts`: every account with `deletedAt === null`, in store order, as `AgentsAccount`. Never the email, the config dir, a token or a server address.
4. `snapshot`: the answer of `buildBrainSnapshot`.
5. With `full`, also `history` (the changes of `history(now - 24 h)` of the sessions of rule 1) and `samples` per account. Without it both keys are absent.

**B2. `loginKeyOf(provider, status)`** (`src/main/brain/loginKey.ts`): `null` for provider `local`, a missing status or an `email` that is null or blank. Else the first 32 hex characters
of the SHA-256 of `JSON.stringify([provider, email.trim().toLowerCase(), (organization ?? '').trim().toLowerCase()])`. The `state` does not count, so a login that expired keeps its key.
`AuthService` gets `lastStatus(accountId): AccountStatus | null`, the monitor's `getLastStatus`; it never starts a check.

**B3. The host side.**
1. `brain.agents(full)` returns B1 (`full === true`, anything else is false). `brain.logins()` returns the login key of every live account. Both class `forwarded`.
2. `WATCH_CHANNELS` becomes `['sessions:listOpen', 'operators:list', 'brain:agents']`. The sessions of a `brain:agents` answer go through `safeDecorate`, like those of `sessions:listOpen`.
3. A watch connection also gets the events `brain:changed`, `brain:state`, `brain:spark` and `usage:changed`. Never `account:auth`, which holds the email.
4. `buildBrainSnapshot` also returns `outside`: the grants whose reader is open here and whose target is no session of `summaries()` at all. `links` does not change.
5. `readRemote` gets the reader id and calls `activity.read(readerId, id)` right before its call; `waitRemote` calls `activity.waitStart(readerId, id)` before its loop and `waitEnd` in a `finally` (P8).

The `remoteLinks` switch does not count here: it says what sessions may do, and this is the user's own window, as in the Remote section.

### 264b: collecting

**B4. `createAgentsFeed`** (`src/main/remote/agentsFeed.ts`, pure): the picture of one source. Constants in `src/shared/remoteAgents.ts`.
1. `want()` is the lease: it holds 45 s (`AGENTS_LEASE_MS`). When the lease had ended, the view is dropped first. Then, if the source is up, nothing runs and there is no view: ask with `full: true`.
2. `up()`: the source can be asked. With a lease: ask with `full: true`.
3. `poke()`: something changed there. Ignored without a lease or while not up. While an ask runs it is remembered and handled after it. Else the next ask starts 2 s (`AGENTS_REFRESH_MS`) after the start of the last one, or at once when that is longer ago. One timer at most.
4. That ask is `full` when the last full answer is 60 s old or older (`AGENTS_FULL_EVERY_MS`) or there is none.
5. A full answer replaces the view. A light one replaces it but keeps `history`, and per account id `samples`, of the old view.
6. `change(c)` adds a state change to the view's `history` (with a view only) and then does `poke()`.
7. An answer that is not an object with arrays `sessions` and `accounts` and an object `snapshot`, or a rejection, changes nothing and logs nothing of its content; the next `want()` or `poke()` asks again. A full answer without `history` counts as invalid.
8. `hold()` (the connection is being replaced): the running ask is forgotten, the view stays, not up. `down()`: the same, and the view goes. An answer that arrives after either is ignored.
9. `onChange` is called when the view changed (also to none), never otherwise.

**B5. In the watch** (`src/main/remote/watch.ts`): one feed per entry; its ask is `callOn(entry.conn, name, 'brain:agents', [full])`.
1. `up()` at the end of `onList`; `hold()` in `swap`; `down()` in `connFailed`, `giveUp` and `removeEntry`.
2. On the events `session:summary`, `brain:changed`, `usage:changed`: `poke()`. On `brain:state`: `change(payload)`. On `brain:spark`: `deps.onSpark(host, payload)`, only with a lease. For a watch and a full connection alike, and beside what those events do today.
3. `wantAgents()` calls `want()` of every feed and remembers the lease time for an entry made later. `agentsGroups()` gives one group per host in the order of `sync`, the shown host left out. `state` is the entry's, except that an `open` entry without a view says `connecting`.

**B6. In the app** (`src/main/remote/watchInstance.ts`).
1. `This Mac` while the window is switched (P12): one more feed, ask `apiRouter.dispatch('brain:agents', [full])`, `up()` when `remoteStatus().showsHost` becomes true, `down()` when it becomes false, fed by `addEventSink` with the events of B5.2. Its group comes first, `hostId: null`, name `This <deviceWord>`. Its sparks go out too.
2. `remote.agents()` renews the lease and returns the groups. `remote:agents` is sent with all groups when a feed or a group's state changed, only while the lease holds. `remote:spark` carries `{ hostId, spark }`. Both events are `local`.
3. Before the watch started (or with no host) `remote.agents()` is `[]`.

**B7. `remote.answerOn(hostId, sessionId, requestId, answer)`** (`src/main/remote/answer.ts`, `createRemoteAnswer`), P5.
1. `hostId` a non-empty string or null, else `Unknown host.`; `sessionId` and `requestId` non-empty strings, else `Unknown session.`; `answer` an object whose `kind` is `allow_once` or `deny`, else `Unknown answer.` Nothing else of it is passed on.
2. `hostId` null: only while the window is switched, else `Unknown host.`; runs `apiRouter.dispatch('sessions:answer', …)`. The host the window shows is refused with `Unknown host.`.
3. Else `open(hostId)`, then `call(hostId, 'sessions:answer', [sessionId, requestId, { kind }])`, then always `end()`.
4. Calls run one after the other, in order; one that fails does not stop the next.
5. `open` or `call` that takes longer than 20 s (together): `end()` and reject with `<name> did not answer.`. Other rejections pass through.

### 264c: the six tabs

**B8. Data.** `useRemoteAgents()` calls `api.remote.agents()` on mount, every 15 s and on `remote:status`, and follows `remote:agents`; `[]` until then; on unmount it stops asking, so the lease ends by itself (P15).
`useLogins()` reads `api.brain.logins()` on mount, on `account:auth` and on a `remote:status` whose state is `attached` or `detached`; a rejection gives `{}`.

**B9. `mergeAgents`** (`src/renderer/src/brain/remote/merge.ts`, pure). Only groups with state `open` count.
1. **Computer keys:** `own` (the shown side), `this-mac` (`hostId` null), else the host id. The picker value is `all` or a key.
2. **Accounts.** A remote account whose `login` is not null and equals the login of a live own account is that own account (first by `createdAt`, then id). Else, when it equals the login of an account of an earlier group, it is that one. Else it is new: id `<computer key>/<account id>`, label `<label> · <computer name>` (P14), its provider, and `createdAt` `9999-12-31T00:00:00.<nnn>Z` with a running number from 000, group order, then `createdAt`, then id. The result `accounts` is always the full list, whatever the picker says, so colours do not move.
3. **Plan:** `authByAccount` of a new account holds a status with its `subscriptionType`; an own account keeps its own status.
4. **Usage** of an account: the figures with the newest `fetchedAt` of all computers (P19), with `accountId` set to the merged id.
5. **Samples** of an account: those of every computer, by time; a sample whose first window resets more than 60 s away from that of the newest sample is left out (null equals null).
6. **Sessions.** Own summaries when the picker is `all` or `own`; then those of each group the picker includes. An id of any own summary, or of an earlier group, is skipped (P19). A remote summary gets the merged `accountId` (or null) and a new `projectPath`: the own chat folder when `profileId === ''`; else the path of the space `mergeRemote` puts it in; else `''` (P7). Everything else stays, `parentSessionId` too.
7. **Snapshot:** `pending`, `lastOutput` and `links` of the included computers together.
8. `remoteOf`: session id to `{ hostId, name }` for every remote session kept. `doneAt`: for a remote `done` session the time of its newest `done` change; own ones come from `doneTracker`. `changes`: the history of the remote sessions kept.
9. `accountIds`: the merged ids of the accounts of the included computers. `computers`: how many computers are included (own, plus open groups).

**B10. The screen.**
1. `toBrainModel` gets `computerOf` (session id to name) and sets `computer` on those neurons. New `whereOf(n)`: the account label, plus ` · <computer>` when `computer` is set and the label does not end in it already. It replaces the account label in `metaLine` and `aria`, so the hover card, the zoom tags and the panel name the computer.
2. The top line: `<n> agents · <m> accounts`, and with at least one group ` · <k> computers` (`1 computer`).
3. **The picker** (`ComputerPicker.tsx`): with at least one group, a `<select aria-label="Computer">` with class `brain-computer` right after the tabs, on all six tabs. Options in order: `All computers`, the own side (`This Mac` or `This PC`, or the host's name while switched), then every group by name, open or not. It starts on `All computers` at every opening of the screen (P13) and goes back to it when the chosen group is gone. After a choice it loses focus, so the keys 1 to 6 work.
4. **The lines** (`RemoteLines.tsx`, under the top bar, `role="status"`, class `brain-remote-line`): per group that is not open and that the picker includes: `Connecting to <name>…`, or `<name> is not reachable.` with the button `Retry` (`api.remote.retryWatch(hostId)`).
5. The empty canvas with one computer other than the own side picked and open says `Nothing open on <name>.`; else the text of today.
6. A neuron, tile, row or dot of a remote session opens the panel as a local one does. Until 264d the chat area of a remote session reads `Open the session to chat with it.`. `Open session`, in the panel and in the Needs me queue, calls `openRemoteSession(hostId, id)`.
7. A session that leaves closes its panel, as today; that covers a connection that drops (P19). The draft stays, as it is kept per session.

**B11. The lenses.** `LensProps` gets `ownAccounts`, `remoteOf`, `remoteChanges`, `remoteSamples`, `accountIds`; `accounts`, `summaries` and `authByAccount` are the merged ones.
1. Timeline: the changes are the own ones without those of remote sessions, plus `remoteChanges`. The third tooltip line ends in the account label and, as `whereOf`, the computer.
2. Needs me: the ages use `remoteChanges` too. The meta line is `<whereOf> · <group>`. A remote card has only `Open session` until 264d. `HandoverDialog` gets `ownAccounts`.
3. Quota: `useSamples` gets the ids of `ownAccounts`; `toQuota` merges by rule B9.5 and makes a card only for an id in `accountIds`. A row of a remote session reads `<title> · <computer>`.
4. Map: the second tooltip line uses `whereOf`.
5. Accounts and Spaces: nothing beyond the model.

**B12. The amber number** (`Sidebar.tsx`): `needsYouCount` over the own summaries and the sessions of every `open` group of `remoteGroups` (P11).

### 264d: chat, answers, lines, texts

**B13. The chat** (`RemoteBrainChat.tsx`, P4). `RemoteSessionRoute.tsx` exports its chain as `inlineLink`. On mount `inlineLink.open({ hostId, sessionId })`, on unmount `inlineLink.close()`. Until `open` resolved the area is empty.
Then `RemoteBadge` above `BrainChat`, which gets a new prop `inline: { hostId, name, offlineReason }`: it passes `{ hostId }` to `useSessionEvents` and `offlineReason` to `ChatPane`, and does `markRead` only while `offlineReason` is null, with its rejection ignored.
The state comes from `remote:inline` of that `hostId`; before the first one it is `reconnecting`. Keyed by session, as the local chat.

**B14. Needs me** (P5, P6): a remote `Permission` card has `Allow`, `Deny` and `Open session`. The buttons call `api.remote.answerOn(hostId, id, requestId, { kind })`, are disabled while it runs, and show a failure as `Could not answer: <text>`, as today. `Question` has `Answer`, `Error` has `Open chat`, both open the panel. `Out of usage` has only `Open session`.

**B15. Lines and sparks** (P8): `mergeAgents` adds the `outside` links of every included computer to `links`; `toBrainModel` already drops one whose end is not shown. `remote:spark` runs the same handler as `brain:spark`. When the model changes, a remembered wait whose reader is not shown is dropped.

## Interfaces

```ts
// src/shared/remoteAgents.ts
export const AGENTS_LEASE_MS = 45_000
export const AGENTS_REFRESH_MS = 2_000
export const AGENTS_FULL_EVERY_MS = 60_000
export interface AgentsAccount {
  id: AccountId
  label: string
  provider: AccountProvider
  createdAt: IsoDate
  subscriptionType: string | null
  /** B2: the same value on every computer logged in to the same subscription; null: cannot be matched. */
  login: string | null
  usage: AccountUsage | null
  samples?: UsageSample[]
}
export interface AgentsView {
  sessions: SessionSummary[]
  accounts: AgentsAccount[]
  snapshot: BrainSnapshot
  history?: SessionStateChange[]
}
export interface RemoteAgentsGroup {
  /** Null: This Mac, while the window shows another computer. */
  hostId: string | null
  name: string
  state: 'connecting' | 'open' | 'unreachable'
  /** Set exactly when `state` is `open`. */
  view: AgentsView | null
}

// src/shared/contracts.ts (add-only)
// BrainSnapshot:  outside?: BrainLink[]
// DozerApi.brain: agents(full: boolean): Promise<import('./remoteAgents').AgentsView>
//                 logins(): Promise<Record<AccountId, string | null>>
// DozerApi.remote (264b): agents(): Promise<import('./remoteAgents').RemoteAgentsGroup[]>
//                 answerOn(hostId: string | null, sessionId: SessionId, requestId: string, answer: { kind: 'allow_once' | 'deny' }): Promise<void>
// DozerEvents (264b): 'remote:agents': RemoteAgentsGroup[];  'remote:spark': { hostId: string | null; spark: BrainSpark }
// remoteClasses.ts: FORWARDED += 'brain:agents', 'brain:logins';  EVENT_LOCAL += 'remote:agents', 'remote:spark' (264b)

// src/main/brain/agentsView.ts
export interface AgentsViewDeps {
  summaries(): SessionSummary[]
  accounts(): Account[]
  accountOfProfile(profileId: string): AccountId | null
  lastStatus(id: AccountId): AccountStatus | null
  usage(id: AccountId): AccountUsage | null
  samples(id: AccountId): UsageSample[]
  snapshot(): BrainSnapshot
  history(since: string): SessionStateChange[]
  now(): number
}
export function buildAgentsView(deps: AgentsViewDeps, full: boolean): AgentsView
// src/main/brain/loginKey.ts
export function loginKeyOf(provider: AccountProvider, status: AccountStatus | null): string | null

// src/main/remote/agentsFeed.ts
export interface AgentsFeed {
  want(): void
  up(): void
  hold(): void
  down(): void
  poke(): void
  change(change: SessionStateChange): void
  wanted(): boolean
  view(): AgentsView | null
}
export function createAgentsFeed(deps: { ask(full: boolean): Promise<unknown>; now(): number; setTimer(fn: () => void, ms: number): () => void; onChange(): void }): AgentsFeed

// src/main/remote/watch.ts
// RemoteWatchDeps: onAgents?(): void;  onSpark?(host: RemoteHostEntry, spark: BrainSpark): void
// RemoteWatch:     wantAgents(): void;  agentsGroups(): RemoteAgentsGroup[]

// src/main/remote/answer.ts
export function createRemoteAnswer(deps: {
  shown(): { showsHost: boolean; hostId: string | null }
  hostName(hostId: string): string
  open(hostId: string): Promise<void>
  call(hostId: string, channel: string, args: unknown[]): Promise<unknown>
  end(): void
  local(channel: string, args: unknown[]): Promise<unknown>
  setTimer(fn: () => void, ms: number): () => void
}): (hostId: unknown, sessionId: unknown, requestId: unknown, answer: unknown) => Promise<void>

// src/renderer/src/brain/remote/merge.ts
export type ComputerPick = 'all' | 'own' | 'this-mac' | (string & {})
export interface MergeInput {
  pick: ComputerPick
  groups: readonly RemoteAgentsGroup[]
  own: { summaries: SessionSummary[]; accounts: Account[]; authByAccount: Record<AccountId, AccountStatus>; usage: Record<AccountId, AccountUsage | null>; snapshot: BrainSnapshot; logins: Record<AccountId, string | null> }
  spaces: readonly Space[]
  links: readonly SpaceLink[]
  chatFolder: string
  /** The window shows another computer: nothing merges into spaces (1554). */
  attached: boolean
}
export interface MergedAgents {
  summaries: SessionSummary[]
  accounts: Account[]
  authByAccount: Record<AccountId, AccountStatus>
  usage: Record<AccountId, AccountUsage | null>
  snapshot: BrainSnapshot
  remoteOf: ReadonlyMap<SessionId, { hostId: string | null; name: string }>
  doneAt: Record<SessionId, number>
  changes: SessionStateChange[]
  samples: Record<AccountId, UsageSample[]>
  accountIds: ReadonlySet<AccountId>
  computers: number
}
export function mergeAgents(input: MergeInput): MergedAgents
export function mergeSamples(...lists: UsageSample[][]): UsageSample[]
```

With no groups `mergeAgents` returns the own `summaries`, `accounts`, `authByAccount`, `usage` and `snapshot` objects themselves, so nothing is recomputed for a user without Remote hosts.

## Decisions

All by waldo, 2027-01-02.

- **P1** Same subscription on several computers (same provider, email and organization): one lobe, one Quota card, one Map block, under this computer's label. The host sends a hash of the login, never the email.
- **P2** Computers: those under Remote hosts, as the Remote section. Not a computer that is only connected to this one.
- **P3** Marking: the computer's name on card, tags, tooltips, queue and panel, and a computer picker for all tabs. No seventh tab.
- **P4** A click opens the live chat in the side panel, over the one full connection.
- **P5** Allow and Deny in the Needs me queue work directly for a remote session.
- **P6** No Hand over for a remote session; `Open session` only.
- **P7** Spaces, Timeline and Map: a remote session joins the matching space by the sidebar's rule, else `Other spaces`; remote chats join `Chats`.
- **P8** Lines and sparks between sessions of different computers. Revises small rule 12 of spec 258 (decision 2813).
- **P9** A computer that is not reachable: its agents leave, and one line with `Retry` says so.
- **P10** Every open session, without the limit of 20.
- **P11** The amber number in the sidebar counts all computers.
- **P12** While the window is switched, the screen still shows every computer, `This Mac` included.
- **P13** The picker always starts on `All computers`.
- **P14** An account that is not on this computer, or cannot be matched, is named `<label> · <computer>`.
- **P15** The data of other computers is fetched only while the screen is open.
- **P16** A remote session marked Done fades for 10 minutes and stays on the Timeline, as a local one.
- **P17** Four parts, in order.
- **P18** Never beside slice 260; before or after it is both fine.
- **P19** The six small rules: the computer count in the top line; picker and count only with a remote host; the connecting line; the panel closes and keeps the draft when the connection drops; the own session wins on a double id; the newest usage figure wins.
- **P20** The changelog line, the guide section (its words too) and the sentence on the Remote page, as below.
- **P21** The details: the lease of 45 s, an update at most every 2 s, the full picture every 60 s, the limit of 20 s with `<name> did not answer.`, `Nothing open on <name>.`, and the passing text `Open the session to chat with it.` until 264d.

## Tests (Red first)

Helpers: `summary` from `tests/overviewHelpers`, `fakeChild`, `flush`, `helloFrom` from `tests/remoteFakeChild`. Times on `2027-01-02`.

**264a**, `tests/agentsView.test.ts` (A) and `tests/agentsHost.test.ts` (H):
- A1 25 idle Dozer sessions, one imported: `buildAgentsView(deps, false).sessions` has 25.
- A2 three Done sessions with newest change `done` 1 h ago, `done` 25 h ago, and none: only the first is in.
- A3 a session without `accountId` on a profile of account `a1`: `accountId` is `a1`; one whose recorded account is deleted and whose profile has none: `null`.
- A4 `JSON.stringify` of the view, for an account with `configDir: '/x/secret-dir'`, `lastAccountEmail: 'me@test.dev'` and a status with that email, contains neither string.
- A5 `full: false` has no `history` and no `samples` key; `full: true` has both, and no change of a session that is not in the view.
- A6 `loginKeyOf('claude', { email: 'Me@Test.dev ', organization: 'Org' })` equals that of `me@test.dev`, `org` and matches `/^[0-9a-f]{32}$/`; another organization or provider `codex` differs; `local`, a null status and a null email give null; state `needs_login` gives the same key as `logged_in`.
- A7 `createAuthService` with a fake `cli`: `lastStatus` is null before a check and the status after one; the cli count does not change by calling it.
- H1 `WATCH_CHANNELS` equals the three names (edit `remoteOperatorsHost.test.ts`); a watch client's `invoke` of `brain:agents` with `[true]` reaches `dispatch`, and the sessions of its answer carry the `originKey` of `decorate`; `brain:logins` from a watch client is refused.
- H2 a watch client receives `brain:changed`, `brain:state`, `brain:spark`, `usage:changed` and not `account:auth` nor `session:event`.
- H3 (`brainSnapshot.test.ts`) with the grants `[A, B]`, `[A, 'gone']`, `[C (done), 'gone']`, `[A, C]`: `links` is `[A, B]`, `outside` is `[A, 'gone']`.
- H4 (`sessionLinksRemoteRead.test.ts`) a granted read calls `activity.read('reader', THERE)` once; without a grant never.
- H5 (`sessionLinksRemoteWait.test.ts`) a wait calls `waitStart` once and `waitEnd` once, also when the call rejects.

**264b**, `tests/agentsFeed.test.ts` (F), `tests/agentsWatch.test.ts` (W), `tests/remoteAnswer.test.ts` (R), fake timers:
- F1 `up()` without `want()` asks nothing; then `want()` asks once with `true`.
- F2 after the answer, three `poke()` within 1 s: one ask with `false`, 2 s after the first ask.
- F3 a `poke()` 61 s after the full answer, with a `want()` every 15 s: ask with `true`.
- F4 a light answer keeps `history` and the `samples` of a known account; an account that is gone is gone.
- F5 46 s without `want()`: `poke()` asks nothing; `want()` drops the view (`onChange`) and asks with `true`.
- F6 `hold()` during an ask: the late answer changes nothing and the view is still there; `down()`: the view is null and `onChange` ran once.
- F7 a rejection, then `{}`, then an answer without `snapshot`: the view stays; the next `want()` does not ask when there is a view and does when there is none.
- F8 `change(c)`: `history` ends with `c`.
- W1 `sync([A])`, `wantAgents()`, hello and list: one `invoke` of `brain:agents` with `[true]`; before the answer the group says `connecting`, after it `open` with the view.
- W2 the child exits: the group says `unreachable`, view null. `setFull('a')` instead: the group stays `open` with its view and asks again when the full connection is live.
- W3 `brain:spark` calls `onSpark` with a lease and not without; the shown host has no group.
- W4 the answer crosses in two `result-part` frames: the group is `open`.
- R1 `answer('a', 's', 'r', { kind: 'allow_once', extra: 1 })`: `open`, then `call('a', 'sessions:answer', ['s', 'r', { kind: 'allow_once' }])`, then `end`, in that order; `end` also runs when `call` rejects, and the rejection text passes through.
- R2 two calls at once: the second `open` comes after the first `end`; the first one's failure does not stop it.
- R3 an `open` that never resolves: after 20 s `end` ran and it rejects with `Mini did not answer.`
- R4 the refusals of B7.1 and B7.2; `hostId` null while switched calls `local` and never `open`.

**264c**, `tests/agentsMerge.test.ts` (M) and `tests/agentsRemoteView.test.ts` (V):
- M1 no groups: `summaries`, `accounts` and `snapshot` are the same objects (`toBe`).
- M2 the same login on `own` and host `h1`: one account id for both sessions; `toBrainModel` of the result has one lobe with the own label.
- M3 logins null on both: two accounts, the second labelled `Ollama · Mini`; the same login on `h1` and `h2` only: one account, `Work · Mini`.
- M4 adding a group with an older account does not change `accountIndex` of any own account.
- M5 `pick: 'h1'`: only the sessions of `h1`; `accounts` as with `all`; `accountIds` holds only those of `h1`; `computers` is 1.
- M6 a remote session of a repo with the origin of space `/p` gets `projectPath` `/p`; an unmatched one `''`; a chat (`profileId: ''`) the chat folder; with `attached: true` the first one gets `''`.
- M7 the same session id on both sides: once, without an entry in `remoteOf`.
- M8 usage with `fetchedAt` 10:00 (own) and 10:05 (`h1`): the second, with the own `accountId`. `mergeSamples` leaves out samples of another reset and sorts by time.
- M9 a remote Done session with a `done` change 5 minutes ago: `toBrainModel` shows it as `done`; 11 minutes ago: not. `toTimeline` with the merged changes has its row with `doneAt`.
- M10 a group `unreachable` or `connecting` adds nothing.
- V1 `metaLine` of a remote neuron is `Claude · iFacto · Mini · working`; with the label `Ollama · Mini` the name stands once.
- V2 `BrainScreenView` with a group: the top line ends in `· 2 computers`, the select has `All computers`, `This Mac`, `Mini`; without groups neither is there.
- V3 `RemoteLines`: `Mini is not reachable.` with `Retry`, and `Connecting to Mini…` without; with `pick: 'own'` nothing.
- V4 static markup of each of the four lens bodies with one remote session holds the computer's name (Timeline and Map through their tooltip line functions), and the Needs me card of a remote session has no `Hand over…`.
- V5 `toQuota` makes no card for an account that is not in `accountIds`.
- V6 the sidebar's number with one own and one remote waiting session is 2; a group that is `unreachable` does not count.

**264d**, `tests/agentsRemoteChat.test.ts` (C), `tests/agentsRemoteAnswer.test.ts` (N), M in `agentsMerge.test.ts`:
- C1 the mount calls `setInline(null)`, then `setInline({ hostId: 'h1', sessionId: 's' })`, and asks the events only after it; the unmount calls `setInline(null)`.
- C2 before a `remote:inline` the composer is off with `Not connected to Mini.`; after `open` it is on and `markRead('s')` ran once.
- C3 from agent `s1` to `s2` of the same computer: no `setInline(null)` between them.
- N1 `Allow` on a remote card calls `remote.answerOn('h1', 's', 'r', { kind: 'allow_once' })` and never `sessions.answer`; on a local card the other way round.
- N2 a rejection shows `Could not answer: Mini did not answer.` and the buttons are on again.
- N3 the remote cards have exactly the buttons of B14 per kind.
- M11 `outside` `[own s1, remote s2]`: the model has that link; with `pick: 'own'` it has not.

**Named mutations.** 264a: drop the `WATCH_CHANNELS` entry; H1 fails. 264b: in the light answer, do not copy `history`; F4 fails. 264c: in B9.2 compare `label` instead of `login`; M3 fails. 264d: call `sessions.answer` for every card; N1 fails.

Each part runs the whole suite; a test of another slice that pins an old list or text named above is updated, nothing else.

## Smoke

Two test copies on the fake SDK, as slice 259. Variables on the launch command itself. No real ssh, no real host.

```
H=$(mktemp -d); DOZER_HOME=$H DOZER_FAKE_SDK=1 DOZER_REMOTE_HOST=1 SMOKE_KEEP=1 scripts/smoke.sh 9341
C=$(mktemp -d); DOZER_HOME=$C DOZER_FAKE_SDK=1 DOZER_REMOTE_SSH="$PWD/scripts/fake-ssh.sh" DOZER_FAKE_SSH_SOCKET="$H/remote/host.sock" SMOKE_KEEP=1 scripts/smoke.sh 9342
```

- **264a:** host copy only: profile `Test-Mini` with two sessions, one marked Done; `api.brain.agents(true)` from the page gives both, with `history`, and no email in the text.
- **264b:** client copy with host `Test-Mini`: `api.remote.agents()` gives `connecting`, then `open` with the sessions; a new session on the host is there within 3 s.
- **264c:** client copy, one own session in the same scratch folder `proj` as one of the host: every tab shows both computers, `Spaces` has one lobe `proj`; the picker narrows each tab; 2D and 3D. Stop the host copy: its agents leave and `Test-Mini is not reachable.` shows; launch it again on the same `DOZER_HOME` (the first command with `H` kept): they are back.
- **264d:** on the host send `permission`; on the client `Needs me`, `Allow`: the host's session goes on. Open a remote agent, send a message, see the answer, close the panel, `Open session` opens it inline.

Screenshots of the six tabs (264c) and of the panel (264d) go in the report. Stop both copies by their own pid.

Manual step for waldo, not blocking: after the update on both Macs, open Agents and check that iFacto.Cons, iFacto.Dev and Dynex each show as one lobe with the sessions of both.

## User guide and changelog

264a to 264c: `Nothing visible to the user.` in the changelog; the guide comes with 264d.

`docs/user/agents.md`, a new section after `### Map`:

```
### Agents on other computers

With a computer under **Remote hosts**, every tab also shows its agents. The name of the computer stands on the card, the zoom tags and the panel. Pick **All computers** or one of them in the list next to the tabs; the screen always opens on all.

- An account you are logged in to on more than one computer is one lobe with one usage figure. An account that is only on another computer carries that computer's name.
- A session there joins your space when the repository or the folder name matches, as in the sidebar. Otherwise it sits in **Other spaces**.
- Click an agent to chat with it in the panel, and use **Allow** or **Deny** on the **Needs me** tab. Handing over works only on the computer itself.
- A computer that is asleep or away shows one line with **Retry**; its agents are back when it is.
```

In `docs/user/agents.md` also: in `## What it is`, `draws every open Dozer session as a neuron` becomes `draws every open Dozer session, on this computer and on those under Remote hosts, as a neuron`.

`docs/user/remote.md`, a new step 11: `The **Agents** screen shows the agents of all your hosts next to your own, without attaching. See **Agents on other computers** on the page on Agents.`

`CHANGELOG.md`, under `## Unreleased` (264d):

```
- The Agents screen now shows the agents of all your computers under Remote hosts, on every tab: pick one computer or all, chat with an agent there and answer its cards.
```

## Files

The frontmatter lists them per part. Shared files, add-only: `contracts.ts`, `remoteClasses.ts`, `STATUS.md`, `docs/DEVELOPMENT.md` (one log line per part).

## Done when

README rules, the `STATUS.md` row of each part, the review by `dozer-reviewer` per part, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
