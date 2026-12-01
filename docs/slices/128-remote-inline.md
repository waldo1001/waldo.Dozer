---
slice: 128
title: Open a remote session inline
parts: 128a, 128b
depends: 127
notWith:
owns.128a: src/main/remote/inline.ts, tests/remoteInlineRoute.test.ts, tests/remoteInlinePromote.test.ts
edits.128a: src/shared/contracts.ts, src/shared/remoteClasses.ts, src/main/remote/clientInstance.ts, src/main/remote/watch.ts, src/main/remote/watchInstance.ts, src/main/ipc/registry.ts, src/main/ipc/remote.ts, src/main/index.ts, docs/slices/STATUS.md
owns.128b: src/renderer/src/remote/RemoteSessionRoute.tsx, src/renderer/src/remote/RemoteBadge.tsx, src/renderer/src/remote/inlineModel.ts, tests/remoteInlineView.test.ts
edits.128b: src/main/remote/inline.ts, src/shared/contracts.ts, src/shared/remoteClasses.ts, src/renderer/src/chat/useSessionEvents.ts, src/renderer/src/App.tsx, src/renderer/src/remote/RemoteSection.tsx, src/renderer/src/remote/remoteSectionModel.ts, src/renderer/src/remote/useRemoteOpen.ts, src/renderer/src/remote/remote.css, src/renderer/src/overview/OverviewProvider.tsx, src/renderer/src/overview/NeedsMe.tsx, src/renderer/src/overview/QuickSwitcher.tsx, src/renderer/src/workspace/SingleSession.tsx, README.md, docs/slices/STATUS.md
---

# Slice 128: Open a remote session inline

`queued`. Depends on: 127 (done). Decisions: 1502-1512 (P1-P11 below). Two parts, strictly in order (P11).

## Goal

A click on a session of another Mac opens that session in this window. The window does not switch: you keep your own sessions and
spaces around it. The open session carries a badge `● MacMini1` that says where it runs. You can read, send, answer and stop it,
exactly as while attached (122e). The mini's sessions that need you also show in your own NEEDS ME and in the quick switcher,
labelled with their Mac. A notification click opens the session the same way.

Out of scope, by name:
- **New sessions on another Mac:** starting one without switching (P10). The switch stays for that (P6).
- **Spaces and splits:** a remote session as a tab in a space workspace or in a split pane (P2).
- **Hiding imported sessions.**
- **Windows** (decision 1439).

## Verified against the code (2026-12-01, 484460a, 0.19.4)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Every window call passes the router's forwarder with `(channel, args)` | `src/main/ipc/router.ts:5` (`Forwarder`), `:13, :34` (`fromWindow`), `:14, :38` (`setForwarder`) | The main process can route each call by its first argument |
| Today's forwarder sends everything that is not local to the attached host | `src/main/remote/clientInstance.ts:28-40` (`forwarderFor`: `local` stays, `off` rejects `Not available on <host>.`, variants, else the host) | 128a adds routing by session id before that |
| 53 methods take a session id as their first argument | `grep -c -E "^\s{4}[a-zA-Z]+\((id|sessionId): SessionId" src/shared/contracts.ts` = 53 (`send`, `answer`, `stop`, `events`, `setModel`, `setEffort`, `rename`, `markDone`, `picture`, …) | One rule covers them |
| A host fixes a connection's role at hello; a second hello drops it | `src/main/remote/host.ts:148` (`watch = frame.role === 'watch'`), `:199` (a second hello is a drop) | "Promoting" a watch connection means ending it and opening a full one to the same host (P1) |
| A watch connection gets only `sessions:listOpen` and Claunes `session:summary` | `src/main/remote/host.ts:47`, decision 1497 | A full connection is needed for an open session's calls and events |
| At most 4 full clients per host | decision 1429, `src/shared/remote.ts:5` | A promoted connection takes one of the 4 places only while a session of that host is open (P1) |
| The window gate drops every non-local event while the window shows a host | `src/main/remote/clientInstance.ts:249` (`setWindowGate((event) => !showsHost \|\| eventClassOf(event) === 'local')`), `src/main/ipc/registry.ts:27, 38, 57` | The gate must let through the events of the inline This Mac session (P7); it sees only the event name today |
| The route `session` is checked against `summaries` | `src/renderer/src/workspace/layout.ts:256-266` (`routeTarget`), `src/renderer/src/workspace/WorkspaceRoute.tsx:39-52` | A remote session needs a route of its own, so it is never judged "not in the list" (P2) |
| The Remote section groups carry each host's open sessions (at most 20, needs-me first) | `src/shared/remote.ts` (`RemoteOpenGroup`), slice 127, decisions 1491, 1498 | They feed NEEDS ME and the quick switcher (P4) |
| Notification clicks for watched sessions emit `remote:open-session { hostId, sessionId }` | slice 127b, `src/main/overview/runtime.ts`, decision 1494 | 128b opens them inline instead of switching (P8) |
| What a session can do while attached, and what is off | slice 122e, decision 1438 (`Not available on <name>.`), 1425 (logins on the host itself), 1426 (built-in browser off) | The same set inline (P3) |

## Behaviour

### Part 128a: routing by session (main)

1. **Inline registry.** `src/main/remote/inline.ts`:
   - It keeps the session open inline: at most one, because a remote session opens as a single view (P2), as `{ hostId: string | null, sessionId }`. `null` means This Mac.
   - The new local method `remote.setInline(target: { hostId: string | null; sessionId: SessionId } | null)` sets or clears it (contracts add-only, class `local` via `remote:*`).
2. **Routing (P1).** A new forwarder step runs before `forwarderFor`'s current logic, in `clientInstance.ts`. A call is routed when its first argument is a string equal to the inline `sessionId`:
   - **It belongs to another Mac:** the call goes over that host's full connection.
   - **It belongs to This Mac while the window shows a host (P7):** the call stays local (`undefined` from the forwarder).
   - **The class still counts:** an `off` class rejects with `Not available on <name>.`, and `variant` uses the 122e variants against that host.
   - **Everything else** follows the existing rules unchanged.
3. **Promotion (P1).** While the inline target is on host H, the watch connection to H is replaced by a full connection (no `role`). It keeps feeding H's Remote group from `sessions:listOpen` and `session:summary`. When the target is cleared, or moves to another host, H goes back to a watch connection.
   - **During the swap:** the group keeps its rows and its `open` state; it never shows `connecting`.
   - **Refused:** a full connection refused with `too many clients` makes the inline view's state `failed`, with that text, and H stays on a watch connection.
4. **Events (P1, P7).** Over a promoted connection the client passes `session:event`, `session:summary` and the permission and question events of the inline session to the window with `sendToWindows`, which bypasses the window gate. Events of H's other sessions are dropped for the window but still update the Remote group.
   - **The window gate** (`clientInstance.ts:249`) gets a payload-aware variant: `setWindowGate((event, payload) => …)`, add-only in `registry.ts`. While the window shows a host, events whose `sessionId` equals the inline This Mac session pass.
5. **Inline status (P9).** The local event `remote:inline { state: 'open' | 'reconnecting' | 'failed'; hostId; name; error: string | null }` is sent on every change.
   - **Lost connection:** it reconnects like 122f (1, 2, 5, 10, 30 s, and at once on wake). On the next attach the open session's log catches up in place: `sessions.events` is taken again, as `watchSessionEvents` does.
6. **Logs:** a failed routed call logs `warn` `remote` `remote call failed` with the channel and the error, as decision 1487 says.

### Part 128b: the inline view (renderer)

7. **Route (P2).** The new route `{ kind: 'remote-session', hostId: string | null, sessionId }` is handled in `App.tsx` by `RemoteSessionRoute.tsx`. It:
   - calls `remote.setInline({ hostId, sessionId })` on mount and `remote.setInline(null)` on unmount;
   - takes the summary from the host's `RemoteOpenGroup` (or from the forwarded `session:summary`);
   - renders the existing `SingleSession` view.
   It is never a space tab or a split pane, and it is never checked against the overview's `summaries`.
8. **Badge (P5).** `RemoteBadge.tsx` shows `● <name>` (`● This Mac` for `hostId === null` while the window shows a host) in the session header next to the title, through a prop of `SingleSession`.
   - **Reconnecting:** `● <name> · Reconnecting…`.
   - **Failed:** `<name> is not reachable.` with `Retry` (`remote.retryWatch`). For `too many clients` it shows the refusal text instead.
   - **Not attached:** while the inline state is not `open`, send, answer, stop and the setters are disabled with the tooltip `Not connected to <name>.`. The draft stays.
9. **Opening without switching (P4, P8).** A click on a Remote section row opens the route `remote-session` for that host's session. So do a NEEDS ME row of a remote session, a quick-switcher hit and a `remote:open-session` notification click.
   - **The window's own side:** a session of the side the window shows opens as a normal `session` route, as today.
   - **What goes away:** the 127c switch-and-open path (`claunes.openAfterSwitch`, the inline draft question) is removed.
10. **Own lists (P4, P5):**
    - **NEEDS ME:** it adds the needs-you sessions of every `open` Remote group, sorted together with your own by the NEEDS ME order. Each row carries a small host label `<name>` after the title.
    - **Quick switcher:** it also finds the sessions of every `open` group, with the same label.
    - **Rows of the side the window shows:** they get no label.
11. **README:** the "Remote hosts" section gets a paragraph on inline sessions, the badge and the own-list rows.

### Added after the 128a review (2026-12-01)

The 128a review (LAND) found two gaps that belong to 128b. They are not product choices, so they are not P-items.

12. **Inline summaries never mix with the window's own list.** Today 128a forwards the inline session's `session:summary` with `sendToWindows` (`src/main/remote/inline.ts:139`), and the This Mac inline session's summary passes the payload-aware gate (`inline.ts:349-355`). Every renderer listener of `session:summary` then takes it as one of the window's own sessions: `OverviewProvider.tsx:148-151`, `brain/doneStore.ts`, `spaces/useSpaces.ts`, `spaces/useSpaceChanges.ts` and `schedules/ScheduleScreen.tsx`. The remote session would then show in the local tree, NEEDS ME and the switcher as a local one.
    - **The fix, in `src/main/remote/inline.ts`:** a summary of the inline session, from either side, reaches the window only as the new local event `remote:inline-summary` (`SessionSummary`; contracts add-only, `EVENT_LOCAL`), never as `session:summary`. The gate drops `session:summary` of the This Mac inline session while the window shows a host. Other events of the inline session (`session:event`, `session:tasks`, `terminal:data`, `files:changed`) stay as they are.
    - **The view:** `RemoteSessionRoute` reads its summary from the host group and from `remote:inline-summary`.
13. **The log is taken again after a reconnect** (rule 5, decision 1510). `watchSessionEvents` in `src/renderer/src/chat/useSessionEvents.ts:37-43` takes the snapshot again on `remote:status` going reconnecting to attached. For an inline session it does the same on `remote:inline` going `reconnecting` to `open`.
14. **Two 128a behaviours the route must respect:**
    - `remote.setInline` with the host the window shows is a silent no-op (`inline.ts:98`), so the route always clears with `setInline(null)` before it sets a new target.
    - A prune (the host removed, or it becomes the shown side) clears the target without a `remote:inline` event (`inline.ts:142-151`), so the route never waits for one after a detach or a removal. It falls back to a normal `session` route, or to Home, when its host disappears from `remote.open()`.
    - 128a also sends `remote:inline` `failed` with `<name> is not reachable.` after 4 failed full tries in a row (about 18 s, `watch.ts:17`), while the tries go on (decision 1510).

## Interfaces

```ts
// src/shared/contracts.ts (add-only), class local (remote:*)
remote: { setInline(target: { hostId: string | null; sessionId: SessionId } | null): Promise<void> }
events: 'remote:inline': { state: 'open' | 'reconnecting' | 'failed'; hostId: string | null; name: string; error: string | null }

// src/main/ipc/registry.ts (add-only): the gate may look at the payload
export function setWindowGate(gate: ((event: string, payload?: unknown) => boolean) | null): void

// renderer route
{ kind: 'remote-session'; hostId: string | null; sessionId: SessionId }
```

## Decisions

- P1 = decision 1502 (waldo, 2026-12-01): the calls of an inline session go over the existing per-host background connection. It is promoted to a full client (one of the host's 4 places) while one of that host's sessions is open, and drops back to watch-only after. Because a role is fixed at hello, promotion reconnects as a full client.
- P2 = decision 1503 (waldo, 2026-12-01): a remote session opens as its own single view only, never as a tab in a space workspace or in a split pane.
- P3 = decision 1504 (waldo, 2026-12-01): an inline remote session can do everything that works while attached (122e). Finder, VS Code, the built-in browser and logins are off with `Not available on <name>.`
- P4 = decision 1505 (waldo, 2026-12-01): the other Mac's sessions also show in your own NEEDS ME and the quick switcher, labelled with their Mac. A click opens them inline.
- P5 = decision 1506 (waldo, 2026-12-01): the marker is a header badge `● <name>` next to the title, plus a host label on the rows of that session in NEEDS ME and the quick switcher.
- P6 = decision 1507 (waldo, 2026-12-01): the host switch stays, for what concerns the other Mac as a whole: new sessions, its spaces, accounts and schedules.
- P7 = decision 1508 (waldo, 2026-12-01): symmetric. While attached to the mini, a This Mac session opens inline too (`● This Mac`), and its calls and events stay local.
- P8 = decision 1509 (waldo, 2026-12-01): a notification click for a remote session opens it inline, without switching.
- P9 = decision 1510 (waldo, 2026-12-01): on a lost connection the badge reads `● <name> · Reconnecting…`, sending and answering are disabled with `Not connected to <name>.`, the draft stays, and the log catches up in place. If the Mac stays unreachable: `<name> is not reachable.` with `Retry`.
- P10 = decision 1511 (waldo, 2026-12-01): starting a new session on another Mac without switching is not in this slice.
- P11 = decision 1512 (waldo, 2026-12-01): two parts in order, 128a the routing and promotion (main) and 128b the inline view, badge and lists (renderer), then release 0.19.5.
- This slice changes decision 1492 (a click switched the window) and narrows decision 1421: one window still shows one Mac as its own side, but it can open single sessions of another Mac inline.

## Tests (Red first)

Part 128a:
- `tests/remoteInlineRoute.test.ts` (unit, fake clients):
  - with the inline target `{ hostId: 'h1', sessionId: 's1' }`, `sessions.send('s1', …)` goes to h1's connection and `sessions.send('s2', …)` follows the old rules;
  - an `off` channel with `s1` rejects `Not available on Mini.`;
  - while attached to h1 with the inline target `{ hostId: null, sessionId: 'l1' }`, `sessions.send('l1', …)` stays local;
  - the payload-aware gate passes `session:event` of `l1` while attached and drops it for another id;
  - `setInline(null)` stops all routing.
- `tests/remoteInlinePromote.test.ts` (fake host over the fake ssh child, as the 127b tests; never a fake clock stepped onto a retry time):
  - setting the inline target on h1 ends the watch child and opens a full one (hello without `role`) while the group stays `open`;
  - clearing it goes back to watch;
  - moving the target from h1 to h2 promotes h2 and demotes h1;
  - `too many clients` gives `remote:inline` `failed` and keeps the watch connection;
  - a lost full connection gives `reconnecting`, then `open`, and the log is taken again;
  - only the inline session's events reach the window.
- Mutation M-a: drop the session-id check, so every call goes to the host. "`sessions.send('s2', …)` follows the old rules" must fail.

Part 128b:
- `tests/remoteInlineView.test.ts` (model and source checks, as the renderer tests are):
  - a Remote row of another host opens the route `remote-session` and no switch (no `remote.attach`, no `claunes.openAfterSwitch`);
  - a row of the shown side opens a `session` route;
  - the route calls `setInline` on mount and `setInline(null)` on unmount;
  - the badge text for open, reconnecting and failed, and `● This Mac` while attached;
  - actions are disabled with `Not connected to <name>.` when not open;
  - NEEDS ME merges the remote needs-you rows in NEEDS ME order with the label;
  - the quick switcher finds remote sessions with the label;
  - a `remote:open-session` opens inline;
  - the route is never judged `missing`.
- `tests/remoteInlineView.test.ts` (added):
  - a `session:summary` of the inline session never reaches the overview's own list, because main sends it only as `remote:inline-summary`. Test in main with the inline registry, and in the renderer by checking that `OverviewProvider` never sees it;
  - `remote:inline` going reconnecting to open takes `sessions.events` again for the inline session;
  - the route calls `setInline(null)` before a new target, and falls back when its host leaves `remote.open()`.
- Mutation M-b: let a Remote row click call `remote.attach` again. "a Remote row of another host opens the route remote-session and no switch" must fail.

## Smoke

Two test copies, the fake SDK and `scripts/fake-ssh.sh`, scratch homes, `Test-*` names. The host has 2 Claunes sessions, one waiting.

1. **Open inline:** on the client (This Mac), click the waiting row under Remote. The window stays on This Mac, the session opens with `● Test-Mini` in its header, and NEEDS ME shows it labelled `Test-Mini`.
2. **Use it:** answer its permission card from the client. The host session continues.
3. **Lost connection:** stop the host. The badge shows `Reconnecting…` and Send is disabled. After the restart it catches up.
4. **Symmetric:** attach the client to Test-Mini, then open a This Mac session from the Remote section. It opens inline with `● This Mac`.

Stop only the pids you started.

Manual steps for waldo, after 0.19.5 on both Macs:
1. Click a mini session under Remote. It opens with `● MacMini1`, and the window stays on This Mac.
2. Answer or send in it.
3. Close the lid, reopen it, and check the catch-up.

## Files

- **128a owns:** `src/main/remote/inline.ts` and its two tests.
- **128b owns:** `RemoteSessionRoute.tsx`, `RemoteBadge.tsx`, `inlineModel.ts` and `tests/remoteInlineView.test.ts`.
- **Named edits:** in the frontmatter. `src/shared` is add-only.

## Done when

Both STATUS rows are `done`, each part had a LAND from `claunes-reviewer`, and 0.19.5 is released and installed on both Macs.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
