---
slice: 261
title: Copy a link to a session of another computer
parts: 261
depends: 258, 259
notWith: 260
owns.261: tests/remoteRowMenu.test.ts
edits.261: src/shared/sessionLinks.ts, src/main/remote/clientInstance.ts, src/renderer/src/sessionLinks/rowMenu.ts, src/renderer/src/sessionLinks/useSessionRowMenu.tsx, src/renderer/src/sessionLinks/SessionRowMenu.tsx, src/renderer/src/sessionLinks/CopyLinkItem.tsx, src/renderer/src/nested/NestedRows.tsx, src/renderer/src/remote/RemoteSection.tsx, src/renderer/src/operators/remote/RemoteOperatorRows.tsx, src/renderer/src/operators/OperatorsSection.tsx, tests/linkRefs.test.ts, tests/remoteForwarder.test.ts, tests/remoteInlineRoute.test.ts, tests/spacesRemoteRows.test.ts, docs/user/linking-sessions.md, docs/user/remote.md, CHANGELOG.md, docs/DEVELOPMENT.md, docs/slices/STATUS.md
---

# Slice 261: Copy a link to a session of another computer

`queued`. Depends on: 258, 259 (done). Never beside 260. Decisions: 372, 2798 and 2810 stand; P1 revises 1559; P1 to P8 below are decisions 2841-2848. One part.

## Goal

A right-click on a sidebar row of a session on another computer opens the menu with `Copy link to session`, and the copied link ends in
`@<computer>`. That link works in a session on your own computer and, new, also in a session on that computer itself.

Out of scope, by name:
- **NEEDS ME, the quick switcher and the header of an open session:** no menu, as for local sessions (P1).
- **The rows of the computer the window shows**, and the tab menu: their link stays without a computer (P3).
- **A link without a computer pasted into a session on another computer:** it still means a session of that computer (P5).
- **Schedules, start prompts and answers to question cards** that hold a link: their text is sent as it is. Only `sessions:send` changes.

## Verified against the code (2027-01-01, 3222b12, 1.5.0)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Rows of another computer show in three sidebar places, none with a menu | `src/renderer/src/nested/NestedRows.tsx:29` (`RemoteRowButton`), `src/renderer/src/remote/RemoteSection.tsx:52`, `src/renderer/src/operators/remote/RemoteOperatorRows.tsx:77` | Three places to wire |
| A test asserts that the remote row has no `onContextMenu` | `tests/spacesRemoteRows.test.ts` (V1), decision 1559 | V1 changes |
| `useSessionRowMenu().open(event, session)` gives a menu only for `origin === 'dozer'` | `src/renderer/src/sessionLinks/rowMenu.ts:11` | The remote rows use the same hook; a computer is added |
| Every row of a remote group is a Dozer session | `src/main/remote/openList.ts` (`openSessions` filters on `origin`) | No extra check |
| `CopyLinkItem` writes `sessionLinkOf(sessionId)`; the menu and the tab menu use it | `src/renderer/src/sessionLinks/CopyLinkItem.tsx:62`, `src/renderer/src/workspace/TabStrip.tsx:145` | One optional prop; without it nothing changes |
| `sessionRefOf` writes and encodes the computer | `src/shared/sessionLinks.ts:92` | No new encoding |
| The name of a group, a space row (`hostName`) and a remote operator is the label under Remote hosts | `src/main/remote/watch.ts:663, :673`, `src/renderer/src/remote/spaceMatch.ts` (`mergeRemote`) | It is the name decision 2798 asks for |
| The link tools and the grant of a typed link find a computer by that label, ignoring case; so does a click | `src/main/remote/peers.ts` (`resolvePeers`), `src/main/remote/linkCalls.ts:87`, `src/main/sessionLinks/instance.ts` (`grantRemote`), `src/renderer/src/sessionLinks/SessionLinkProvider.tsx` (`openComputerLink`) | One link works for agents and for a click |
| A computer does not know itself by the label others give it: no grant, and `No computer called "<name>" is connected.` | `src/main/sessionLinks/instance.ts` (`grantRemote`), `service.ts` (`checkRemote`) | Without B3 a link to a session of MacMini2 fails in a session on MacMini2 |
| A message typed for another computer goes out unchanged: `toWire` runs only on `links:*` calls | `grep -rn toWire src/main` (only `linkCalls.ts`), `src/main/remote/clientInstance.ts:57, :61` | B3 goes in `forwarderFor`, the one place both routes pass |
| The forwarder knows the label in both routes | `inline.ts:90` (`nameOf`) with `watchInstance.ts:173`; `client.ts:277, :313, :597` (`name = host.name`) | No new dependency |
| Typed text reaches a host only as the second argument of `sessions:send` | `grep -rn "sessions\.send(" src/renderer/src` (`SessionView.tsx:355`, `BrainChat.tsx:43`); the start dialog sends no first message (`startDialog.ts`, `start`) | One channel |
| The group `This Mac` shows only while the window shows a host, with `hostId` null | `watch.ts:655-658`, `watchInstance.ts` (`thisMac`) | `hostId === null` means no menu (P4) |
| While the window shows a host, no remote operators and no remote rows in spaces show | `watchInstance.ts` (`remoteOperators`), `spaceMatch.ts` (`mergeRemote`, `attached`) | P4 only concerns `RemoteSection` |
| `linking-sessions.md` has 11755 characters, the limit is 12000; with this text and that of 260 it has 11900 | `tests/userGuide.test.ts`, computed with Python `len` | Both texts fit, in either order |

## Behaviour

### B1. The menu carries a computer (renderer, `src/renderer/src/sessionLinks/`)

1. `RowMenuState` gets `computer?: string`. `menuAt(event, session, computer?)` puts it in the state; its other rules do not change.
2. `useSessionRowMenu().open(event, session, computer?)` passes it to `menuAt`, and the element passes `menu.computer` to `SessionRowMenu`.
3. `SessionRowMenu` and `SessionRowMenuView` pass `computer` on to `CopyLinkItem`.
4. `CopyLinkItem` writes `sessionRefOf({ id: sessionId, computer: computer ?? null })`. So: `dozer://session/<id>@MacMini2`, and for the label
   `Mac mini` `dozer://session/<id>@Mac%20mini`. Without a computer: `dozer://session/<id>`, as today.
5. The labels (`Copy link to session`, `Copied`, `Could not copy`), the 800 ms and how the menu closes do not change.

### B2. The three places

1. **In a space:** `NestedRowsProps.onContextMenu` gets a third, optional argument `computer?: string`. `RemoteRowButton` gets a prop
   `onContextMenu(event, row)`, and `NestedRows` calls its own `onContextMenu(event, row.session, row.hostName)` for it. `SpacesSection.tsx`
   already passes `rowMenu.open` and does not change. The comment above `RemoteRowButton` no longer says there is no menu.
2. **In the Remote section:** `RemoteSection` calls `useSessionRowMenu()` with its other hooks, before the early return, and renders
   `rowMenu.element` as the last child of its `<nav>`. Each row gets
   `onContextMenu={g.hostId === null ? undefined : (e) => rowMenu.open(e, s, g.name)}`. So rows of a group `This Mac` or `This PC` have no menu (P4).
3. **Under an operator of another computer:** `RemoteOperatorRowsProps` gets `onRowMenu?(event: React.MouseEvent, session: SessionSummary, computer: string): void`,
   called with `entry.hostName` from `onContextMenu` of each conversation row. `OperatorsSection` passes `onRowMenu: rowMenu.open`; its
   `rowMenu.element` is already rendered.
4. A nested row has the same menu as a normal one. The menu also works on a row that still shows while its computer is offline: the link only names it.

### B3. A link to a session of the computer that reads it (main)

1. `stripComputer(text, computer)` in `src/shared/sessionLinks.ts`: every link in `text` whose computer equals `computer` (decoded, ignoring case)
   loses its `@<computer>`. Links without a computer, with another one, with the sender token, or with a token that does not decode stay as they
   are. The prefix of the link stays as typed.
2. `forLinksOf(channel, args, computer)` in `src/main/remote/clientInstance.ts`: for `sessions:send` with a string as second argument, the same
   arguments with `stripComputer` on that one; for anything else `args` itself. The input array is never changed.
3. `forwarderFor` uses it in both `forwarded` calls: `routed.invoke(channel, forLinksOf(channel, args, routed.name))` for the session open inline, and
   `client.invoke(channel, forLinksOf(channel, args, host))` for the host the window shows.
4. A call that stays on this computer is not changed. The message shows in the conversation as it was sent, so without the name.

## Interfaces

```ts
// src/shared/sessionLinks.ts
/** Slice 261 (B3.1): a text for a session on `computer`: links to that computer lose its name, since it does not know itself by it. */
export function stripComputer(text: string, computer: string): string

// src/main/remote/clientInstance.ts
/** Slice 261 (B3.2): the arguments of a forwarded call as the host `computer` can read them. */
export function forLinksOf(channel: string, args: unknown[], computer: string): unknown[]

// src/renderer/src/sessionLinks/rowMenu.ts
export interface RowMenuState { sessionId: string; x: number; y: number; computer?: string }
export function menuAt(event: { preventDefault(): void; clientX: number; clientY: number }, session: Pick<SessionSummary, 'id' | 'origin'>, computer?: string): RowMenuState | null

// src/renderer/src/sessionLinks/useSessionRowMenu.tsx
open(event: React.MouseEvent, session: Pick<SessionSummary, 'id' | 'origin'>, computer?: string): void

// src/renderer/src/sessionLinks/SessionRowMenu.tsx: both components take `computer?: string`
// src/renderer/src/sessionLinks/CopyLinkItem.tsx
export function CopyLinkItem(props: { sessionId: string; computer?: string; onDone(): void; write?: (text: string) => Promise<void> }): React.JSX.Element

// src/renderer/src/nested/NestedRows.tsx
onContextMenu(event: React.MouseEvent, session: SessionSummary, computer?: string): void

// src/renderer/src/operators/remote/RemoteOperatorRows.tsx
onRowMenu?(event: React.MouseEvent, session: SessionSummary, computer: string): void
```

`contracts.ts` does not change.

## Decisions

Waldo's answers of 2027-01-01, decisions 2841-2848 in this order:

- **P1, places:** the sidebar rows only: in a space, in the Remote section and under that computer's operators. Revises 1559 (no menu on a remote row).
- **P2, pasted on that computer:** fixed on sending: a message to a session on `<computer>` loses `@<computer>` from its links.
- **P3, the window shows that computer:** the link of its own rows stays without a computer.
- **P4, the Remote section while the window shows another computer:** rows of a third computer get the menu, with this computer's label for it; rows of `This Mac` get none.
- **P5, the reverse:** a link without a computer pasted into a session on another computer stays as it is.
- **P6, order:** never beside 260, in any order.
- **P7, guide:** the two texts below.
- **P8, changelog:** the two lines below.

Accepted with P4: when the shown computer has another label for the third one, the pasted link is not found there.

## Tests (Red first)

`tests/linkRefs.test.ts`, `stripComputer` (`A` and `linkA` as in that file):
- `a <linkA>@Mini b` with `Mini` gives `a <linkA> b`; the same with `mini`; `<linkA>@Mac%20mini` with `Mac mini` gives `<linkA>`.
- `<linkA>@Studio`, `<linkA>`, `<linkA>@%00` and `<linkA>@%ZZ` with `Mini` are returned unchanged.
- an old `claunes://session/<A>@Mini` with `Mini` gives `claunes://session/<A>`.

`tests/remoteInlineRoute.test.ts` (its `rig`, `ID` a UUID):
- inline target `h1`/`s1`: `forward('sessions:send', ['s1', 'read dozer://session/<ID>@Mini and dozer://session/<ID>@Studio', []])` calls `watchInvoke` with
  `['s1', 'read dozer://session/<ID> and dozer://session/<ID>@Studio', []]`.
- the same call for `s2`, while the window shows This Mac: `undefined`, and `watchInvoke` is not called.

`tests/remoteForwarder.test.ts` (its `stub`):
- showing `Mini`: `f('sessions:send', ['s', 'dozer://session/<ID>@Mini'])` calls `invoke` with `['s', 'dozer://session/<ID>']`, and the array that was passed in is unchanged.
- showing `Mini`: `f('sessions:rename', ['s', 'dozer://session/<ID>@Mini'])` calls `invoke` with the text unchanged.

`tests/remoteRowMenu.test.ts` (new; mocks as in `tests/remoteNested.test.ts`, the button walk as `buttons` in `tests/remoteOperatorsSection.test.ts`):
- `menuAt(event, { id, origin: 'dozer' }, 'Mini')` gives `{ sessionId: id, x, y, computer: 'Mini' }`; with `origin: 'import'` null.
- `SessionRowMenuView({ sessionId, computer: 'Mini', x, y, onClose })`: its `CopyLinkItem` child has `computer: 'Mini'`; without one, `undefined`.
- source of `CopyLinkItem.tsx` holds `sessionRefOf({ id: sessionId, computer: computer ?? null })`; of `useSessionRowMenu.tsx` `computer={menu.computer}`.
- `createCopyLinkController` with `link: sessionRefOf({ id, computer: 'Mac mini' })`: `write` gets `dozer://session/<id>@Mac%20mini`.
- `NestedRows` with one local and one remote row (`hostName: 'Test-Mini'`): `onContextMenu` of the remote button calls back with the event, the session and `Test-Mini`;
  that of the local button with the event and the session only.
- `RemoteOperatorRows` with `hostName: 'Test-Mini'`, one parent and one child: `onContextMenu` of each row calls `onRowMenu` with its own session and `Test-Mini`.
- source of `RemoteSection.tsx` holds `onContextMenu={g.hostId === null ? undefined : (e) => rowMenu.open(e, s, g.name)}` and `{rowMenu.element}`, and
  `useSessionRowMenu()` stands before `remoteSectionVisible(groups)) return null`; of `OperatorsSection.tsx` `onRowMenu: rowMenu.open` in `remoteRows`.

`tests/spacesRemoteRows.test.ts` V1: the title says `and a context menu`, and the last assertion becomes `toContain('onContextMenu')`.

**Mutation:** in `forwarderFor`, pass `args` instead of `forLinksOf(...)` to `routed.invoke`: the first test of `tests/remoteInlineRoute.test.ts` above fails.

## Smoke

Two test copies as in `docs/DEVELOPMENT.md` (slice 122, "Try it in a test copy"), with `DOZER_TEST_COPY=1 DOZER_FAKE_SDK=1` and a scratch `DOZER_HOME` and
`--user-data-dir` each, set on the launch command itself: the host with `DOZER_REMOTE_HOST=1`, the client with `DOZER_REMOTE_SSH="$PWD/scripts/fake-ssh.sh"` and
`DOZER_FAKE_SSH_SOCKET=<host home>/remote/host.sock`. Only `Test-*` names. Restart with `SMOKE_RESTART=<pid>`. Stop only your own pids, and check
at the end that none is left. Before the first step replace `navigator.clipboard.writeText` in the client page with a function that stores the
text: the real clipboard is waldo's.

1. Host: two sessions `Test-A` and `Test-B` in a folder with the name of a space of the client, and one in another folder. Client: add the host as `Test Mini`.
2. Client: dispatch `contextmenu` on `Test-A` in the space: the menu shows. Screenshot. Click it: the stored text is `dozer://session/<id of A>@Test%20Mini`, the
   item reads `Copied`, and after 1 s the menu is gone. The same on the row in the Remote section.
3. Client: in a local session send `read link <that link>`: the tool result shows `Test-A`.
4. Client: open `Test-B` inline and send `read link <that link>`: the message reads `read link dozer://session/<id of A>` and the tool result shows `Test-A`. Screenshot.
5. Host: an operator `Test-Op` with one conversation. Client: right-click that conversation under `Test-Op`: the same menu and form of link.
6. Client: switch the window to `Test Mini`. A row of `This Mac` in the Remote section opens no menu. `Test-A` gives `dozer://session/<id of A>` without a computer.

## Manual steps for waldo

- M1: on the laptop, right-click a PaintPilot session of MacMini2 in the local space and copy. Paste it once into a session on the laptop and once into the
  PaintPilot orchestrator on MacMini2, and ask each to read it. Both computers run the same version.

## User guide and changelog

`docs/user/linking-sessions.md`, the bullet **A link** under "Sessions on another computer": the sentence `A link from **Copy link to session** has no computer, so it
only means something to a session on the same computer.` is replaced by:

> Or right-click a row of that computer in your sidebar and choose **Copy link to session**. On a row of your own computer that gives a link without a computer, which only means something to a session on the same computer.

`docs/user/remote.md`, step 5 of "How to use it": after the sentence ``Click a row to open that session inline, with a badge `● <name>` next to its title.``:

> Right-click a row and choose **Copy link to session** to refer to it in another session. While attached, the rows of **This Mac** there have no such menu.

`CHANGELOG.md`, under `## Unreleased`:

```
- Right-click a session of another computer in the sidebar and choose Copy link to session: the link ends in @<computer>, ready to paste into another session.
- A link that ends in @<computer> now also works when you paste it into a session on that computer.
```

## Files

Owned: `tests/remoteRowMenu.test.ts`.

Edits: `src/shared/sessionLinks.ts` (one function), `src/main/remote/clientInstance.ts` (one function, two calls),
`src/renderer/src/sessionLinks/{rowMenu.ts,useSessionRowMenu.tsx,SessionRowMenu.tsx,CopyLinkItem.tsx}`, `src/renderer/src/nested/NestedRows.tsx`,
`src/renderer/src/remote/RemoteSection.tsx`, `src/renderer/src/operators/remote/RemoteOperatorRows.tsx`, `src/renderer/src/operators/OperatorsSection.tsx` (one line),
`tests/linkRefs.test.ts`, `tests/remoteForwarder.test.ts`, `tests/remoteInlineRoute.test.ts`, `tests/spacesRemoteRows.test.ts` (V1), `docs/user/linking-sessions.md`,
`docs/user/remote.md`, `CHANGELOG.md`, `docs/DEVELOPMENT.md` (one paragraph after that of slice 258h), `docs/slices/STATUS.md` (own row).

## Done when

README rules, the `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
