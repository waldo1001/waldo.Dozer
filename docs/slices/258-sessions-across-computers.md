---
slice: 258
title: Sessions talk across computers
parts: 258a, 258b, 258c, 258d, 258e, 258f, 258g, 258h
depends: 121, 175, 215, 232, 243
notWith:
owns.258a: src/shared/remoteLinks.ts, src/main/remote/peers.ts, src/main/remote/linkCalls.ts, src/main/remote/peersInstance.ts, tests/linkRefs.test.ts, tests/remotePeers.test.ts, tests/remoteLinkCalls.test.ts, tests/remoteLinksSwitch.test.ts
edits.258a: src/shared/sessionLinks.ts, src/shared/nestedSessions.ts, src/shared/contracts.ts, src/main/remote/host.ts, src/main/remote/watch.ts, src/main/remote/client.ts, src/main/remote/hostInstance.ts, src/main/remote/watchInstance.ts, src/main/remote/clientInstance.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, CLAUDE.md, docs/slices/STATUS.md, docs/DEVELOPMENT.md
owns.258b: src/main/sessionLinks/remoteServe.ts, src/main/sessionLinks/remoteNotices.ts, tests/remoteServeMessages.test.ts, tests/remoteNoticesStore.test.ts, tests/sessionsRemoteReceive.test.ts
edits.258b: src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessionLinks/messages.ts, src/main/remote/peersInstance.ts, src/main/remote/linkCalls.ts, src/main/remote/host.ts, src/main/remote/watch.ts, src/main/remote/client.ts, src/main/remote/peers.ts, src/shared/remoteLinks.ts, tests/remotePeers.test.ts, tests/remoteHost.test.ts, tests/remoteWatchClient.test.ts, tests/remoteClient.test.ts, docs/slices/STATUS.md
owns.258c: tests/sessionsRemoteSend.test.ts, tests/sessionsRemoteList.test.ts, tests/sessionsRemoteNoticeIn.test.ts
edits.258c: src/main/sessions/manager.ts, src/main/sessionLinks/server.ts, src/main/sessionLinks/remoteServe.ts, src/main/sessions/devFakeSdk.ts, src/main/sessionLinks/instance.ts, src/main/sessions/singleton.ts, tests/sessionMessagesManager.test.ts, tests/sessionMessagesServer.test.ts, tests/nestedServer.test.ts, tests/sessionLinksChromeNote.test.ts, DECISIONS.md, CLAUDE.md, docs/slices/STATUS.md
owns.258d: tests/sessionLinksRemoteRead.test.ts, tests/sessionLinksRemoteWait.test.ts
edits.258d: src/main/sessionLinks/service.ts, src/main/sessionLinks/instance.ts, src/main/sessionLinks/remoteServe.ts, src/main/sessions/manager.ts, src/main/remote/peers.ts, tests/remotePeers.test.ts, docs/slices/STATUS.md
owns.258e: tests/sessionsRemoteStart.test.ts, tests/remoteServeStart.test.ts
edits.258e: src/main/sessions/manager.ts, src/main/sessionLinks/server.ts, src/main/sessionLinks/service.ts, src/main/sessionLinks/instance.ts, src/main/sessionLinks/remoteServe.ts, src/main/assistant/targets.ts, tests/linkedSessionsServer.test.ts, tests/nestedServer.test.ts, tests/remoteServeMessages.test.ts, docs/slices/STATUS.md
owns.258f: tests/sessionsRemoteProviders.test.ts
edits.258f: src/main/sessions/codex/linkTools.ts, src/main/sessions/copilot/translate.ts, src/main/sessions/manager.ts, src/main/codex/devFakeCodex.ts, src/main/copilot/devFakeCopilot.ts, docs/slices/STATUS.md
owns.258g: tests/operatorReachRemote.test.ts, tests/operatorsRemoteSpaces.test.ts, tests/assistantRemoteStart.test.ts
edits.258g: src/shared/contracts.ts, src/shared/operatorReach.ts, src/main/operators/service.ts, src/main/operators/reach/actions.ts, src/main/operators/reach/server.ts, src/main/operators/reach/spaces.ts, src/main/operators/providers/tools.ts, src/main/assistant/server.ts, src/main/assistant/actions.ts, src/main/sessions/manager.ts, src/main/ipc/remote.ts, src/shared/remoteClasses.ts, src/shared/remoteLinks.ts, src/main/operators/reach/instance.ts, src/main/operators/reach/port.ts, src/main/operators/store.ts, src/main/assistant/instance.ts, src/main/ipc/operators.ts, src/main/remote/peersInstance.ts, src/main/sessions/devFakeSdk.ts, tests/remoteServeStart.test.ts, docs/slices/STATUS.md
owns.258h: src/renderer/src/remote/LinksSwitch.tsx, tests/remoteLinksCards.test.ts, tests/remoteLinksView.test.ts, tests/operatorsRemoteSpacesView.test.ts
edits.258h: src/renderer/src/chat/dozerToolCard.ts, src/renderer/src/nested/NestedMessage.tsx, src/renderer/src/sessionLinks/openSessionLink.tsx, src/renderer/src/sessionLinks/SessionLinkProvider.tsx, src/renderer/src/sessionLinks/remarkSessionLinks.ts, src/renderer/src/chat/Markdown.tsx, src/renderer/src/remote/RemoteHostsCard.tsx, src/renderer/src/operators/reach/SpacesList.tsx, src/renderer/src/operators/reach/model.ts, src/renderer/src/chat/codex/codexCardView.ts, src/renderer/src/chat/copilot/copilotCardView.ts, src/main/sessions/codex/translate.ts, tests/codexNestCard.test.ts, tests/copilotNestCard.test.ts, tests/sessionMessagesCards.test.ts, tests/codexTranslate.test.ts, src/main/operators/store.ts, src/main/operators/service.ts, tests/operatorsRemoteSpaces.test.ts, docs/user/linking-sessions.md, docs/user/remote.md, docs/user/operators.md, CHANGELOG.md, docs/slices/STATUS.md
---

# Slice 258: Sessions talk across computers

`queued`. Released by waldo 2026-12-31 (decisions 2794-2814, P1 to P21 in order). Depends on: 121 (messages between sessions), 175 (linked sessions), 215 (remote operators), 232 (mark started sessions done), 243
(Auto passes on); all done. Decisions: 368, 370, 599, 1381-1398, 1417-1441, 1493-1510, 1968-1985, 2400-2429 stand, except that P6 revises 1385
and P9 revises 1975 for another computer, and P7 widens 1497. Owns: see the frontmatter. Eight parts, strictly in order (P19), because most edit
`src/main/sessions/manager.ts`.

## Goal

Today the link tools of a session (`list_sessions`, `send_to_session`, `read_session`, `wait_for_session`, `start_session`, `list_spaces`,
`list_profiles`, `mark_session_done`) only know the sessions of the computer they run on. Afterwards they also reach the sessions of every
connected computer, in both directions: a laptop session messages a session on the Mac mini, the mini session can message back, and each gets
the "turn finished" notice of the other. A session on another computer is named by a link that carries the computer:
`dozer://session/<id>@<computer>`. Operators and the Assistant get the same reach, and an operator's list of spaces can hold spaces of another
computer.

Out of scope, by name: schedules that run on another computer (`schedule_prompt` stays this computer, P14); nested sessions on another computer
(a start with a `computer` needs a `space`); the Agents view and its sparks for calls to another computer; answering another computer's
question or permission card; attachments in a message; a third connection (P7); hosting on Windows (a PC stays a client); any change to how a
window attaches to a host.

## Words

- **Computer**: another Dozer that this one is connected to over a remote connection of slice 122 or 127, as host or as client.
- **Name of a computer**: what this computer calls it (B2). It is local: the laptop calls the mini by its Remote hosts label, the mini calls
  the laptop by the name the laptop announced.
- **Link call**: one `invoke` frame with a channel `links:<method>` and its `result`, in either direction over an existing connection.

## Verified against the code (2026-12-31, 05e84ad)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A host refuses a client whose `protocol` or `appVersion` differs | `src/main/remote/host.ts:160-169` (`onHello`) | Both sides of a connection always run the same code: no protocol number change and no fallback for an older peer |
| A host also refuses a test copy from a real copy and the reverse | `host.ts:161` | A test copy never reaches real sessions; nothing to add |
| `hello` carries the sender's own name in both directions | `src/shared/remote.ts:17`, `host.ts:167`, `watch.ts:318` | The announced name of B2 exists; `watch.ts` and `client.ts` only have to keep it |
| This computer's announced name is the hostname without `.local` | `clientInstance.ts:123` (`thisMacName`), `hostInstance.ts:38` (`hostName`) | B2.2 uses these as they are |
| A Remote hosts label is 1 to 40 characters, unique ignoring case, any characters | `src/main/remote/hosts.ts:14`, `:51-55` | A name in a link must be encoded (B1.2) |
| A watch connection may only call `sessions:listOpen` and `operators:list` | `host.ts:45`, `:179` | P7: `links:*` is handled before this check |
| A host answers a channel only when `classOf` says `forwarded`, and `classOf` throws for a name that is no `DozerApi` method | `host.ts:180-186`, `src/shared/remoteClasses.ts:66-72` | `links:*` is handled before `classOf`; it joins no list of `remoteClasses.ts` |
| A host drops a client that sends any frame but `ping` and `invoke` after hello | `host.ts:206-219` | 258a adds `result` (the answer to a call the host made) |
| A watch or full connection treats any frame it does not know as a lost connection | `watch.ts:371-420` (`default: return connFailed`) | 258a adds `invoke` from the host |
| `watch.invoke` rejects unless the connection is full | `watch.ts:671-678` | 258a adds `watch.link`, allowed on a watch connection too |
| While the window shows a host, the watch has no connection to that host | `watch.ts:617-618` (`want` leaves the shown host out) | Link calls to the shown host go over the attach client (`client.ts:626`) |
| The attach client rejects frames a host should not send | `client.ts:376-411` | 258a adds `invoke` from the host there too |
| Answers over 1 MiB cross in `result-part` frames, host to client only | `host.ts:172-178`, `watch.ts:446-474` | A client answers a link call in one `result` frame; B3.6 caps it |
| A link is `dozer://session/<id>`; in running text the id must not run on into `[0-9A-Za-z_-]`; `@` passes that check | `src/shared/sessionLinks.ts:15-18` | Without a change `findSessionLinks` reads `...<id>@Mini` as a local link: B1.5 excludes it |
| `parseSessionLink` matches only the whole string | `sessionLinks.ts:38-41` | A link with a computer answers "That is not a session link" until B1.3 |
| The header line is one regular expression ending in the link | `src/shared/nestedSessions.ts:34` | B1.6 lets the link carry the computer; the words stay |
| The link tools are built per launch with the reader id fixed | `src/main/sessionLinks/server.ts:76-164` | New arguments are added to the same tools |
| `sendToSession` does checks, card, grant, delivery in one function | `manager.ts:2281-2385` | 258c adds a branch at the top for a link with a computer |
| The card is skipped only inside one account, by the session grant or the account switch, under the brake | `manager.ts:2304-2310` | P3, P6: for another computer the account is not compared |
| An Assistant chat always gets the send card and no session grant | `manager.ts:2303`, `:2326` | Stands for another computer (B6.5) |
| The end of a turn tells `notifySenders`; a waiting receiver queues in `pendingMessages` | `manager.ts:2364-2379`, `:2432-2468`, `:4137-4142` | 258b adds a second set and a field for senders on another computer |
| A handover moves `notifySenders` to the continuation | `manager.ts:1760` | 258b moves the new set at the same place |
| `deliverToSender` queues, sends or logs by the sender's status | `manager.ts:2472-2496` | 258c reuses its tail for a notice that arrives from another computer |
| `listSessions` lists open folder sessions, newest first, at most `LIST_MAX` (50) | `manager.ts:2499-2529`, `nestedSessions.ts:22` | P18: the same list answers a call from another computer |
| Grants are rows `(reader_id, target_id)` with no foreign key | `src/main/db/migrations/009_session_links.ts:11` | A grant on a session of another computer is stored by its id; no migration |
| `LinkService.check` refuses a link `parseSessionLink` cannot read, and checks grants through `chain` | `src/main/sessionLinks/service.ts:63-80` | 258d adds the branch for a computer before it |
| `reasonToStop` is a private method of `LinkService` | `service.ts:157-169` | 258d exports it as a pure function so the other computer can run it |
| `startLinked` resolves the target, checks the cap, asks the card, starts with a `peer` header and grants read | `manager.ts:2017-2108` | 258e adds `startLinkedRemote` beside it |
| `startedMode` gives `auto` or `default` from the starter | `manager.ts:480` | P11: the word crosses in `links:start` |
| `markStartedDone` checks `parentSessionId` and `linkedFromSessionId` against the starter's chain | `manager.ts:997-1028` | 258e passes the chain of a starter on another computer in the call |
| `listSpacesText`, `listProfilesText`, `resolveTarget` are pure over `TargetDeps` | `src/main/assistant/targets.ts:38-90` | They answer `links:spaces`, `links:profiles`, `links:target` unchanged |
| An operator's space is `{ path, alwaysAllow, addedAt }`; at most 20 | `src/shared/contracts.ts:266-270`, `src/shared/operatorReach.ts:22` | 258g adds an optional `computer` |
| `startFromOperator` finds the entry by path, checks the limit, asks unless `alwaysAllow` | `manager.ts:2137-2230` | 258g adds the branch for an entry with a computer |
| `startFromAssistant` always asks and has a cap of its own | `manager.ts:3526-3540` | 258g adds the branch; the card stays |
| Codex and Copilot get the link tools from `linkToolSpecs` and `call` | `src/main/sessions/codex/linkTools.ts:12`, `:100-107`, `:154-168`, `:199-210` | 258f adds the argument there |
| The dev fake SDK calls `send` and `list` on `tell <link>|<message>` and `list sessions` | `src/main/sessions/devFakeSdk.ts:635-637` | The smoke uses them; `\S+` already takes a link with `@` |
| A test copy reaches a host only through `DOZER_REMOTE_SSH`, and `scripts/fake-ssh.sh` joins stdin and stdout to `DOZER_FAKE_SSH_SOCKET` | `src/main/remote/ssh.ts:44-47`, `scripts/fake-ssh.sh:1-7` | The smoke recipe of slice 215 holds |
| A click on a session link looks the id up in `api.sessions.list()` and does nothing for an unknown id | `src/renderer/src/sessionLinks/SessionLinkProvider.tsx:14-25` | 258h adds the branch for a computer |
| A row of the Remote section opens the route `remote-session` with `{ hostId, sessionId }` | `src/renderer/src/remote/RemoteSection.tsx:17`, `:51`, `src/renderer/src/App.tsx:40` | The same route opens a clicked link (B12.3) |
| `AppSettings.remoteHost` is read, validated and stored in three places | `contracts.ts:811`, `appSettings/store.ts:15`, `:76`, `:87`, `appSettings/validate.ts:58-60` | `remoteLinks` follows the same three places |

Not verified, and so a step of the slice: a real ssh between two Macs and a Windows PC carrying calls in the host-to-client direction (the
transport is the same byte stream that already carries events that way; `docs/SDK-FACTS.md:1321-1326`). It is manual step M1 and M2; the coder
proves the code on `tests/remoteFakeChild.ts` and `scripts/fake-ssh.sh` only.

## Behaviour

### B1. Links with a computer (`src/shared/sessionLinks.ts`, `src/shared/nestedSessions.ts`, 258a)

1. Form: `dozer://session/<id>@<token>`. Without `@<token>` a link means a session of the computer that reads it, as today.
2. `encodeComputer(name)`: `encodeURIComponent(name)`, then each of `. ! ~ * ' ( )` as `%XX` in upper case. A token so holds only
   `[A-Za-z0-9_-]` and `%XX`. `decodeComputer(token)` is `decodeURIComponent`, `null` when that throws or the result is empty.
   `TOKEN = '(?:[A-Za-z0-9_-]|%[0-9A-F]{2})+'`.
3. `parseSessionRef(text)`: the whole string is a link, with or without `@<token>`; gives `{ id, computer }` with `computer` the decoded name or
   `null`. A token that does not decode gives `null` for the whole call. `parseSessionLink` is unchanged (a link with a computer still gives `null`).
4. `sessionRefOf({ id, computer })`: `sessionLinkOf(id)` plus `@${encodeComputer(computer)}` when `computer` is not `null`.
5. In running text: `findSessionLinks` gets one more negative lookahead after the id, `(?!@(?:[A-Za-z0-9_-]|%[0-9A-F]{2}))`, so it returns only
   links without a computer. `findSessionRefs(text)` returns every link, `{ id, computer }`, unique by id and lower-cased computer, in order of
   appearance. After a token the same "must not run on" rule holds: the token ends at the first character that is not part of `TOKEN`.
6. Header (`nestedSessions.ts`): `NestedFrom` gains `computer?: string`. `HEADER` ends in `([0-9a-f-]{36})(?:@(TOKEN))?$`; `parseNestedHeader`
   sets `computer` to the decoded token when present; `nestedHeader` appends `@${encodeComputer(from.computer)}` when set. The three words
   (`From parent session`, `From nested session`, `From session`) do not change. A header without a computer parses and prints as today.
7. Crossing (`toWire`, `fromWire`, P5). `SENDER_TOKEN = '%00'`. `toWire(text, peer)` rewrites every link in `text`: a link whose computer equals
   `peer` ignoring case loses its `@<token>`; a link without a computer gets `@%00`; any other link is left as it is. `fromWire(text, peer)`
   rewrites every link whose token is exactly `%00` to `@${encodeComputer(peer)}` and leaves the rest. `decodeComputer('%00')` is treated as no
   name: `parseSessionRef` of a link ending in `@%00` gives `null`. Every text that leaves a computer in a link call or its answer goes through
   `toWire(text, <the name of the other computer here>)` and every text that arrives through `fromWire` with the same name; B3.5 names the fields.

### B2. The computers this one can reach (`src/main/remote/peers.ts` pure, `peersInstance.ts` wiring, 258a)

1. A **source** is one live connection that carries link calls: (a) per Remote hosts entry, the watch or full connection of `watch.ts` in phase
   `live`, or, for the host the window shows, the attach client while its state is `attached`; (b) per client connected to this computer's host
   socket (watch or full), after its hello.
2. Name of a source: kind (a) the entry's label; kind (b) the name the client announced in hello (P17). Each source also has `announced`: for
   (a) the name the host sent in its hello (`watch.ts` and `client.ts` keep it), for (b) the same as its name.
3. `resolvePeers(sources)`, in this order: every kind (a) source is reachable under its label. Kind (b) sources are taken newest first
   (`since`; decision 2819): one whose `announced` equals, ignoring case, the `announced` of a reachable kind (a) source or of a newer kind (b)
   source is the same computer and is dropped (so a computer that connected again is reached over its new connection at once); one whose name equals, ignoring case, the label of a reachable source is a **clash** and is not reachable; any
   other is reachable under its name.
   A kind (b) source with the name of a Remote hosts entry that has no live connection counts as that entry: one row, `connected: true`; only a
   reachable entry makes a clash, so when the entry's own computer connects the other one becomes a clash (decision 2818).
4. `computers()`: one `LinkComputer` per Remote hosts entry in the order of Settings (`connected` true when it has a source), then the
   reachable kind (b) computers by name, then one per clash with `connected: false` and
   `note: 'Two connected computers are called "<name>". Only the first can be reached.'`
5. `find(name)`: the reachable computer whose name equals `name` ignoring case; its name as stored (the casing of the label), or `null`.
6. `nameOf(sourceKey)`: the name under which an incoming call of that connection is served: the name of the reachable computer it belongs to
   (for a dropped kind (b) source: the label of the kind (a) source it equals, or the name of the newer kind (b) source); `null` for a clash.
7. `onUp(listener)`: called with the name each time a computer becomes reachable (a first source, or again after none). From 258b also
   when its connection changes (B4.8, decision 2816).

### B3. Link calls on the connections (`src/main/remote/linkCalls.ts`, `host.ts`, `watch.ts`, `client.ts`, 258a)

1. A call is `{ t: 'invoke', id, channel: 'links:<method>', args: [payload] }`, answered `{ t: 'result', id, ok: true, value }`. Methods:
   `list`, `peek`, `send`, `notices`, `read`, `waitCheck`, `spaces`, `profiles`, `target`, `start`, `countStarted`, `markDone` (B4 to B10). 258a
   ships the transport and answers every method `{ text: 'Not available yet.', isError: true }` until its part lands.
2. Host, incoming (`host.ts` `onInvoke`): a channel that starts with `links:` is handled first, before the watch check and before `classOf`,
   for watch and full clients alike: `value = await deps.links(clientKey, method, payload)`. Without `deps.links` the answer is
   `{ ok: false, error: 'Not available from another computer.' }`.
3. Host, outgoing: `RemoteHost.call(clientKey, method, payload): Promise<unknown>` writes an `invoke` to that client with an id of its own
   counter per client (from 1). `onFrame` accepts `result` from an attached client and settles that call; an unknown id is ignored. A client
   that goes away rejects its calls with `The connection to <name> was lost.` `RemoteHost.peers()` lists the attached clients:
   `{ key, name, since }`.
4. Client, incoming (`watch.ts` and `client.ts` `onFrame`): an `invoke` with a `links:` channel runs `deps.onLinkCall(hostEntry, method,
   payload)` and writes its `result`; an `invoke` with any other channel is answered `{ ok: false, error: 'Not available from another
   computer.' }`. Neither is a lost connection.
5. Client, outgoing: `RemoteWatch.link(hostId, method, payload)` works on a watch or full connection in phase `live` (else rejects
   `Not connected to <name>.`); the attach client uses its `invoke('links:<method>', [payload])`. Texts: every string field named `text`,
   `message`, `prompt` or `title` of a payload goes through `toWire` before the write and `fromWire` after the read, on both sides, with the
   name of the other computer here (`linkCalls.ts` `outgoing` and `incoming` do it, so no handler does).
6. Limits: a call waits `LINK_CALL_TIMEOUT_MS` (30,000) and then rejects `<name> did not answer.`; a client's answer over 1 MiB is replaced by
   `{ ok: false, error: 'The answer is too large.' }`.
7. The switch (P15): `AppSettings.remoteLinks`, default `true`. Off: every incoming call but `notices` is answered with the value
   `{ off: true }`, on host and client side. The caller turns that into the refusal
   `<name> does not let other computers reach its sessions. Turn on "Let sessions on my other computers reach sessions here" in its Settings.`
   Outgoing calls of this computer are not affected. An arriving turn notice starts a turn then only as the answer to an earlier send (B6.7,
   decision 2822).
8. A call from a clash (B2.3) is answered
   `{ text: 'This computer cannot tell your computer apart from another one with the same name.', isError: true }`.
9. `RemoteLinksPort` (Interfaces) is what the manager and the link service get: `computers`, `find`, `call`, `onUp`. `call` rejects
   `No computer called "<name>" is connected. Call list_sessions to see the connected computers.` for a name `find` does not know.

### B4. Receiving a message (`src/main/sessionLinks/remoteServe.ts`, `manager.ts`, 258b)

`from` below is the name of the calling computer here (`nameOf`); it comes from the connection, never from the payload.

1. `links:peek` `{ id }`: `manager.messageReceiver` without the "itself" check (`manager.peekForRemote(id)`): follows continuations, then the
   refusals of `manager.ts:2269-2273` with their texts. Success: `{ id, title, accountLabel, provider, projectPath }` (`provider` is
   `Claude`, `Codex` or `Copilot` from `providerWord`).
   With `{ id, read: true }` (258d, decision 2823; the peek before a read card, B7.1): exactly the session `links:read` would read, with no
   continuation and no Done or chat refusal. Success: `{ id, title, accountLabel, provider }`, the title masked; what `links:read` answers
   `GONE`, this answers `GONE`. Any other value of `read` is a send's peek.
2. `links:send` `{ id, senderId, senderTitle, message }`: `manager.receiveFromRemote(from, input)`:
   the checks of peek again; `message` trimmed must be 1 to `MESSAGE_MAX` characters (`Give a message of 1 to 20000 characters.`) and is passed
   through `redact` again; `senderTitle` is masked, put on one line and cut at `REMOTE_TITLE_MAX` (200) characters, never splitting one
   (decision 2820); the text is `nestedHeader({ direction: 'peer', sessionId: senderId, title: senderTitle, computer: from })` plus a line
   break and the message; then the table of slice 121 B6.3 with the same three result texts, where the link is the receiver's own plain link
   (it crosses as B3.5 says). No card is shown here and no grant is written here (the card was the sender's).
3. A queued entry is `{ senderId, text, remote: from }` in `pendingMessages`. `deliverMessage` and `armSender` get the entry: for a remote one
   `receiver.notifyRemote.add(`${from}\n${senderId}`)` instead of `notifySenders`. `LiveSession.notifyRemote: Set<string>` is new, memory only,
   and moves with `notifySenders` at `manager.ts:1760`.
4. End of the turn (`publish`, beside `manager.ts:4137`): for each entry of `notifyRemote`, once the status is not busy, the set is cleared and
   `deps.remoteNotices.push(from, { id: randomUUID(), senderId, kind: 'turn', text })` with
   `text = renderMessageNotice(told, 'peer', redact(outcome), receiver.events)` (outcome as `deliverToSender` computes it). `told` carries the
   receiver's id and its title masked and on one line (U+2028 and U+2029 too); the last reply is masked by `lastReply`. The composed text is
   never masked again, because that can mask the session link in the header.
5. A dropped queue entry of a remote sender (`settleMessages`, status done, stopped or failed): `push(from, { ..., kind: 'info', text:
   renderNotDelivered(title, status) })`.
6. `remoteNotices.ts` (`RemoteNoticeStore`, memory only, P8): `push(peer, notice)` appends to the list of `peer` (lower-cased key); over
   `REMOTE_NOTICES_MAX` (200) the oldest is dropped with one `log('warn', 'remote', 'a notice for another computer was dropped', { peer })`.
   After every push, and on `onUp(peer)`, `flush(peer)`: one `links:notices` call `{ notices }` with everything that waits; the ids in the
   answer's `taken` leave the list; a failed call leaves everything for the next flush. One flush per peer at a time. A flush asked for while one
   runs is remembered, and runs once more when that one ends. The flush of `onUp` is the exception (`flush(peer, true)`, decision 2819): it
   calls at once and supersedes the one that runs; a late answer of the old call still removes what it took, and starts nothing.
7. `links:list` `{}`: `manager.listSessionsForRemote()`: `listSessions` for a reader that is no session (no row is left out, no relation shown).
8. Decision 2816, extends B2.7: `onUp(peer)` is also called when the connection in use for a reachable computer changes (another source key, or a
   new connection under the same key), so `flush(peer)` of B4.6 runs at once after a reconnect whose old connection has not dropped yet: for a client that is so because the
   newest connection wins (decision 2819).
   `peersInstance.ts` gives an entry source a new `since` when the side that carries it changes (watch or client).
9. Decision 2817: `host.ts` `onHello` cleans the name a client announced before it keeps it: control characters (U+0000 to U+001F, U+007F to
   U+009F) removed, the result trimmed and cut at 40 characters; `Unnamed computer` when nothing is left (also when the name is no string).
   The same cleaning applies to the name a host announces, in `watch.ts` and `client.ts`, through one shared function,
   `cleanComputerName(name: unknown): string` in `peers.ts`. The cut at 40 counts code points, so it never splits a character.

### B5. Listing (`manager.listSessions`, 258c)

1. The local text is as today. When `computers()` is not empty, one block per computer follows, in its order, after an empty line:
   `On <name>:` and then that computer's answer to `links:list` (after `fromWire`, so each link reads `...@<token>`). At most 50 rows per
   computer, each block with its own `N more not shown.` (P18).
2. A computer that is not connected: `On <name>: not connected.` A clash: `On <name>: ` plus its note. A call that fails: `On <name>: ` plus the
   error text. The switch off there: the text of B3.7.
3. Calls to all computers run in parallel; the list waits for all of them (each at most 30 s).

### B6. Sending (`manager.sendToSession`, 258c)

1. `parseSessionRef(input.link)` replaces `parseSessionLink`. `null`: the old refusal with the text
   `That is not a session link. A link looks like dozer://session/<id>, or dozer://session/<id>@<computer> for another computer.`
   `computer === null`: everything as today. Else `sendToRemote`:
2. The sender check and the message check of slice 121 B4 (1 and 7), then `name = find(computer)`; `null` refuses with the text of B3.9. Then
   `links:peek`; a refusal there is the tool result. A Stop of the sender while the peek runs (the tool call's `signal` is aborted): nothing is
   sent, logged or counted, and the result is `The message was not sent: the session was stopped.`
3. Card input `{ link: sessionRefOf({ id, computer: name }), title, message: masked, computer: name }`, tool names as today. `decisionReason`:
   `Sends this message to "<title>" on <name>, on <account label> (<Provider>), in <projectPath>. It runs on that computer and that subscription, and this session may read that session afterwards.`
   Title, account label and folder come from the other computer: a peek without a string for each of them cannot be read
   (`The answer could not be read.`); each loses its bidi control characters (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069), is put
   on one line and is cut by code points, the title masked and at 200, the label at 200, the folder at 1000.
4. The card is skipped (P3, P6) when the sender is not an Assistant chat, `brake.count(pairKey) < MESSAGE_CARDLESS_MAX`, and
   `sendGrants.has(pairKey)` (`by = 'session'`) or the sender's account has `nestWithoutAsking === true` (`by = 'account'`). The receiver's
   account is not compared. `pairKey = `${senderId}>${id}@${name.toLowerCase()}``. A shown card offers `Allow for this session`
   (`offersSession: true`) unless the sender is an Assistant chat. The brake counts and resets as in slice 121 B5.8.
5. An Assistant chat as sender: always the card, no session grant, nothing counted (decision of slice 152d, D9, unchanged).
6. After the card: `links:send` with `senderTitle = sender.summary.title`, masked and on one line before it leaves. Its answer is the tool
   result. On a result that is not an error, and only when `id` is no session known on this computer (the other computer chooses it, and a grant
   names no computer; else one warn log line, no grant and no notice):
   `links.grantRead(senderId, id)`; when that grant is new, the info notice
   `This session can now read "<title>" on <name> (<account label>, <Provider>). What it reads goes to this session's subscription.`
7. `links:notices` `{ notices }` arriving here (`manager.takeRemoteNotices(from, notices)`): each id is remembered in a set of the last 500,
   kept per computer, so the full lists of several computers cannot push ids out before a resend; a known id is taken and skipped. `kind: 'turn'`: only when the first line of the text is a header with the direction `peer` whose computer is `from`
   (ignoring case); any other text is only an info line in the sender, which no model reads: no turn, no read grant, no brake reset.
   Decision 2822: with `remoteLinks` off here it also becomes only that info line unless this computer sent to that session earlier: the
   stored grants (`session_links`, so this holds after a restart) have the notice's own `senderId`, before any continuation is followed, with
   the session id of the header, and that id is no session known on this computer. This holds for every kind of receiver, chats and the
   Assistant included. The notice is taken either way. Accepted: a real reply shows only as info after a send that timed out here but arrived,
   when the receiver was continued on another account during the turn, and when the send got no grant because the id is also a session here
   (B6.6). Then the tail of `deliverToSender` (continuations of the sender, then queue, `sendNotice` or the
   info line of `renderMessageNotSent`) with the text as it arrived (never masked as a whole, as in B4.4: that can mask the link in the header). `kind: 'info'`: `this.notice(sender, 'info', text)`. A sender that is
   gone: one warn log line. The answer is `{ taken: [every id] }`.
8. Tool texts (`server.ts`): `SEND_DESCRIPTION` gets the sentence ` A link ending in @<computer> is a session on another computer.` and
   `LIST_DESCRIPTION` becomes
   `List the open Dozer sessions on this computer and on every connected computer: title, link, status, account, provider and folder. Use it to find a session to send to. It gives no access to read them.`
   `INSTRUCTIONS` gets, after its first sentence: ` A link that ends in @<computer> names a session on another computer; use the link exactly as given.`

### B7. Reading and waiting (`service.ts`, `instance.ts`, `remoteServe.ts`, 258d)

1. `LinkService.check` uses `parseSessionRef`. With a computer: `name = remote.find(computer)` or the refusal of B3.9. Then, before the
   access check and so before the `readAsk` card: an `id` that is a session known on this computer is refused with
   `That link names a session on another computer, but its id is also a session on this computer, so it cannot be read there.` (grants name no
   computer, as in B6.6; not `NO_ACCESS`, whose text tells the user to paste the link, which cannot help). Access when
   `grants.has(readerId, id)` or `sessionRead(readerId, id)`, for the exact id only (no chain: the chain lives on the other computer); else
   `NO_ACCESS`, or for a `readAsk` reader the card of `manager.askReadAccess(readerId, id, signal, { title, computer: name, accountLabel,
   provider })` after a `links:peek` `{ id, read: true }` (decision 2823; a peek refusal answers `GONE`; an answer without a string for the
   title, account label and provider, or with another `id`, is `The answer could not be read.`), so the card and the read name one session.
   The card has input `{ link, title, computer }` and the reason `Reads "<title>" on <name>, on <account label> (<Provider>). What it reads
   goes to this chat's subscription. Allow lets this chat read that session until the chat is Done.` (no folder). Title and account label
   lose their bidi controls, are put on one line and are cut as in B6.3, the title masked. A Stop during the peek or the read of `read`
   gives `Read cancelled.` and no card.
2. A typed link with a computer (`recordLinks` in `instance.ts`, through `findSessionRefs`): when `find(computer)` is not `null` or a Remote
   hosts entry has that label, `grants.add(reader.id, id, now)`, never for an `id` that is a session known on this computer (B6.6). No notice is written for it.
   From this part on a typed link with a computer also counts as the earlier send of B6.7 (decision 2822), because the user named that session.
   A link with a computer in the prompt of a schedule is such a link too: every run gets read access, without a notice (decision 2824).
3. `read`: `links:read` `{ id, before, after, entry }`; there `manager.linkSubject(id)` (none, or not a session of origin `dozer`: `GONE`), then `renderRead(subject, await
   manager.linkEvents(id), ...)`. The answer is the tool result; a text over 500,000 characters is `The answer is too large.`
4. `wait`: the loop of `service.ts:106-123` with `REMOTE_WAIT_POLL_MS` (2,000) and `links:waitCheck` `{ id, waitedMs }` in place of
   `subject`: there `stopReason(subject, waitedMs)` (the exported `reasonToStop`) gives `{ done: false }` or
   `{ done: true, text: renderWait(...) }`; no subject: the `GONE` refusal. A call that fails ends the wait with its error text as a refusal.
   A `done: false` to a call with `waitedMs` of 10 minutes or more is `The answer could not be read.`, so the loop ends.
5. `activity` (the Agents view) is not told of reads and waits on another computer.
6. Extends B4.9: `cleanComputerName` (`peers.ts`) also removes the bidi control characters of B6.3 (U+061C, U+200E, U+200F, U+202A to U+202E,
   U+2066 to U+2069) and the line and paragraph separators (U+2028, U+2029) from a computer name, before the trim and the cut.

### B8. Starting, spaces, profiles, Done (`manager.ts`, `server.ts`, `service.ts`, `remoteServe.ts`, 258e)

0. Left from 258d: Claude's `read_session` in `src/main/sessionLinks/server.ts` passes the tool call's abort signal for every session, not
   only for the Assistant's, so a Stop ends a read on another computer.
1. `start_session`, `list_spaces` and `list_profiles` get an optional `computer: z.string().optional()` (P10). `LinkService.start`: with a
   non-empty `computer` and no `space`: `Give a space with the computer. Call list_spaces with that computer.`; with both:
   `manager.startLinkedRemote`.
2. `list_spaces` without `computer`: the local text; when `computers()` holds a connected one, one more line
   `Other computers: <name>, <name>. Call list_spaces with computer to see theirs.` With `computer`: `links:spaces` `{}`, answered
   `{ text: listSpacesText(targets), isError: false, rows }` with `rows: Array<{ name, path, profile: string | null }>` of the same spaces.
   `list_profiles` the same with `links:profiles` and `listProfilesText`.
3. `startLinkedRemote(starterId, { title, prompt, space, profile?, computer }, signal)`: the starter, title and prompt checks of `startLinked`
   (`manager.ts:2019-2027`); `find(computer)`; `links:target` `{ space, profile? }`, answered `{ ok: true, space: { name, path }, profile,
   accountLabel }` or `{ ok: false, error }` from `resolveTarget`; the cap (B8.5); the card; the cap again; `links:start`.
   As built: a Stop before `links:start` is sent ends the waits for `links:target` and `links:countStarted` at once and nothing is started,
   granted, logged or shown (`The session was not started: it was stopped.`). A Stop while `links:start` runs cannot take the start back: the
   session is granted and told as any other. A folder or profile name in the target answer that cannot be shown as it is (a control, bidi or
   line separator character, over 1,000 or 200 characters, no string) is `The answer could not be read.`, so the card names exactly what is
   sent back. The title, the prompt and the starter title are masked with `redact` on both computers (decision 1392): the card and the new
   session show the masked prompt.
4. Card: input `{ title, space: path, profile, prompt, computer: name }`, `NEST_TOOL` (Codex and Copilot names as today). `decisionReason`:
   `Starts the linked session "<title>" on <name>, on the profile <profile> (<account label>), in <path>, in <mode> mode. It runs on that computer and that subscription, and this session may read it afterwards.`
   Skipped (P9) by `nestGrants.has(starterId)` (`session`) or the starter's account switch (`account`); the account there is not compared;
   `offersSession: true`.
5. Cap (P11): for a starter that is not a run, `openChildren + openLinked` plus the sum of `links:countStarted` `{ starterIds: [starterId] }`
   over every connected computer (a failed call counts 0) must stay under `NESTED_MAX_OPEN`; text as today. There `countStarted` counts the
   sessions that are not Done and whose `linkedFromSessionId` is one of the ids.
   As built (decisions 1982, 2804: one shared cap that counts the session started elsewhere): a start on this computer (`startNested`,
   `startLinked`) asks the connected computers too. It waits at most `LOCAL_COUNT_WAIT_MS` (2,000) for each answer, counts 0 for one that has
   not come, asks nobody again in the same start once it gave up on one, and ends at once on a Stop. A remote start has no short limit and
   takes its slot before the second count; a start that has no answer yet counts. Two local starts at once can still pass the cap together,
   as before this slice. The cap can also refuse a start one time too many while another start's answer is still on its way, or when an old
   count is reused after a long card; a retry asks afresh.
6. `links:start` `{ starterId, starterTitle, title, prompt, space, profile, mode }` (`mode` from `startedMode`, read again after the card as
   `manager.ts:2091` does): `manager.startForRemote(from, input)` resolves the target again (its error is the answer), then `startSession` with
   `permissionMode: mode === 'auto' ? 'auto' : 'default'`, the first message `nestedHeader({ direction: 'peer', sessionId: starterId, title:
   starterTitle, computer: from })` plus the prompt, and `{ title, linkedFromSessionId: starterId }`. Answer:
   `{ text: 'Started linked session "<title>": <its plain link>, in <space name>. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result.', isError: false, id }`.
   The caller appends ` It runs on <name>.` and grants read on `id`. That grant is never written for an `id` that is a session
   known on this computer (B6.6).
   As built: the payload also holds `accountLabel`, the one the card showed; `startForRemote` refuses with
   `The profile changed while the card was open. Call list_profiles and try again.` when the account of the resolved profile has another label.
   When nobody here knows whether it was started (`did not answer.`, a connection lost after the call left, an answer that cannot be read) the
   refusal ends `It may still have started there: call list_sessions before you try again.`; no other refusal does. Nothing removes a second
   start. `OUTCOME_UNKNOWN` in `manager.ts` matches the error texts of `watch.ts`, `client.ts`, `host.ts` and `linkCalls.ts`: whoever rewords
   one of those updates it.
7. `mark_session_done` with a link that has a computer: `links:markDone` `{ id, starterIds, starterTitle }` with `starterIds` the chain of the
   caller. There: `markStartedDone` with `starters = starterIds`, and the info line
   `Marked done by "<starterTitle>" on <from> (<link of starterIds[0] with the computer>).`
   As built, on the serving side: a starter id that is a session of that computer itself is refused by `start` (`That sender is not a session.`)
   and dropped by `countStarted` and `markDone`, and a remote `markDone` counts only `linkedFromSessionId`. So no session there can be counted
   or marked by naming its local starter.
   Known limit: which computer started a session is not checked. Another connected computer that knew the starter's id could count its linked
   session or mark it Done. All of them are the user's own computers.
8. Texts: `START_DESCRIPTION` gets ` With computer (a name from list_spaces) and space: a linked session on that computer.`;
   `SPACES_DESCRIPTION` and `PROFILES_DESCRIPTION` get ` With computer: those of that computer.`
9. Built in 258g (decision 2830): at most `REMOTE_WORKING_MAX` (10, in `src/shared/remoteLinks.ts`) sessions started from other computers are
   working here at the same time, all computers together. Counted are the sessions of origin `dozer` whose `linkedFromSessionId` is no session
   known here and whose status is `working` (a session that is `waiting` for the user is not working). A start asked for by a scheduled run
   counts as any other. No database change. `startForRemote` checks it before anything is created, and a start that is being made takes its
   place at once, so several at once cannot pass it together. The refusal is
   `This computer already runs 10 sessions started from other computers. Try again when one of them has finished.` It is an answer of the other
   computer: the asking side shows it as it is, without the "It may still have started there" sentence.

### B9. Codex and Copilot (`codex/linkTools.ts`, `copilot/translate.ts`, 258f)

The three specs of B8.1 get the property `computer: { type: 'string' }`; `LinkToolDeps.start`, `listSpaces` and `listProfiles` get it as a last
optional argument and `call` passes it on; the descriptions take the sentences of B6.8 and B8.8. The card tool names (`CodexStartSession`,
`CodexSendToSession`, `CopilotStartSession`, `CopilotSendToSession`) do not change. The dev fakes of both providers pass a `computer` on the
trigger words they already have. Proven on the fakes only, like slices 78, 83 and 121b.

As built: a `computer` that is not a string is refused with `computer is text.`; an empty one is no computer and an unknown one is refused as
for Claude. A Stop ends `list_sessions` (with a computer connected) and `list_spaces` / `list_profiles` with a computer with
`List cancelled.`. A Stop while `links:peek` of a send runs ends the send at once with the text of B6.2, for Claude senders too. The dev fakes
take ` on <computer>` after `call-start-linked <space>` and `call-list-spaces`. The Codex chat line does not name the computer yet (258h).

### B10. Operators and the Assistant (258g)

1. `OperatorSpace.computer?: string` (absent: this computer). Two entries are the same space when `pathKey` and the lower-cased computer are
   equal. `operators.addSpace(id, path, computer?)`, `removeSpace(id, path, computer?)`, `setAlwaysAllow(id, path, on, computer?)`: the last
   argument is optional and new. With a computer the service checks only the duplicate and the limit of 20; that the space exists there is the
   caller's check.
2. Tools (`reach/server.ts`, `reach/actions.ts`, `providers/tools.ts`): `add_space`, `remove_space`, `set_always_allow` and `start_in_space`
   get an optional `computer`. `add_space` with it: `find`, then `links:target` `{ space }`; its error is the answer; the card says
   `Adds the space <name> (<path>) on <computer> to <operator>. <operator> can then ask to start sessions there.`
3. `list_my_spaces`: a row of another computer ends in ` | on <computer>`, and its profile reads `not connected` while `find` gives `null`.
4. `schedule_prompt` with a `space` that is only on the list with a computer: `Schedules run only on this computer.` (P14).
5. `startFromOperator` with a `computer`: the entry is found by path and computer; target by `links:target`; the limit counts
   `openStartedByOperator` plus `links:countStarted` over the ids of the sessions in the operator's folder (at most the 500 newest); the card
   as today with `alwaysSpace: '<space name> on <computer>'` and the reason
   `Starts the session "<title>" for <operator> on <computer>, on the profile <profile> (<account label>), in <path>, in <mode> mode. It runs on that computer and that subscription, and <operator> may read it afterwards.`;
   `alwaysAllow` skips it as today; the start is `links:start`.
6. The Assistant (`assistant/server.ts`, `manager.startFromAssistant`): `start_session`, `list_spaces`, `list_profiles` of
   `mcp__dozer-assistant__` get the optional `computer`, with the lists of B8.2. A start with it: always the card (unchanged), its reason as
   B8.4 with `Starts the session`; the cap `ASSISTANT_MAX_OPEN` counts `links:countStarted` too; the start is `links:start`.
7. `remote.linkComputers(): Promise<LinkComputer[]>` and `remote.linkSpaces(computer): Promise<Array<{ name: string; path: string }>>` are new
   `DozerApi` methods (the `remote:*` group is local in `remoteClasses.ts`, so nothing joins a list); the event `remote:link-computers` carries
   the list when it changes.

As built:

- A start on this computer by an operator or the Assistant counts what other computers have too (a computer is waited for 2 seconds);
  `get_operator` still shows only the sessions of this computer.
- `add_space` and `start_in_space` refuse when the target's answer names another folder than the one asked for: nothing is added or started.
- The service refuses a computer name or a path with control or bidirectional characters, and one over 40 or 1000 characters.
- `links:countStarted` is asked about the 500 newest sessions of the operator's folder; `links:markDone` about 21.
- `list_my_spaces` shows `profile: none` for a connected computer that answers with an error.
- A permission a card is skipped on is read again after every wait for another computer's count: a space's `Always allow` (refused with
  `The space <name>[ on <computer>] no longer starts without asking. Try again.`) and, for a nested or linked start, the account switch
  (`This account no longer starts sessions without asking. Try again.`). A session grant is never withdrawn. The Assistant always asks. The
  operator, the entry and the operator's limit are read after the wait too.
- Stored (decision 2831): `operators.json` keeps the spaces of this computer under `spaces` and those of other computers under
  `remoteSpaces`; in memory and over the API they are one list.
- Removed host (decision 2832): `remote.removeHost` switches `alwaysAllow` off on every operator's entries with that name, before the host is
  removed. `Always allow for this space`, clicked when that computer is gone, does not switch it on. Remote hosts has no rename.
- A `set_always_allow` card that the user allows after that computer was removed from Remote hosts switches `Always allow` on for that name;
  the card names the computer.

### B11. What the user sees (renderer, 258h)

1. Cards (`dozerToolCard.ts`): with `input.computer` the send card reads `send a message to "<title>" on <computer>` and the start cards
   `start the linked session "<title>" on <computer>`; the answered lines the same with a capital.
   The start and send cards of Codex and Copilot (`codexCardView.ts` `startTitle`, `copilotCardView.ts` `startView`, and the send views of both)
   name the computer in their title in the same words after `Codex wants to` or `Copilot wants to`; today a start on another computer reads
   `Codex wants to start a nested session`, which is wrong, as it is a linked session there. The titles without a computer stay as they are.
   The Codex chat line (`src/main/sessions/codex/translate.ts`, the `dynamicToolCall` case) names the computer and the space of a start and the
   computer of a list call, in the form the Copilot line has.
2. The block of a message (`NestedMessage.tsx`): with `from.computer`, ` on <computer>` follows the title.
3. A click on a link with a computer (`openSessionLink.tsx`, `SessionLinkProvider.tsx`, `Markdown.tsx`): the context function becomes
   `(id: string, computer?: string | null) => void`. With a computer: the Remote hosts entry whose label equals it ignoring case
   (`api.remote.hosts()`); found: the route `remote-session` with `{ hostId, sessionId }`, as a row of the Remote section does; not found:
   nothing. The link's tooltip is `Open this session on <computer>`. `remarkSessionLinks.ts` makes a link node of the whole link, token
   included, through `findSessionRefs`.
4. Settings (`LinksSwitch.tsx`, shown at the bottom of `RemoteHostsCard.tsx`, on Mac and Windows): a checkbox
   `Let sessions on my other computers reach sessions here`, hint
   `Sessions on a connected computer can list, message, read and start sessions on this one. The card shows in the session that asks.`
   It reads and writes `remoteLinks`.
5. An operator's screen (`SpacesList.tsx`, `model.ts`): `Add a space` lists this computer's spaces as today, then per connected computer its
   spaces as `<space name> · <computer>` (from `remote.linkSpaces`). A row of another computer shows ` · <computer>` after its name and the
   pill `not available` while that computer is not connected. While the window shows another computer the picker lists only that computer's
   own spaces.
   Must have: `SpacesList.tsx` passes the row's computer to `Remove` and to `Always allow`, and its React key holds the computer; with the
   same path here and on another computer each row acts on its own entry only. `availableSpaces` does not hide a space of this computer whose
   path is listed for another computer.
6. Must have, from the review of 258g: a damaged `spaces` value in `operators.json` (not a list, or with a null or non-object entry) neither
   blocks saving or removing a host nor sets the whole file aside: `stored()` (`store.ts`) and `forgetComputer` (`service.ts`) use
   `spacesOf(op)`, and `loaded()` drops non-object entries. The doc comment of `createOperatorService` moves back above that function.

**As built (258h, review round 1):**
- `loaded()` also drops an entry without a string `path`, in `spaces` and in `remoteSpaces`.
- A link to a session the other computer does not list (Done, or an open one past the 20 rows of its group) and a link to a computer that
  cannot be reached do not open it: the route reads that it is not among the open sessions shown there, or `Not connected to <computer>.`
  Really opening such a session is a follow-up.
- The hint of the account setting `Start and message sessions without asking` (`NestedSessionsCard.tsx`) says that on a connected computer
  messages and starts go without a card on any account there.
- A choice in `Add a space` whose option is gone is no choice, so it is never added as a path of this computer.
- The wirings are `spaceHandlers` (`SpacesList.tsx`) and `sessionLinkOpener` (`SessionLinkProvider.tsx`), each with a test.
- A link with a computer in normal text has no right-click `Copy link`. The page about spaces of another computer is Linking sessions; the
  Operators page has a short line, for its size limit.

## Interfaces

```ts
// src/shared/remoteLinks.ts (258a)
export const LINK_CALL_PREFIX = 'links:'
export const LINK_CALL_TIMEOUT_MS = 30_000
export const REMOTE_WAIT_POLL_MS = 2_000
export const REMOTE_NOTICES_MAX = 200
export type LinkMethod = 'list' | 'peek' | 'send' | 'notices' | 'read' | 'waitCheck' | 'spaces' | 'profiles' | 'target' | 'start' | 'countStarted' | 'markDone'
export type LinkReply = { text: string; isError: boolean }
export interface LinkComputer { name: string; connected: boolean; note: string | null }
export interface RemoteNotice { id: string; senderId: string; kind: 'turn' | 'info'; text: string }
export interface RemoteLinksPort {
  computers(): LinkComputer[]
  find(name: string): string | null
  /** Rejects with a text for the user; the value `{ off: true }` is already turned into a rejection with the text of B3.7. */
  call(name: string, method: LinkMethod, payload: unknown): Promise<unknown>
  onUp(listener: (name: string) => void): () => void
}

// src/shared/sessionLinks.ts (258a, added)
export const SENDER_TOKEN = '%00'
export interface SessionRef { id: string; computer: string | null }
export function encodeComputer(name: string): string
export function decodeComputer(token: string): string | null
export function parseSessionRef(text: string): SessionRef | null
export function sessionRefOf(ref: SessionRef): string
export function findSessionRefs(text: string): SessionRef[]
export function toWire(text: string, peer: string): string
export function fromWire(text: string, peer: string): string

// src/main/remote/peers.ts (258a)
export interface PeerSource { key: string; kind: 'entry' | 'client'; name: string; announced: string; since: number }
export function resolvePeers(sources: readonly PeerSource[], entries: readonly { name: string }[]): {
  reachable: Map<string, PeerSource> // key: lower-cased name
  computers: LinkComputer[]
  nameOf(sourceKey: string): string | null
}

// src/main/remote/host.ts (258a, added to RemoteHostDeps and RemoteHost)
links?(clientKey: string, method: string, payload: unknown): Promise<unknown>
call(clientKey: string, method: LinkMethod, payload: unknown): Promise<unknown>
peers(): Array<{ key: string; name: string; since: number }>

// src/main/remote/watch.ts (258a, added to RemoteWatchDeps and RemoteWatch); client.ts gets the same onLinkCall and announced()
onLinkCall?(host: RemoteHostEntry, method: string, payload: unknown): Promise<unknown>
link(hostId: string, method: LinkMethod, payload: unknown): Promise<unknown>
announced(hostId: string): string | null

// src/main/sessionLinks/remoteServe.ts (258b; later parts add their methods)
export function createRemoteServe(deps: { manager(): SessionManager; targets(): TargetDeps | undefined }): (from: string, method: string, payload: unknown) => Promise<unknown>

// src/main/sessionLinks/remoteNotices.ts (258b)
export interface RemoteNoticeStore { push(peer: string, notice: RemoteNotice): void; flush(peer: string, switched?: boolean): Promise<void>; waiting(peer: string): number }
export function createRemoteNoticeStore(deps: { call: RemoteLinksPort['call']; log: typeof log }): RemoteNoticeStore

// src/main/sessions/manager.ts (ManagerDeps, 258b and 258c)
remoteLinks?: RemoteLinksPort
remoteNotices?: RemoteNoticeStore

// src/shared/contracts.ts (add-only)
AppSettings.remoteLinks: boolean                     // 258a
OperatorSpace.computer?: string                      // 258g
operators.addSpace(id, path, computer?), removeSpace(id, path, computer?), setAlwaysAllow(id, path, on, computer?)   // 258g
remote.linkComputers(): Promise<LinkComputer[]>      // 258g
remote.linkSpaces(computer: string): Promise<Array<{ name: string; path: string }>>   // 258g
DozerEvents['remote:link-computers']: LinkComputer[] // 258g
```

## Decisions

Followed as they are: 368 (a typed link is the grant), 370 and 1392 (every text is masked with `redact`, here on both computers), 599 and 1390
(queues and notices are memory only), 1383 (nobody answers another session's card), 1387 to 1389 (who sends and who receives), 1393 (the three
header words), 1396 (the end notice), 1417 and 1420 (ssh only, a unix socket, never a TCP port), 1980 to 1982 (linked sessions are fire and
forget, the cap of 5), 2400 to 2429 (the operator's list and its cards), the Assistant's cards of slice 152d.

| P | Decision | Choice | waldo's answer (2026-12-31) |
|---|---|---|---|
| P1 | 2794 | Direction | Fully both ways: a session on either computer can list and message sessions on the other while they are connected. |
| P2 | 2795 | Tools across computers | `list_sessions`, `send_to_session`, `read_session`, `wait_for_session`, and `start_session` with `list_spaces` and `list_profiles`. |
| P3 | 2796 | The send card across computers | The same rules as on one machine: the session grant or the account switch skips it, under the brake of 5. |
| P4 | 2797 | Form of a link | A link carries the computer: `dozer://session/<id>@<computer>`. |
| P5 | 2798 | The name after `@` | The Remote hosts label of the computer that reads the link; Dozer rewrites links when a text crosses. |
| P6 | 2799 | Same account across computers (revises 1385) | Not compared: the sender's switch covers any account on the other computer. |
| P7 | 2800 | Connection (widens 1497) | The background connection carries the link calls, in both directions; no third connection. |
| P8 | 2801 | A notice while the sender's computer is away | Kept in memory on the receiver's computer until the other reconnects; lost when Dozer quits. |
| P9 | 2802 | The start card across computers (revises 1975) | The same as messages: the session grant or the account switch skips it, on any account there. |
| P10 | 2803 | Shape of the tools | An optional `computer` argument on `start_session`, `list_spaces` and `list_profiles`. |
| P11 | 2804 | After a start on another computer | `mark_session_done` works, the session counts in the cap of 5, Auto passes on as slice 243. |
| P12 | 2805 | Operators and the Assistant | Both reach other computers. |
| P13 | 2806 | An operator's spaces on another computer | Added by chat (`add_space` with `computer`) and on the operator's screen. |
| P14 | 2807 | Schedules on another computer | Out of this slice. |
| P15 | 2808 | Gate on the receiving computer | One new switch, `remoteLinks`, on by default. |
| P16 | 2809 | Windows | Included as a client, in both directions; the real check is Gunter's. |
| P17 | 2810 | A computer without a label here | Known by the name it announced. |
| P18 | 2811 | Size of the list | 50 per computer. |
| P19 | 2812 | Parts | Eight, in order. |
| P20 | 2813 | Small rules and texts | As drafted in this spec: see "Small rules" below. |
| P21 | 2814 | Guide and changelog | As drafted under "User guide and changelog". |

### Small rules (P20)

1. Two connected computers with the same announced name count as one, reached over the newest connection (decision 2819; two different
   computers with one name so take over from each other). A connected computer whose name equals a
   Remote hosts label of another computer cannot be reached (B2.3, B2.4). A Remote hosts entry with no
   live connection makes no clash: a connected computer with its name counts as that entry, one row (B2.3, decision 2818).
2. A grant on a session of another computer holds for the exact id only; after that session was continued on another account, its new link is
   needed (B7.1).
3. A typed link with a computer grants read without a notice (B7.2). The first allowed send writes the info notice always (B6.6).
4. A wait on another computer asks every 2 seconds; a call waits 30 seconds (B3.6, B7.4).
5. At most 200 notices wait per computer; the oldest is dropped (B4.6).
6. The receiving computer shows no card; the card is the sender's (B4.2).
7. The Assistant keeps its card for every send, read and start (B6.5, B7.1, B10.6).
8. A start on another computer always needs a space; a nested session there is refused (B8.1).
9. A click on a link with a computer opens that session inline when the computer is in Remote hosts; else nothing happens (B11.3).
10. While the window shows another computer, an operator's space picker lists only that computer's spaces (B11.5).
11. With the switch off, notices for sends this computer made earlier still arrive (B3.7); any other turn notice is only an info line
    (B6.7, decision 2822).
12. The Agents view shows nothing of calls to another computer (B7.5).

## Tests (Red first)

258a
- `tests/linkRefs.test.ts`: `encodeComputer('Mac mini (2)')` is `Mac%20mini%20%282%29` and decodes back; `parseSessionRef` of a plain link gives `computer: null`, of `...@Mac%20mini` gives `Mac mini`, of `...@%00` and of `...@%ZZ` gives `null`.
- same file: `findSessionLinks('a dozer://session/<id>@Mini b')` is `[]`; `findSessionRefs` of that text gives one ref with `Mini`; a link followed by `.` ends before the dot.
- same file: `toWire('x <A> y <B>@Mini z <C>@Other', 'mini')` gives `<A>@%00`, `<B>` plain, `<C>@Other`; `fromWire` of that with `Laptop` gives `<A>@Laptop`, `<B>`, `<C>@Other`.
- same file: `nestedHeader` with `computer: 'Mini'` round-trips through `parseNestedHeader`; a header without a computer prints byte for byte as before.
- `tests/remotePeers.test.ts`: two entries and one client whose `announced` equals an entry's: `computers()` has two rows and `nameOf(clientKey)` is the entry's label.
- same file: a client named like the label of another computer: not in `reachable`, a row with the note of B2.4, `nameOf` is `null`.
- `tests/remoteLinkCalls.test.ts` (fake children of `tests/remoteFakeChild.ts`, a real `createRemoteHost` on a socket in a temp dir): a watch client calls `links:list` and gets the stub answer; a host calls `links:list` on that client with `RemoteHost.call` and gets the client's answer; neither side drops the connection.
- same file: a host `invoke` with the channel `sessions:list` to a client is answered `Not available from another computer.` and the connection stays.
- same file: with a fake timer, a call with no answer rejects `<name> did not answer.` after 30,000 ms.
- `tests/remoteLinksSwitch.test.ts`: `remoteLinks: false` answers `links:list` with `{ off: true }` and `links:notices` normally; the store reads a missing key as `true`; `validateSettings({ remoteLinks: 'x' })` throws `remoteLinks must be true or false`.

258b
- `tests/remoteServeMessages.test.ts` (manager on the fake SDK, temp `DOZER_HOME`): `peek` of a Done session answers `That session is marked done. Ask the user to reopen it.`; of an idle folder session its title and folder.
- same file: `send` to an idle session starts a turn whose user message has `from.computer === 'Laptop'`, and answers `Sent to "<title>": ...`.
- `tests/sessionsRemoteReceive.test.ts`: `send` to a waiting session answers `Queued for ...`; after the card is answered the message is delivered.
- same file: when that turn ends, `remoteNotices.push` got one `turn` notice for `('Laptop', senderId)`; a receiver marked Done while the message waited pushes one `info` notice with `not delivered`.
- `tests/remoteNoticesStore.test.ts`: `push` calls `links:notices` once; a rejected call keeps the notice and the next `flush` sends it; 201 pushes with a failing call leave 200 and one warn line.
- `tests/remotePeers.test.ts`: the source of a reachable computer changes without it going away (a second client with the same announced name takes over, or the same key with a later `since`): `onUp` is called again with its name (B4.8).
- `tests/remotePeers.test.ts`: with the `watch` side and then the `client` side of `peersInstance.ts` carrying the same entry, the entry source gets a new `since` and `onUp` is called again (B4.8).
- `tests/remoteNoticesStore.test.ts`: a `flush` asked for while the call of one still runs, and that call then fails, runs once more when it ends: a second `links:notices` call sends the notice (B4.6).
- `tests/remoteHost.test.ts`: a hello with the name of 39 `a`, an emoji and `b` is listed as the 39 `a` and the whole emoji, and `encodeComputer` of it does not throw (B4.9).
- `tests/remoteWatchClient.test.ts` and `tests/remoteClient.test.ts`: a host hello with the name `' Mac\nmini\u0007 '` gives `announced` `Macmini` (B4.9).
- `tests/remoteHost.test.ts`: a hello with the name `' Mac\nmini\u0007 '` is listed by `peers()` as `Macmini`, a name of 50 characters is cut to 40, and an empty name or only control characters gives `Unnamed computer` (B4.9).

258c
- `tests/sessionsRemoteSend.test.ts` (a fake `RemoteLinksPort`): a send to `...@Mini` shows a card whose input has `computer: 'Mini'`; Allow calls `send` once; the result is the port's text; a grant row `(sender, id)` exists.
- same file: with the account switch on, no card, a resolved line with `autoAllowed: 'account'`, and the sixth send in a row shows the card.
- same file: `...@Nope` answers `No computer called "Nope" is connected. Call list_sessions to see the connected computers.` and calls nothing.
- same file: an Assistant chat as sender gets the card with the switch on.
- `tests/sessionsRemoteList.test.ts`: one connected computer, one not: the text has the local block, `On Mini:` with a link ending in `@Mini`, and `On Old: not connected.`
- `tests/sessionsRemoteNoticeIn.test.ts`: `takeRemoteNotices` with a `turn` notice wakes an idle sender with that text; the same id twice is delivered once; both answers hold the id in `taken`.

258d
- `tests/sessionLinksRemoteRead.test.ts`: without a grant `read` of `...@Mini` answers the no access text and calls nothing; with a grant it returns the port's text; a typed `...@Mini` link adds the grant.
- `tests/sessionLinksRemoteRead.test.ts`: `peek` with `read: true` of a continued, a Done and a plain chat session answers for exactly that session; without it the send's rules hold; an answer with another id raises no card; a scheduled run with a `...@Mini` link in its prompt has the grant and no notice.
- `tests/sessionLinksRemoteRead.test.ts`: `read` of `<local id>@Mini` by a `readAsk` reader answers the text of B7.1 about an id that is also a session here, raises no card and calls nothing.
- `tests/remotePeers.test.ts`: `cleanComputerName` of a name with each bidi control character of B6.3 between its letters gives the letters alone; of only such characters, `Unnamed computer`.
- `tests/sessionLinksRemoteWait.test.ts`: `waitCheck` answers `{ done: false }` twice, then done: the wait returns that text after three calls 2,000 ms apart (fake sleep); a rejected call ends the wait with its text as an error.

258e
- `tests/sessionsRemoteStart.test.ts`: `start_session` with `computer` and no `space` answers the text of B8.1; with both it shows a card naming the computer, and Allow calls `target`, `countStarted`, `start` in that order and grants read on the returned id.
- same file: `countStarted` answering 5 refuses with the cap text and shows no card.
- `tests/remoteServeStart.test.ts`: `start` on the serving side starts a session whose first message has `from.computer === 'Laptop'`, `linkedFromSessionId` the starter's id and mode `auto` only for `mode: 'auto'`; `markDone` by a foreign starter id answers the "did not start that session" text.

258f
- `tests/sessionsRemoteProviders.test.ts`: the Codex and Copilot specs of the three tools hold `computer`; a `start_session` call with it reaches `startLinkedRemote` with the same value.

258g
- `tests/operatorsRemoteSpaces.test.ts`: `addSpace(id, '/p', 'Mini')` beside `addSpace(id, '/p')` gives two entries; the same pair twice is refused as a duplicate.
- `tests/operatorReachRemote.test.ts`: `start_in_space` for an entry with a computer and `alwaysAllow` starts through the port without a card; `schedule_prompt` in that space answers `Schedules run only on this computer.`
- `tests/assistantRemoteStart.test.ts`: the Assistant's `start_session` with `computer` always shows the card.
- `tests/remoteServeStart.test.ts` (B8.9): with 10 sessions started from other computers working, `start` answers the refusal text and creates nothing; when one finishes a place is free; two starts at 9 let one through; one asked for by a scheduled run counts.

258h
- `tests/remoteLinksCards.test.ts`: the send card with `computer: 'Mini'` reads `send a message to "T" on Mini`.
- `tests/remoteLinksView.test.ts`: `NestedMessageView` with `from.computer` shows `on Mini`; a click on a link with a computer calls the context function with `(id, 'Mini')`.
- `tests/codexNestCard.test.ts`: the `CodexStartSession` card with `computer: 'Mini'` and title `T` has the title `Codex wants to start the linked session "T" on Mini`; without a computer it reads as before.
- `tests/copilotNestCard.test.ts`: the `CopilotStartSession` card with `computer: 'Mini'` has the title `Copilot wants to start the linked session "T" on Mini`; without a computer it reads as before.
- `tests/sessionMessagesCards.test.ts`: the `CodexSendToSession` card with `computer: 'Mini'` has the title `Codex wants to send a message to "T" on Mini`.
- `tests/sessionMessagesCards.test.ts`: the `CopilotSendToSession` card with `computer: 'Mini'` has the title `Copilot wants to send a message to "T" on Mini`.
- `tests/codexTranslate.test.ts`: a `dynamicToolCall` `start_session` with `space` and `computer` gives a `DozerLink` input with both; `list_spaces` with `computer` gives `{ tool, computer }`.
- `tests/operatorsRemoteSpacesView.test.ts`: the picker shows `web · Mini`; a row of a computer that is not connected shows `not available`.
- `tests/operatorsRemoteSpacesView.test.ts`: with `/p` here and `/p` on Mini, `Remove` and `Always allow` on the Mini row call with `'Mini'` and on the local row without a computer, and each row has its own key.
- `tests/operatorsRemoteSpacesView.test.ts`: `availableSpaces` with only `/p` on Mini listed still offers the local `/p`.
- `tests/operatorsRemoteSpaces.test.ts`: with `spaces` not a list, or holding `null` or a string, in `operators.json`, the store loads every operator, a save and `forgetComputer` do not throw, and no `.broken` file appears.

Mutations, one per part, each must fail the named test: 258a, `toWire` leaves a plain link plain (`linkRefs`, the `toWire` line); 258b,
`receiveFromRemote` adds to `notifySenders` instead of `notifyRemote` (`sessionsRemoteReceive`, the notice line); 258c, the brake is not counted
for another computer (`sessionsRemoteSend`, the sixth send); 258d, `check` skips the grant for a link with a computer
(`sessionLinksRemoteRead`, first line); 258e, `startForRemote` ignores `mode` (`remoteServeStart`); 258f, `call` drops `computer`
(`sessionsRemoteProviders`); 258g, the entry lookup ignores the computer (`operatorsRemoteSpaces`); 258h, the card ignores `input.computer`
(`remoteLinksCards`).

## Smoke

From 258c on, after each part. Two test copies, each with its own scratch `DOZER_HOME` and `--user-data-dir`, `DOZER_TEST_COPY=1`, the fake SDK
and `Test-*` profiles; the host copy with `DOZER_REMOTE_HOST=1`, the client copy with `DOZER_REMOTE_SSH=scripts/fake-ssh.sh` and
`DOZER_FAKE_SSH_SOCKET=<host home>/remote/host.sock` (the recipe of `docs/DEVELOPMENT.md`, "Remote", as slice 215). Set the variables on the
launch command itself. No real ssh, no real host.

1. Host copy: start the session `Test-Receiver` in a scratch folder. Client copy: add the host as `Test-Mini`, start `Test-Sender`.
2. In `Test-Sender` send `list sessions`: the answer has `On Test-Mini:` and the link of `Test-Receiver` ending in `@Test-Mini`.
3. Send `tell <that link>|hello from the laptop`: a card names `Test-Mini`; Allow. On the host copy `Test-Receiver` shows the block
   `From session Test-Sender on <client name>` and runs a turn; then `Test-Sender` gets `The turn after your message finished.`
4. On the host copy, in `Test-Receiver`: `list sessions` shows `On <client name>:` with `Test-Sender`; `tell` that link: card, Allow, and the
   message arrives on the client copy (the reverse direction).
5. While a turn that `Test-Sender` started runs on the host copy, remove `Test-Mini` from Remote hosts on the client copy, wait for the turn to
   end, and add it again: the notice `The turn after your message finished.` arrives after the reconnect (it waited on the host copy).
6. 258h: untick the switch on the host copy; `list sessions` on the client says the switch text of B3.7.

## Manual steps for waldo

- M1 (after 258c): laptop and Mac mini on the real ssh, the same release on both: list, send, the reply notice, and a send from the mini to the
  laptop. Close the laptop during a turn and reopen it: the notice arrives.
- M2 (after 258c, Gunter): the same from a Windows PC to the Mac, both directions.
- M3 (after 258g): an operator with a space on the other Mac starts a session there.
- A real Codex or Copilot session calling the new argument was never seen live (as slices 78, 83, 121b).

## User guide and changelog

- `docs/user/linking-sessions.md`: a new section `### Sessions on another computer` after "A message": the tools also reach the computers
  under Remote hosts and the computers connected to this one; a link to such a session ends in `@<computer>`; the card names the computer; the
  account switch covers any account there; the notice arrives when the other computer is connected again. Limits: both computers run the same
  Dozer version and are connected; links make a message longer when it crosses, so one just under 20,000 characters that holds links can be refused; schedules stay on their own computer; 50 sessions per computer in the list; the switch in Settings. One tip,
  "Let the laptop ask the Mac mini", with a prompt. From 258e: also that a prompt sent to start a session on another computer is masked, so
  something like `token=...` arrives there as `[redacted]`. From 258g (decision 2830): a computer runs at most 10 sessions started from other
  computers at the same time, and refuses a start above that.
- `docs/user/remote.md`: one step and one paragraph pointing there; the limit that a notice kept for a computer is lost when Dozer quits.
- `docs/user/operators.md`: under "Spaces and schedules", that a space can be on another computer and reads `not available` while it is away,
  and: `"Always allow" for a space on another computer follows the computer's name, and removing that computer under Remote hosts switches it off.`
  (decision 2832).
- `CHANGELOG.md`, `## Unreleased`:
  `Sessions can talk across your computers: a session can list, message, read and start sessions on a computer under Remote hosts, and sessions there can reach back. Links to such a session end in @<computer>.`
  `Operators and Dozer can work on another computer too, and an operator's spaces can include spaces of another computer.`
  `New in Settings, Remote hosts: "Let sessions on my other computers reach sessions here", on by default.`

## Files

See the frontmatter for every part's owned and edited files. Shared files, one line each: `contracts.ts` (add-only, 258a and 258g), `STATUS.md`
(one row per part), `docs/DEVELOPMENT.md` (one dev log line per part), `CLAUDE.md` (258a: one sentence added to the third exception, "over that same connection the sessions of both computers can call each other's link tools (slice 258); a computer with `remoteLinks` off refuses all of them except notices for messages it sent earlier", decision 2815),
`DECISIONS.md` (the numbers at release).

## Done when

The README rules hold for each part, its `STATUS.md` row is `done`, `dozer-reviewer` returned LAND, and the part landed through a PR before the
next one starts. The slice is done when 258h has landed and M1 is noted in `docs/SDK-FACTS.md`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
