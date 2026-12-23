---
slice: 215
title: Remote operators
parts: 215a, 215b
depends: 212
owns.215a: src/main/remote/operators.ts, tests/remoteOperatorsClasses.test.ts, tests/remoteOperatorsWatch.test.ts, tests/remoteOperatorsHost.test.ts, tests/remoteOperatorsStart.test.ts, tests/remoteOperatorsCatchUp.test.ts
edits.215a: src/shared/contracts.ts, src/shared/remote.ts, src/shared/remoteClasses.ts, src/main/remote/host.ts, src/main/remote/watch.ts, src/main/remote/watchInstance.ts, src/main/remote/client.ts, src/main/ipc/remote.ts, tests/remoteClasses.test.ts
owns.215b: src/renderer/src/operators/remote/**, tests/remoteOperatorsModel.test.ts, tests/remoteOperatorsSection.test.ts, tests/remoteOperatorsAttached.test.ts
edits.215b: src/renderer/src/operators/OperatorsSection.tsx, src/renderer/src/operators/NewOperatorDialog.tsx, src/renderer/src/operators/memory/InboxPart.tsx, src/renderer/src/operators/operators.css, tests/operatorsSection.test.ts, docs/user/operators.md, docs/user/remote.md, CHANGELOG.md
---

# Slice 215: Remote operators

`queued`. Depends on: 212 (Operator reach, and through it 209 to 211). Decisions: 1417-1441 (1420, 1421, 1424, 1427, 1429, 1431, 1440), 1447,
1490-1498, 1502-1512, 1567-1577, 1726, 1746, 2344-2373 (2355), 2375-2399, the decisions of 212, and P1-P17 below (decisions 2460-2476: P1 = 2460, P17 = 2476). Owns: see the frontmatter.

Last of seven specs for Operators. waldo, 2026-12-22: "I want to be able to define Operators on a remote, but use it local as if it was here.
Operators will likely live on my mac minis (since they are always online). But not all". His instruction for this spec: "take your
recommendations, finish all specs so I can start a dev-loop". Every P below marked (R) is the spec session's recommendation, taken on that
instruction.

## Goal

Operators that live on another Mac are usable from this one. While the window shows that Mac, the Operators section is that Mac's: make, change
and talk to its operators, memory included. While the window shows this Mac, the operators of every Mac in `Remote hosts` are listed in the
Operators section beside the local ones, with their open conversations; a click opens a conversation inline, and `New conversation` starts one
on that Mac. An operator stays where it was made; nothing is copied between Macs.

Out of scope: moving or copying an operator between Macs, editing a remote operator's settings or memory without switching the window to its
Mac, an operator that reaches into spaces of another Mac than its own, the built-in Dozer of another Mac (decision 1726 stands), and adding a
file to the inbox of an operator on another Mac.

## Verified against the code (2026-12-22, 75d0968)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A call from the window is forwarded to the host only while `status.showsHost`, by its class; `classOf` checks `LOCAL`, `OFF`, `VARIANT`, `FORWARDED` in that order and `<group>:*` is a wildcard | `src/main/remote/clientInstance.ts:34-65`; `src/shared/remoteClasses.ts:9-35`, `:49-62` | Moving `operators:*` from `LOCAL` to `FORWARDED` makes the section the host's while attached and leaves it local otherwise. |
| The host runs only calls of class `forwarded`; the client passes on only events in `EVENT_LISTS.forwarded`; while attached this Mac's own events are gated | `src/main/remote/host.ts:171-204`, `:287-302`; `src/main/remote/client.ts:391-395`; `src/main/remote/inline.ts:178-185` | `operators:changed` and `operators:memory-changed` move to `EVENT_FORWARDED`. |
| 210 puts `'operators:*'` in `LOCAL`, `'operators:changed'` in `EVENT_LOCAL` and hides the section while `remote.showsHost`; 211 puts `'operators:memory-changed'` in `EVENT_LOCAL` | `docs/slices/210-operators-core.md` B5, Files; `docs/slices/211-operator-memory.md` B4.5 | This slice replaces all three (P2 replaces decision 2355). |
| A test fails when a method or event has no class or sits in two lists | `tests/remoteClassesComplete.test.ts:63-77` | The lists are changed together. |
| Host and client must run the same app version and protocol, else the connection is refused | `host.ts:162`; decision 1424 | No version rule is needed here. |
| After a reconnect the client catches up: `sessions:list`, `schedules:list`, `brain:changed` | `client.ts:323-347` | `operators:list` joins it. |
| A watch connection (one per configured host, not the shown one) may invoke only `sessions:listOpen` (`WATCH_CHANNEL`) and receives only `session:summary` of Dozer sessions | `host.ts:45`, `:179`, `:299-301`; `src/main/remote/watch.ts:136`, `:369` | The watch role gets one more call and one more event (B3). |
| `createRemoteWatch` reports through `deps.onChange()` and `groups(thisMac)`; `watchInstance.ts` exposes `remoteOpen()` and emits `remote:open` | `watch.ts:23-66`; `src/main/remote/watchInstance.ts:33-56` | `operatorGroups()` and `remote:operators` follow that shape. |
| Every `remote:` event is local; `remote:*` calls are local | `remoteClasses.ts:9`, `:65-69` | The new `remote` calls and event need no list entry beyond the contract. |
| A call on a host without switching goes over the start dialog's full connection: `remoteDialogOpen(hostId)`, `remoteDialogCall(hostId, channel, args)`, `remoteDialogEnd()`; `startOnHost` is built on it | `watchInstance.ts:81-90`; `src/main/ipc/remote.ts:44-63`; `src/main/remote/startDialog.ts:35` | Starting a conversation on a host uses it (B4). |
| A session of another Mac opens inline with the route `{ kind: 'remote-session', hostId, sessionId }`; its calls and events follow it | `src/renderer/src/remote/inlineModel.ts:16-41`; `src/main/remote/inline.ts:130-138` | A remote operator's conversation opens that way. |
| `RemoteOpenGroup` has `hostId`, `name`, `state: 'connecting' | 'open' | 'unreachable'`, `sessions`, `more`; a host lists at most 20 open sessions | `src/shared/remote.ts:8-9`, `:60-67` | The remote rows take their conversations from it. |
| A session belongs to an operator by its folder: `operatorOfPath(operators, projectPath)` | `docs/slices/210-operators-core.md` B1.3 | It works on a host's operators and that host's summaries as they are. |
| `files:write`, folder pickers and Finder calls are `OFF` on a host; a disabled control says `Not available on <name>.` | `remoteClasses.ts:11-17`; `src/renderer/src/remote/remoteModel.ts:62-64`; decisions 1438, 1746 | The dialog's existing folder and the inbox's file drop are off while attached (B2). |
| `inboxAddFile` takes `{ name, data: Uint8Array }`; frames are JSON lines | `docs/slices/211-operator-memory.md` Interfaces; `src/main/remote/frames.ts` | The call is `OFF`; text into the inbox is forwarded. |
| Permission cards and notifications of a host session already reach this Mac, attached or watching | `src/main/overview/runtime.ts:77-150`; `src/main/remote/remoteNotices.ts:51-67` | Nothing new for cards and notices. |
| A pair of client and host is built in tests from `createApiRouter`, `createRemoteHost` and `createRemoteClient` over a socket in a temp dir; a fake host is `tests/remoteFakeChild.ts` | `tests/remoteRoundTrip.test.ts`; `tests/remoteFakeChild.ts` | The tests of this slice. |

## Behaviour

### B1 Classes (215a, `src/shared/remoteClasses.ts`)

1. `'operators:*'` leaves `LOCAL`. `FORWARDED` gets every `operators` method by name except `operators:inboxAddFile`, which goes to `OFF`: `list`,
   `create`, `update`, `remove`, `restore`, `startConversation`, `memory`, `noteRead`, `noteSave`, `noteRemove`, `noteRestore`, `inboxAddText`,
   `inboxRead`, `addSpace`, `removeSpace`, `setAlwaysAllow`.
2. `'operators:changed'` and `'operators:memory-changed'` move from `EVENT_LOCAL` to `EVENT_FORWARDED`.
3. `client.ts` `catchUp`: after `schedules:list`, `operators:list` is called the same way and, when it answers an array, `deps.onEvent('operators:
   changed', list)`.
4. Note edits are operator calls, not `files:write`: they work on a host (decision 1746 is about the Files tab and stands).

### B2 While the window shows another Mac (215b)

1. `OperatorsSection` is no longer `null` while `remote.showsHost`: it shows the host's operators, because every call goes there. The built-in
   `Dozer` row stays hidden while `showsHost` (decision 1726). No remote rows of B5 show while attached. The host's Assistant chats stay in
   **Chats**, read-only: `ChatsSection` passes `remote.showsHost` to `chatsOf` as `includeAssistant` (210c, decision 1726; stated by slice 217).
2. `NewOperatorDialog`: `Use an existing folder` is disabled while `showsHost`, with the title `Not available on <name>.`
3. `InboxPart` (211): dropping or picking a file is disabled while `showsHost`, with `Not available on <name>.`; typed text works.
4. The Settings cards `Operators` (212) and `Removed operators` (210): the limits are this Mac's settings (`settings:*` is local) and apply to
   this Mac's operators only; a host uses its own. `Removed operators` lists the removed operators of the Mac the window shows.
5. Everything else of 210 to 212 works on the host as it does locally: its profiles, its spaces, its schedules.

### B3 The operators of the other Macs (215a, `host.ts`, `watch.ts`, `src/main/remote/operators.ts`)

1. Host: a watch connection may also invoke `operators:list`, and also receives the event `operators:changed`. `WATCH_CHANNEL` becomes
   `WATCH_CHANNELS = ['sessions:listOpen', 'operators:list']`; the refusal text for any other call stays.
2. Client watch: where a watch connection asks `sessions:listOpen` (after hello and after every reconnect, `watch.ts:369`), it also asks
   `operators:list`; an `operators:changed` event replaces the list. The list is kept per host in memory, with `removedAt !== null` entries
   dropped. Either change calls `deps.onChange()`.
3. `RemoteWatch.operatorGroups(): RemoteOperatorGroup[]`: one group per configured host that answered `operators:list` at least once, in the
   order of the hosts list: `{ hostId, name, state, operators }` with the `state` of that host's open group. A host that never answered has no
   group. The last list is kept while a host is `unreachable`; nothing is written to disk.
4. `watchInstance.ts`: `remoteOperators()` returns `watch?.operatorGroups() ?? []`; on every `onChange` the event `remote:operators` goes to the
   windows with that value. New call `remote.operators()`.
5. The host shown in the window has no watch connection (`watch.ts` `sync`); its operators are the section itself (B2).

### B4 A conversation on another Mac (215a, `src/main/remote/operators.ts`, `src/main/ipc/remote.ts`)

`remote.startOperatorConversation(hostId, operatorId, request?: { firstMessage?: string })`: validates the three arguments (`Unknown host.`,
`Unknown operator.`), then `await remoteDialogOpen(hostId)`, `remoteDialogCall(hostId, 'operators:startConversation', [operatorId, request ??
{}])` and, in `finally`, `remoteDialogEnd()`. It resolves with the host's `SessionSummary` or rejects with the host's error text. It is refused
with `Switch back to this Mac first.` while `showsHost`.

### B5 The Operators section on this Mac (215b, `src/renderer/src/operators/remote/`)

1. `useRemoteOperators()`: `api.remote.operators()` once, then every `remote:operators`. `[]` while `remote.showsHost`.
2. `model.ts`, `remoteOperatorEntries(groups, openGroups)`: per group, per operator in the host's order, an entry `{ hostId, hostName, state,
   operator, live }`, where `live` are the sessions of that host's `RemoteOpenGroup` with `operatorOfPath(group.operators, s.projectPath) ===
   operator`, in the open group's order.
3. `OperatorsSection` renders the local operators first, then the remote entries. A remote row: the icon and name as a local row, then `<span
   className="op-host">· <host name></span>`; no caret menu of settings. Its badge: the number of `live` sessions with `status === 'waiting'`,
   else a dot when one is unread (as 210 P17).
4. Under an unfolded remote row: its `live` conversations, each a row as a local conversation; a click opens `{ kind: 'remote-session', hostId,
   sessionId }`. No Done group.
5. The row's action button `New conversation` calls `api.remote.startOperatorConversation(hostId, operator.id)` and opens the returned session
   inline; an error shows under the row in `form-error`.
6. A click on a remote operator's name attaches the window to that Mac (`api.remote.attach(hostId)`), where its screen can be opened (P6).
7. A host whose `state` is not `open`: its rows are dimmed (`op-remote-off`), `New conversation` is disabled, and the row's `title` is
   `<host name> is not reachable.` or `Connecting to <host name>...` (three dots, no ellipsis character).
8. The section's count is the number of local operators plus remote entries. Names may repeat across Macs; the host tag tells them apart.

## Interfaces

```ts
// src/shared/remote.ts
export interface RemoteOperatorGroup { hostId: string; name: string; state: 'connecting' | 'open' | 'unreachable'; operators: import('./contracts').Operator[] }

// src/shared/contracts.ts (add-only)
// in DozerApi['remote']:
    /** Slice 215: the operators of the other Macs, over the background connections. Empty while the window shows a host. */
    operators(): Promise<import('./remote').RemoteOperatorGroup[]>
    /** Slice 215: `operators:startConversation` on that Mac. */
    startOperatorConversation(hostId: string, operatorId: OperatorId, request?: { firstMessage?: string }): Promise<SessionSummary>
// in DozerEvents:
  'remote:operators': import('./remote').RemoteOperatorGroup[]

// src/main/remote/host.ts
export const WATCH_CHANNELS: readonly string[]            // 'sessions:listOpen', 'operators:list'
// src/main/remote/watch.ts, in RemoteWatch:
  operatorGroups(): RemoteOperatorGroup[]
// src/main/remote/watchInstance.ts
export function remoteOperators(): RemoteOperatorGroup[]
// src/main/remote/operators.ts
export function startOperatorConversationOnHost(deps: { showsHost(): boolean; open(hostId: string): Promise<void>; call(hostId: string, channel: string, args: unknown[]): Promise<unknown>; end(): void }, hostId: unknown, operatorId: unknown, request: unknown): Promise<SessionSummary>

// src/renderer/src/operators/remote/model.ts
export interface RemoteOperatorEntry { hostId: string; hostName: string; state: RemoteOperatorGroup['state']; operator: Operator; live: SessionSummary[] }
export function remoteOperatorEntries(groups: readonly RemoteOperatorGroup[], openGroups: readonly RemoteOpenGroup[]): RemoteOperatorEntry[]
export function remoteRowTitle(entry: RemoteOperatorEntry): string | null
```

## Decisions

- **P1** Operators can be defined on another Mac and used from this one; not every operator is remote (waldo, plan of 2026-12-22).
- **P2** (R) While the window shows another Mac, the Operators section is that Mac's, fully editable. Replaces decision 2355.
- **P3** (R) While the window shows this Mac, the operators of every configured Mac are listed in the same section after the local ones, tagged
  with the Mac's name.
- **P4** (R) A remote operator's open conversations show under it and open inline; `New conversation` starts one on its Mac and opens it inline.
- **P5** (R) An operator is never copied or moved between Macs; its memory, schedules and spaces are those of its own Mac.
- **P6** (R) Settings and memory of a remote operator are edited after switching the window to its Mac; a click on its name does that switch.
- **P7** (R) A Mac that is not reachable keeps its operators in the list, dimmed, from the last answer in memory; after a restart of Dozer an
  unreachable Mac shows none.
- **P8** (R) The built-in Dozer of another Mac stays hidden (decision 1726); its Assistant chats stay in **Chats**, read-only.
- **P9** (R) Off on another Mac: an existing folder for a new operator, and a file into the inbox. Text into the inbox works.
- **P10** (R) Note edits on another Mac are allowed; decision 1746 covers the Files tab only.
- **P11** (R) The limits of the Settings card `Operators` are per Mac.
- **P12** (R) Cards and notifications are the existing ones of remote sessions; nothing new.
- **P13** (R) The background connection may ask a Mac for its operators and hear their changes; nothing else is added to it. Extends decision 1497.
- **P14** (R) Names may repeat across Macs.
- **P15** (R) Two parts: 215a main, 215b window, guide and changelog. No probe: only Dozer's own transport is used, with a fake ssh in tests.
- **P16** (R) The literal texts of B2, B4 and B5.
- **P17** (R) The guide's Operators page gets a section `Operators on another Mac` and the Remote page a paragraph; the changelog line below.

## Tests (Red first)

215a:
- `remoteOperatorsClasses`: `classOf('operators:list')`, `('operators:noteSave')` and `('operators:addSpace')` are `forwarded`; `classOf('operators:inboxAddFile')` is `off`; `eventClassOf('operators:changed')` and `('operators:memory-changed')` are `forwarded`.
- `remoteOperatorsClasses`: `tests/remoteClassesComplete.test.ts` still passes with the `operators` group and the two new `remote` members.
- `remoteOperatorsHost`: a watch client's `operators:list` is answered with the host's list; its `operators:create` is refused with `Not available to a watch connection.`
- `remoteOperatorsHost`: `host.send('operators:changed', list)` reaches a watch client and a full client; `operators:memory-changed` reaches only the full client.
- `remoteOperatorsWatch`: after hello the fake host sees `sessions:listOpen` and `operators:list`; the answer fills `operatorGroups()` with one group `{ state: 'open' }` without removed operators, and `onChange` fired.
- `remoteOperatorsWatch`: an `operators:changed` event replaces the list; a lost connection keeps the list with `state: 'unreachable'`; a host that never answered has no group.
- `remoteOperatorsStart`: `startOperatorConversationOnHost` calls `open`, then `call(hostId, 'operators:startConversation', [id, {}])`, then `end`; a rejected call still calls `end` and rejects with the host's text.
- `remoteOperatorsStart`: with `showsHost()` true it rejects with `Switch back to this Mac first.` and opens nothing; a non-string operator id rejects with `Unknown operator.`
- `remoteOperatorsCatchUp`: after a reconnect the client emits `operators:changed` with the host's list after `schedules:changed`.
- `remoteOperatorsHost` (round trip, `skipIf(win32)`): a client attached to a host with one operator gets it from `invoke('operators:list', [])`.

215b:
- `remoteOperatorsModel`: `remoteOperatorEntries` puts a session whose folder is the operator's home under it and leaves a session of a plain space out; two hosts keep the hosts' order.
- `remoteOperatorsModel`: `remoteRowTitle` is `null` for `open`, `<name> is not reachable.` for `unreachable`, `Connecting to <name>...` for `connecting`.
- `remoteOperatorsSection`: a remote row shows `· Mini`, its conversation opens the route `remote-session`, and `New conversation` calls `startOperatorConversation('h1', 'o1')`.
- `remoteOperatorsSection`: an unreachable host's row has the class `op-remote-off` and a disabled `New conversation`.
- `remoteOperatorsAttached`: with `showsHost` the section renders the operators of `api.operators.list()`, no `Dozer` row and no remote rows; the dialog's `Use an existing folder` is disabled with `Not available on Mini.`

Mutation (215a): let a watch connection invoke any `operators:` call; `remoteOperatorsHost` "its `operators:create` is refused" fails.
Mutation (215b): render remote rows while `showsHost`; `remoteOperatorsAttached` fails.

## Smoke

Two test copies, each with its own scratch `DOZER_HOME` and `--user-data-dir`, `DOZER_TEST_COPY=1`, the fake SDK and `Test-*` profiles; the host
copy with `DOZER_REMOTE_HOST=1`, the client copy with `DOZER_REMOTE_SSH=scripts/fake-ssh.sh` and `DOZER_FAKE_SSH_SOCKET=<host home>/remote/
host.sock` (the recipe of `docs/DEVELOPMENT.md`, "Remote"). No real ssh, no real host.

1. On the host copy make the operator `Test-Mini-Op` and start a conversation.
2. On the client copy add the host: the Operators section shows `Test-Mini-Op · <host>` with that conversation under it; a click opens it inline.
3. `New conversation` on that row: a new conversation opens inline and also shows on the host copy.
4. Click the operator's name: the window switches to the host; the Operators section now shows `Test-Mini-Op` without a tag; rename it on its
   screen; switch back: the row shows the new name.
5. Stop the host copy (its own pid): the row dims and its title says the host is not reachable.

## User guide and changelog

- `docs/user/operators.md`, new section `## Operators on another Mac`: operators of the Macs under Remote hosts show in the list with the Mac's
  name; talking to them works from here; changing them means switching to that Mac; what is off there (existing folder, files into the inbox);
  the operator, its memory and its schedules stay on its Mac, so that Mac must be on.
- `docs/user/remote.md`: one paragraph pointing to it, and that the Operators section follows the Mac the window shows.
- `CHANGELOG.md`: `Operators on another Mac: operators that live on a Mac under Remote hosts show in your Operators list. Open their
  conversations and start new ones from here; switch to that Mac to change them.`

## Files

- 215a owns `src/main/remote/operators.ts` and five test files. Edits: `remoteClasses.ts`, `shared/remote.ts`, `host.ts` (the watch role),
  `watch.ts` (the second call, the list, `operatorGroups`), `watchInstance.ts`, `client.ts` (`catchUp`), `ipc/remote.ts` (two calls),
  `tests/remoteClasses.test.ts`. Shared: `contracts.ts`.
- 215b owns `src/renderer/src/operators/remote/**` (`useRemoteOperators.ts`, `model.ts`, `RemoteOperatorRows.tsx`) and three test files. Edits:
  `OperatorsSection.tsx`, `NewOperatorDialog.tsx`, `memory/InboxPart.tsx`, `operators.css`, `tests/operatorsSection.test.ts`, two guide pages,
  `CHANGELOG.md`.
- Shared by both: `docs/slices/STATUS.md`, `docs/slices/README.md`, `docs/DEVELOPMENT.md`.

## Done when

README rules, the `STATUS.md` rows `done`, the review by `dozer-reviewer` returned LAND for each part, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
