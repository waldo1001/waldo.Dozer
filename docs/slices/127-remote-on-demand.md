---
slice: 127
title: Remote on demand and a Remote section
parts: 127a, 127b, 127c
depends: 126
notWith:
owns.127a: src/main/remote/openList.ts, tests/remoteOpenList.test.ts, tests/remoteWatchHost.test.ts
edits.127a: src/shared/remote.ts, src/shared/remoteClasses.ts, src/shared/contracts.ts, src/main/remote/host.ts, src/main/remote/hostInstance.ts, src/main/ipc/sessions.ts, docs/slices/STATUS.md
owns.127b: src/main/remote/watch.ts, src/main/remote/watchInstance.ts, tests/remoteWatchClient.test.ts, tests/remoteWatchNotices.test.ts
edits.127b: src/shared/remote.ts, src/shared/remoteClasses.ts, src/shared/contracts.ts, src/main/remote/client.ts, src/main/remote/clientInstance.ts, src/main/remote/remoteNotices.ts, src/main/ipc/remote.ts, src/main/overview/runtime.ts, src/main/index.ts, docs/slices/STATUS.md
owns.127c: src/renderer/src/remote/RemoteSection.tsx, src/renderer/src/remote/remoteSectionModel.ts, src/renderer/src/remote/useRemoteOpen.ts, tests/remoteSection.test.ts
edits.127c: src/renderer/src/overview/Slots.tsx, src/renderer/src/overview/OverviewProvider.tsx, src/renderer/src/remote/HostSwitch.tsx, src/renderer/src/remote/remoteModel.ts, src/renderer/src/remote/remote.css, README.md, docs/slices/STATUS.md
---

# Slice 127: Remote on demand and a Remote section

`queued`. Depends on: 126 (done). Decisions: 1490-1500 (P1-P11 below). Three parts, strictly in order (P11).

## Goal

1. **Fast attach:** attaching the laptop to the Mac mini takes a moment, not minutes. The attached window loads only the sessions it
   can show (the Claunes ones), not all 94,893.
2. **The Remote section:** a section **Remote** under **Scheduled** in the left panel lists the open sessions of every remote Mac,
   so waldo sees local and remote running sessions together without switching. A click switches the window to that Mac and opens the
   session. While attached, the section shows the other side, This Mac. A remote session that starts needing waldo notifies on the Mac
   he is using.

Out of scope, by name:
- **Opening a remote session inline without switching:** decision 1421 stays, one window shows one Mac.
- **Hiding or skipping the imported Jarvis runs** (P10).
- **The speed of the mini's own window** with 94,893 sessions.
- **Windows** (decision 1439).

## Verified against the code (2026-12-01, 2451ccf, 0.19.3)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The real mini has 94,893 sessions: 94,891 `origin = 'import'` (92,811 in `~/waldo-jarvis`, Jarvis headless runs since 2026-06-17), 2 Claunes ones | read-only `sqlite3 -readonly` counts on the mini, 2026-11-30 | The full list is about 60 MB of JSON |
| Over the internet, the mini's `sessions:list` in parts (slice 126a) did not complete within 240 s | read-only frames over waldo's ssh, 2026-12-01 | The attach must not load all sessions (P1) |
| The sidebar tree shows only Claunes sessions that are not done | `src/renderer/src/overview/sessionTree.ts:69` (`s.origin === 'claunes' && s.status !== 'done'`) | Imported summaries are never shown from the list |
| NEEDS ME uses only Claunes sessions | `src/main/overview/needsMe.ts:32-37` (`filter((s) => s.origin === 'claunes')`) | Same |
| The quick switcher uses only Claunes sessions that are not done | `src/renderer/src/overview/QuickSwitcher.tsx:39` | Same |
| Space history (done Claunes and imported sessions) comes from `sessions:spaces`, at most 50 per space, not from `sessions:list` | `src/shared/contracts.ts:576-579` (`done`, `historyCount`), `src/renderer/src/spaces/HistoryRoute.tsx:36` (`summaries.find(...) ?? spaces.flatMap((s) => s.done).find(...)`); the mini's `sessions:spaces` answered 24,633 bytes | An imported session opened from history still works with a Claunes-only list |
| The route `history` is its own kind | `src/renderer/src/App.tsx:32` | No missing-check for history routes |
| The sidebar's sections | `src/renderer/src/overview/Slots.tsx:31-33` (Chats, Scheduled, Spaces), NEEDS ME in the top slot | **Remote** goes between Scheduled and Spaces |
| One host per window; every call goes to one place | decision 1421 | Kept: a click switches (P3) |
| The host is silent while a client is attached | `src/main/overview/runtime.ts:89` (`localNotifyAllowed({ showsHost, hostClients: hostClientCount() })`), decision 1431 | Extended to watch connections (P5) |
| At most 4 clients | decision 1429, `src/shared/remote.ts:5` (`MAX_REMOTE_CLIENTS = 4`) | Watch connections get their own limit (P8) |
| The hello frame | `src/shared/remote.ts:12` | Add-only: an optional `role` |
| Retry delays after a lost connection: 1, 2, 5, 10, 30 s | decision 1440 | Reused for watch connections (P4) |
| Notification prefs | `src/main/overview/notifications.ts:53, 58` (`prefs.enabled`, `prefs.waiting`) | Remote notices respect them (P5) |

## Behaviour

### Part 127a: the host serves small lists (main)

1. **The attach list (P1).** In `src/main/remote/host.ts`, when an attached client invokes `sessions:list`, the host answers only the summaries with `origin === 'claunes'`, of any status. The window's own `sessions:list` (local IPC) is unchanged.
2. **The open list (P2, P9).** A new forwarded method `sessions:listOpen(): SessionSummary[]` (`src/shared/contracts.ts`, add-only, classed `forwarded` in `src/shared/remoteClasses.ts`) returns `openSessions(manager.list())` from the new `src/main/remote/openList.ts`:
   - It keeps Claunes sessions that are not `done`.
   - Order (P9): first the ones that need the user, in the order of `needsMeList` (`src/main/overview/needsMe.ts:32`); then `working`; then the rest, by `lastActivity`, newest first.
   - At most `MAX_OPEN_ROWS = 20` sessions, plus `more` = how many were cut: `{ sessions: SessionSummary[]; more: number }`.
3. **The watch role (P4, P8).** The hello frame gains an optional `role?: 'watch'` (`src/shared/remote.ts`, add-only). A watch client:
   - **Calls:** it may call only `sessions:listOpen` and `ping`. Any other invoke is answered `ok: false`, `Not available to a watch connection.`
   - **Events:** it receives only `session:summary` events of Claunes sessions. Every other event is dropped for it.
   - **Limit:** it counts against `MAX_WATCH_CLIENTS = 8` (`src/shared/remote.ts`, add-only), not against `MAX_REMOTE_CLIENTS`. A ninth watch client is refused `too many clients`.
4. **The host's silence (P5).** `hostClientCount()` (`src/main/remote/hostInstance.ts`) counts attached and watch clients, so the host notifies on its own screen only while no client of either kind is connected.

### Part 127b: background connections and notices (client, main)

5. **One watch connection per host (P4).** `src/main/remote/watch.ts` (`createRemoteWatch(deps)`) keeps one watch connection per entry of `remote-hosts.json` while the app runs. `src/main/remote/watchInstance.ts` wires it in `src/main/index.ts` after `startRemoteClient()`. Each connection:
   - **Transport:** it uses the same ssh command and the same fake-ssh rules as `src/main/remote/ssh.ts`, and sends `hello` with `role: 'watch'`.
   - **On hello:** it calls `sessions:listOpen` and then applies each `session:summary` event to its list, removing a session once it is `done`. The list is not taken again per event.
   - **Reconnect:** after a lost connection it retries after 1, 2, 5, 10 and 30 s, then every 30 s, the same as 122f. A refusal (`versions differ`, `test copy`, `too many clients`) ends the retries for that host and marks it unreachable.
   - **The attached host:** no watch connection is opened to the host the window is attached to. While attached, that host's group is fed by the window's own attach connection instead.
   - **Hosts added or removed:** adding or removing a host in Settings starts or stops its watch connection.
   - **Stopping:** at quit, every watch connection's ssh child is ended (SIGTERM, then SIGKILL after 3 s, as 122d does).
6. **The groups (P6, P7).** `remote.open(): RemoteOpenGroup[]` (local class) and the local event `remote:open` (sent on every change) give the renderer:
   - **One group per host,** in the order of the Remote hosts list, as `{ hostId, name, state: 'connecting' | 'open' | 'unreachable', sessions, more }`.
   - **While the window is attached:** first a group `{ hostId: null, name: 'This Mac', state: 'open', sessions, more }` built with `openSessions` from this Mac's own manager. The attached host's group is left out, because the window already shows it.
   - **Without hosts:** with no host in Settings, the list is empty.
   - `remote.retryWatch(hostId)` (local) starts a try at once.
7. **Notices from the background (P5).** When a watched session newly needs the user (`needsMe` goes from false to true) and the window does not show that host, `src/main/overview/runtime.ts` shows the notification `<title> on <name> needs you`:
   - **Prefs:** only when `prefs.enabled && prefs.waiting`.
   - **Click:** it sends the local event `remote:open-session { hostId, sessionId }`.
   - **Dock badge:** it also counts watched sessions that need the user.
   - **The attached host:** it keeps the 122f rules.

### Part 127c: the Remote section (renderer)

8. **The section (P6, P7).** `src/renderer/src/remote/RemoteSection.tsx`, rendered in `Slots.tsx` between `ScheduledSection` and `SpacesSection`:
   - **When it shows:** only when `remote.open()` returns at least one group.
   - **Heading:** `Remote`.
   - **Groups:** one per group, headed by its `name`.
   - **Rows:** the same status dot and title as the Chats rows.
   - **More:** below the rows, `and <n> more on <name>` when `more > 0`.
   - **States:** `connecting` shows `Connecting to <name>…`. `unreachable` shows `<name> is not reachable.` with a link `Retry` that calls `remote.retryWatch`. An `open` group without sessions shows `Nothing open on <name>.`
9. **Switch and open (P3).** A row click, or a `remote:open-session` event, with `hostId`:
   - **The window already shows that Mac** (the shown host, or This Mac while detached): it selects the session.
   - **Otherwise:**
     1. It stores `{ hostId, sessionId }` in `sessionStorage` under `claunes.openAfterSwitch`.
     2. It switches through the existing switch path: `HostSwitch`'s pick with the same draft question, then `remote.attach(hostId)`, or `remote.detach()` for `hostId === null`.
     3. After the reload, `OverviewProvider` reads and clears the key. Once `listLoaded` is true and the id is listed, it selects the session. An id that is not listed is dropped silently.
10. **README:** the "Remote hosts" section gets a paragraph on the Remote section, the background connections and the notices.

## Interfaces

```ts
// src/shared/remote.ts (add-only)
export const MAX_WATCH_CLIENTS = 8
export const MAX_OPEN_ROWS = 20
// hello gains: role?: 'watch'
export interface RemoteOpenGroup {
  hostId: string | null // null = This Mac
  name: string
  state: 'connecting' | 'open' | 'unreachable'
  sessions: import('./contracts').SessionSummary[]
  more: number
}

// src/shared/contracts.ts (add-only)
sessions: { listOpen(): Promise<{ sessions: SessionSummary[]; more: number }> }   // class forwarded
remote: { open(): Promise<RemoteOpenGroup[]>; retryWatch(hostId: string): Promise<void> } // class local (remote:*)
events: 'remote:open': RemoteOpenGroup[]; 'remote:open-session': { hostId: string | null; sessionId: SessionId } // local

// src/main/remote/openList.ts
export function openSessions(all: readonly SessionSummary[]): { sessions: SessionSummary[]; more: number }
```

## Decisions

- P1 = decision 1490 (waldo, 2026-12-01): over a remote connection, `sessions:list` returns only Claunes-started sessions. Space history keeps its own call. An imported session opened from history keeps working through that history.
- P2 = decision 1491 (waldo, 2026-12-01): the Remote section lists per host the open Claunes sessions: working, waiting, needing the user and idle. This is the same set as that host's own sidebar.
- P3 = decision 1492 (waldo, 2026-12-01): a click on a remote session switches the window to that host (with the draft question as today) and opens the session. Decision 1421 stays.
- P4 = decision 1493 (waldo, 2026-12-01): one light background ("watch") connection per host while the app runs. It carries only the open list and its changes, and reconnects like 122f.
- P5 = decision 1494 (waldo, 2026-12-01): a watched session that newly needs the user notifies on this Mac (`<title> on <name> needs you`, prefs respected). A click switches and opens it. The host stays silent while a watch or attach client is connected.
- P6 = decision 1495 (waldo, 2026-12-01): while attached, the Remote section shows a `This Mac` group with this Mac's open sessions, plus any other host. The attached host is left out.
- P7 = decision 1496 (waldo, 2026-12-01): the wording:
  - Section and groups: section `Remote`, one group per host, rows like Chats.
  - States: `Nothing open on <name>.`, `Connecting to <name>…`, and `<name> is not reachable.` with `Retry`.
  - The section shows only when a host exists.
- P8 = decision 1497 (waldo, 2026-12-01): watch connections have their own limit of 8 per host, do not take one of the 4 client places, and may only ask for the open list. None is opened to the host the window is attached to.
- P9 = decision 1498 (waldo, 2026-12-01): order inside a group: first what needs the user (oldest wait first, as NEEDS ME), then working, then the rest by recent activity. At most 20 rows, then `and <n> more on <name>`.
- P10 = decision 1499 (waldo, 2026-12-01): nothing is done now about the 92,811 imported Jarvis runs. They no longer cross the connection, and a separate spec can hide or skip them if the mini itself gets slow. This closes decision 1484 for now.
- P11 = decision 1500 (waldo, 2026-12-01): three parts, strictly in order:
  - 127a: the host's small lists and the watch role.
  - 127b: the background connections and notices.
  - 127c: the Remote section.
  - Then one release, 0.19.4.

## Tests (Red first)

Part 127a:
- `tests/remoteOpenList.test.ts`:
  - **Order:** fixture summaries of origin claunes and import, with mixed statuses. `openSessions` keeps only Claunes non-done, needs-me first in `needsMeList` order, then working, then newest activity.
  - **Cap:** 25 open sessions give 20 and `more` 5.
- `tests/remoteWatchHost.test.ts` (real `createRemoteHost` over a temp unix socket, as `tests/remoteRoundTrip.test.ts`):
  - an attached client's `sessions:list` returns only the Claunes sessions of a manager stub with 3 Claunes and 5 imported sessions;
  - a watch client may call `sessions:listOpen`; `sessions:start` answers `Not available to a watch connection.`;
  - a watch client gets `session:summary` of a Claunes session but not of an imported one, and no `settings:changed`;
  - 8 watch clients attach and the ninth is refused `too many clients`, while 4 full clients still fit;
  - `hostClientCount()` counts a watch client.
- Mutation M-a: drop the `origin === 'claunes'` filter for remote `sessions:list`. The first `remoteWatchHost` test must fail.

Part 127b:
- `tests/remoteWatchClient.test.ts` (fake host over fake-ssh, as the 122d/f tests; never a fake clock stepped onto a retry time):
  - **Start:** one watch connection per host at start, with hello `role: 'watch'`; the group goes `connecting`, then `open` with the listOpen answer.
  - **Events:** a `session:summary` updates a row; a done session leaves the group.
  - **Lost connection:** it retries after about 1, 2, 5 s; a refusal makes the group `unreachable` and ends the retries; `retryWatch` tries at once.
  - **Attached host:** no watch connection to the attached host; while attached the first group is `This Mac`.
  - **Hosts and quit:** removing a host stops its connection (child ended); quit ends all.
- `tests/remoteWatchNotices.test.ts`:
  - a watched session that turns needs-me while that host is not shown gives exactly one `<title> on <name> needs you`, none with prefs off, none when the window shows that host;
  - a click emits `remote:open-session`;
  - the badge counts it.
- Mutation M-b: skip the "window shows that host" check. The no-notice-while-shown test must fail.

Part 127c:
- `tests/remoteSection.test.ts` (model and source checks, as the renderer tests are):
  - **Wording:** the model gives the heading, the group names, `and <n> more on <name>`, and the three state lines with `Retry`.
  - **Visibility:** the section is absent with no groups.
  - **Placement:** `Slots.tsx` renders it between Scheduled and Spaces.
  - **Switch and open:** a click on another host stores `claunes.openAfterSwitch` and calls the switch path; a click on the shown side selects at once.
  - **After the switch:** after a reload with the key set and the id listed, the session is selected and the key cleared; an unlisted id is dropped.
- Mutation M-c: never clear `claunes.openAfterSwitch`. The after-switch test must fail.

## Smoke

Two test copies, the fake SDK and `scripts/fake-ssh.sh` (README "Remote hosts"), scratch homes, `Test-*` names:

- **Seed:** the host's scratch database gets 50,000 imported-looking rows plus 3 fake Claunes sessions (one waiting), seeded as in 126 (never `~/.claunes`).
- **The section:** the client shows **Remote** with a `Test-Mini` group listing the 3 sessions, the waiting one first.
- **Attach:** clicking a row switches the window (`On Test-Mini`), the session opens, and the load takes about a second, not minutes. While attached, the section shows `This Mac`.
- **Host stopped:** the group shows `Test-Mini is not reachable.`, and `Retry` brings it back after the host restarts.

Only the pids the coder started are stopped.

Manual steps for waldo, after 0.19.4 on both Macs:
1. **Fast attach:** attaching to MacMini1 over the internet is fast.
2. **Without switching:** the Remote section lists the mini's open sessions while you stay on This Mac.
3. **Notice:** a mini session that starts waiting notifies on the laptop.
4. **Then M5.**

## Files

- **127a:** owns `src/main/remote/openList.ts`, `tests/remoteOpenList.test.ts` and `tests/remoteWatchHost.test.ts`.
- **127b:** owns `src/main/remote/watch.ts`, `src/main/remote/watchInstance.ts` and the two watch tests.
- **127c:** owns `src/renderer/src/remote/RemoteSection.tsx`, `remoteSectionModel.ts`, `useRemoteOpen.ts` and `tests/remoteSection.test.ts`.
- **Shared and named edits:** in each part's frontmatter. `src/shared/*` is add-only.

## Done when

All three STATUS rows are `done`, each part had a LAND from `claunes-reviewer`, and 0.19.4 is released and installed on both Macs.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
