---
slice: 260
title: Open Done sessions from links to another computer
parts: 260
depends: 128, 258
notWith:
owns.260: src/renderer/src/remote/remoteLookup.ts, src/renderer/src/remote/RemoteHistoryView.tsx, tests/sessionLookup.test.ts, tests/remoteLookup.test.ts, tests/remoteHistoryView.test.ts
edits.260: src/shared/contracts.ts, src/shared/remoteClasses.ts, src/main/sessions/manager.ts, src/main/ipc/sessions.ts, src/renderer/src/remote/RemoteSessionRoute.tsx, src/renderer/src/remote/remote.css, src/renderer/src/sessionLinks/SessionLinkProvider.tsx, tests/remoteSessionRoute.test.ts, tests/remoteLinksView.test.ts, tests/remoteInlineRoute.test.ts, docs/user/linking-sessions.md, CHANGELOG.md, docs/DEVELOPMENT.md, docs/slices/STATUS.md
---

# Slice 260: Open Done sessions from links to another computer

`queued`. Depends on: 128, 258 (done). Decisions: 78, 1490, 1502, 1506, 1510, 1726 and 2794-2824 stand; P1 to P8 below are decisions 2833-2840. One part.

## Goal

A click on `dozer://session/<id>@<computer>` opens any Dozer session of a computer under Remote hosts: a Done one, and an open one past the 20
that computer lists. A Done session opens read-only with a button to go on with it. When the computer is offline the session opens by itself
once it is back.

Out of scope, by name:
- **The line `and <n> more on <name>`** in the Remote section stays plain text (P4).
- **Imported sessions** and sessions from outside Dozer: they never cross (decision 1490), and `list sessions` gives no links to them.
- **A computer that is not under Remote hosts** (one that is only connected to yours): a click still does nothing (258 B11.3).
- **Marking a session Done while it is open inline:** it stays in the normal view, as today.
- **What agents may do** (`links:*`, the `remoteLinks` switch): nothing changes. A click is the user's own, over the remote window connection.

## Verified against the code (2027-01-01, 742ad16, 1.5.0)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The route finds its session only in the host's group or in a pushed summary; else it shows a text and stops | `src/renderer/src/remote/RemoteSessionRoute.tsx` (`inlineSummaryOf`, `openingNote`) | It needs a third source: a lookup by id |
| A group holds open Dozer sessions only, at most 20, and is empty while its host is not connected | `src/main/remote/openList.ts:22-29`, `src/shared/remote.ts:9`, `src/main/remote/watch.ts` (`groups`) | Done and later ones can never come from the group |
| A call whose first argument is the inline session's id goes over that host's full connection; other calls stay on the shown side | `src/main/remote/inline.ts` (`route`) | `sessions.lookup(id)` is routed with no change in `src/main/remote` |
| With no inline target such a call falls back to the shown side | same function, `t === null` returns null | The lookup runs only after `setInline` has resolved, else this Mac would answer |
| A full connection refuses nothing of class `forwarded`; a watch connection allows only `WATCH_CHANNELS` | `src/main/remote/host.ts` (`onInvoke`) | Class `forwarded`, and not added to `WATCH_CHANNELS` |
| Every method of `DozerApi` needs a class, a test fails without one | `src/shared/remoteClasses.ts`, `tests/remoteClassesComplete.test.ts` | Add `sessions:lookup` to `FORWARDED` |
| A host serves only a client of its own version | `src/main/remote/host.ts` (`onHello`, `versions differ`) | No fallback for an older host without the method |
| `repository.get(id)` also returns a trashed row, with `trashedAt`; `list()` leaves trashed rows out | `src/main/db/repositories.ts:184-187, :119, :206` | One row read answers found, in the Trash and unknown |
| `list()` adds the account's provider and the in-memory `runningTasks` to a row | `src/main/sessions/manager.ts:688-695, :4572` | The lookup gives the same form |
| A link to a Done session of this side opens the history view: the archive replay, and `sessions.events` only when that fails | `src/renderer/src/sessionLinks/openSessionLink.tsx` (`sessionLinkTarget`), `src/renderer/src/archive/ArchiveBrowser.tsx:63-83` | The same order for another computer (P1) |
| `archive:replay` and `archive:saveExport` take the id first; the export has an inline variant that saves on this Mac | `src/shared/contracts.ts:1081`, `src/main/remote/variants.ts` (`archive:saveExport`), `src/main/remote/clientInstance.ts:277`, `tests/remoteInlineRoute.test.ts` | Read-only view and export need no new call |
| `sessions.events` on a stored Codex or Copilot session loads its history through that agent; `archive.replay` does not open the session | `src/main/sessions/manager.ts:702-709`, `src/main/ipc/archive.ts:27-28` | Read-only uses the replay, so looking starts no session process |
| `sessions.send` on a stored session resumes it, also a Done one | `src/main/sessions/manager.ts:988-1030` | After `Open session` the normal view is enough |
| The summary of the inline session is pushed as `remote:inline-summary`, also when it is not in the group | `src/main/remote/inline.ts` (`onFullEvent`) | A resume on the other computer reaches the view (P6) |
| After four failed tries the inline state is `failed` with `<name> is not reachable.`; retries go on. A refusal (`<name> already has 4 computers attached.`) needs `remote.retryWatch` | `src/main/remote/watch.ts:21, :268, :277, :284`, `retry` | The note shows a refusal's own text; `Retry` calls `retryWatch` |
| While the window shows a host, `sessions.list` and a `history` route already work on that host | `src/shared/remoteClasses.ts` (`FORWARDED`), `src/renderer/src/spaces/HistoryRoute.tsx` | P7 needs only the click handler |
| `linking-sessions.md` is 11760 characters, the limit is 12000 | `tests/userGuide.test.ts:34`, `wc -c` | The new guide text replaces the old one |

## Behaviour

### B1. The lookup (main)

1. `SessionManager.lookup(id)` in `src/main/sessions/manager.ts` reads `this.deps.repository.get(id)`:
   - no row, or `origin !== 'dozer'`: `{ summary: null, trashedAt: null }`;
   - a row with `trashedAt`: `{ summary: null, trashedAt: <that date> }`;
   - else `{ summary: <row>, trashedAt: null }`, the row in the form `list()` gives: `tagged`, plus `runningTasks` of an open session.
2. It never opens the session: nothing is added to `this.sessions`, and no process starts.
3. `src/main/ipc/sessions.ts`: `lookup: async (id) => sessionManager().lookup(parseId(id))`.
4. `src/shared/remoteClasses.ts`: `'sessions:lookup'` in `FORWARDED`, after `'sessions:listOpen'`.

### B2. When the route looks up (renderer)

`src/renderer/src/remote/remoteLookup.ts` holds the rules, pure apart from `runLookup`. `RemoteSessionRoute` keeps a `Lookup` in state,
`pending` at first and again for every new `hostId` or `sessionId`.

1. `shouldLookup` is true only when all hold: `linked`, the inline state is `open`, no summary is known, and the lookup is `pending`.
2. The route then calls `runLookup(sessionId, set)`. An answer that comes after the route moved on is dropped.
   - summary: `found`; no summary: `gone` with its `trashedAt`; a rejected call: `failed`.
3. When the inline state leaves `open`, a `failed` lookup becomes `pending`, so the next connection asks again. `found` and `gone` stay.
4. The summary shown is `inlineSummaryOf(sessionId, group, pushed)`, else the one of a `found` lookup. The pushed one and the group row are
   newer, so they win.

### B3. What the window reads while there is no session

`openingNote` is rewritten and moves to `remoteLookup.ts`. The first rule that fits:

| Rule | Condition | Text | Buttons |
|---|---|---|---|
| 1 | not `linked` | empty | none |
| 2 | a summary is known | no note, the session shows | |
| 3 | lookup `gone`, with a date | `This session was moved to the Trash on <name> on 30 Dec 2026.` | `Back` |
| 4 | lookup `gone`, with a date that cannot be read | `This session was moved to the Trash on <name>.` | `Back` |
| 5 | lookup `gone`, no date | `<name> does not have this session.` | `Back` |
| 6 | inline state `failed` with an error other than `<name> is not reachable.` | that error, as the badge shows it | `Retry` |
| 7 | inline state `failed`, or the group is `unreachable` | `Not connected to <name>.` | `Retry` |
| 8 | inline state `open` and lookup `failed` | `<name> did not answer.` | `Retry` |
| 9 | otherwise | `Looking for the session on <name>…` | none |

1. The date has the format of `trashedMessage` (`en-GB`, day, short month, year).
2. `Back` selects `{ kind: 'home' }`, class `ov-button`, as `HistoryRoute` does.
3. `Retry` has the class `remote-retry`. It calls `api.remote.retryWatch(hostId)` when `hostId` is not null, and sets a `failed` lookup to `pending`.
4. In the states of rules 7 and 9 Dozer keeps trying by itself. When the inline state becomes `open`, B2 runs and the session opens with no
   second click (P3).
5. The text `This session is not among the open sessions …` goes away.

### B4. The read-only view of a Done session

`src/renderer/src/remote/RemoteHistoryView.tsx`, shown by the route instead of `SingleSession`.

1. **When** (`showsHistory` in `remoteLookup.ts`): the first summary this route saw was `done`, the newest one is still `done`, and `Open session`
   was not pressed. So:
   - a session marked Done while you have it open stays in the normal view;
   - a Done session that is resumed on the other computer becomes the normal view by itself (P6).
2. **Header**, with the classes of the archive detail (`ar-detail`, `ar-detail-head`, `ar-title`): the title or `Untitled`, the `RemoteBadge`, and
   under it the folder name (`projectName`, full path as tooltip; `Chat` when `profileId` is empty). No profile and no account: they are the other computer's.
3. **Buttons** (P5): `Export Markdown`, then `Open session` (primary).
   - `Export Markdown` calls `api.archive.saveExport(id)`. Saved: `Saved to <path>. ` plus `EXPORT_SECRETS_NOTE`. A failure shows its message in `.sv-error`.
   - `Open session` shows `SingleSession` with the same summary. It changes nothing on the other computer until you send a message.
   - Both are disabled with the tooltip `Not connected to <name>.` (`offlineReason`) unless the inline state is `open`.
   - A Dozer chat of the other computer (`summary.assistant === true`) has no `Open session`: it is read-only here (decision 1726).
4. **Body:** `ChatPane` with `readOnly`, `draftKey` the session id and `agentName` from `inlineProvider`.
   - The log is `api.archive.replay(id)`; when that is rejected, `api.sessions.events(id)`, used only when it is not empty.
   - While it loads: `Loading the transcript…`. Both failed: the message of the replay in `.sv-error`.
   - A log that is not there yet is asked for again when the inline state becomes `open`; one that is there is not asked for again.

### B5. A click while the window shows that computer (P7)

`openComputerLink` in `SessionLinkProvider.tsx`:

1. The host of the link is not the shown side: unchanged, `openRemoteRow`.
2. It is the shown side: `api.sessions.list()` (which then answers for that host) and `sessionLinkTarget`:
   - Done: `{ kind: 'history', sessionId }`;
   - any other: `{ kind: 'session', sessionId }`;
   - not in the list, or the call fails: `{ kind: 'session', sessionId }`, which shows the line for a trashed or unknown session, as today.
3. An unknown computer still does nothing, and a session of this side with the same id is never opened for it.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface SessionLookup { summary: SessionSummary | null; trashedAt: IsoDate | null }
// DozerApi.sessions, after listOpen:
/** Slice 260: one Dozer session by its id, Done ones included; `trashedAt` when it is in the Trash. Opens nothing. */
lookup(id: SessionId): Promise<SessionLookup>

// src/main/sessions/manager.ts
lookup(id: SessionId): SessionLookup

// src/renderer/src/remote/remoteLookup.ts
export type Lookup = { kind: 'pending' } | { kind: 'found'; summary: SessionSummary } | { kind: 'gone'; trashedAt: string | null } | { kind: 'failed' }
export function shouldLookup(v: { linked: boolean; state: InlineState | undefined; summary: SessionSummary | null; lookup: Lookup }): boolean
/** Returns the function that drops a late answer. */
export function runLookup(id: SessionId, set: (next: Lookup) => void): () => void
/** B2.3: what the lookup is after the inline state changed. */
export function afterState(lookup: Lookup, state: InlineState | undefined): Lookup
export interface OpeningNote { text: string; button: 'back' | 'retry' | null }
export function openingNote(v: {
  linked: boolean; summary: SessionSummary | null; lookup: Lookup; name: string
  inline: Pick<InlineStatus, 'state' | 'error'> | null; group: RemoteOpenGroup['state'] | undefined
}): OpeningNote | null
export function showsHistory(v: { first: SessionStatus | null; now: SessionStatus; opened: boolean }): boolean

// src/renderer/src/remote/RemoteHistoryView.tsx
export function RemoteHistoryView(props: { summary: SessionSummary; hostId: string | null; status: InlineStatus; onOpen: () => void }): React.JSX.Element
/** Hook-free, for the tests. */
export function RemoteHistoryFrame(props: {
  summary: SessionSummary; hostId: string | null; status: InlineStatus; events: ChatEvent[] | null; error: string | null; notice: string | null
  onExport: () => void; onOpen: () => void
}): React.JSX.Element
export function loadHistory(id: SessionId): Promise<ChatEvent[]>
```

`SessionStatus` is `SessionSummary['status']`. `OpeningNote.text` is empty for rule 1.

## Decisions

Waldo's answers of 2027-01-01, decisions 2833-2840 in this order:

- **P1, Done view:** read-only first, with `Open session`; the next message then resumes the session there. As a link on your own computer.
- **P2, gone session:** say which of the two: in the Trash there (with the date), or not there; with `Back`.
- **P3, offline:** a `Retry` button, and the session opens by itself when the connection is back.
- **P4, scope:** links only; `and <n> more on <name>` stays plain text.
- **P5, buttons:** `Open session` and `Export Markdown`.
- **P6, resumed there while you read:** the view becomes the normal one by itself.
- **P7, the window shows that computer:** a Done link opens its history view, read-only, there too.
- **P8, no answer:** the lookup fails while connected: `<name> did not answer.` with `Retry`.

Decision 1726 settles Dozer's own chats of another computer: read-only, so without `Open session`.

## Tests (Red first)

`tests/sessionLookup.test.ts` (a `SessionManager` on a temp `DOZER_HOME` with the fake SDK, built as in `tests/overviewSessionsManager.test.ts`):
- a Done Dozer session: `lookup(id)` gives its summary with `status: 'done'` and `trashedAt: null`.
- an open session: the summary equals its row in `list()`.
- a row with `trashed_at` set: `summary: null` and that date.
- an unknown id and a row with `origin: 'import'`: both fields null.
- after a lookup of a stored session, no fake SDK query was started.

`tests/remoteInlineRoute.test.ts`:
- inline target `h1`/`s1`: `forward('sessions:lookup', ['s1'])` goes to `h1`; with `['s2']` it is not routed.

`tests/remoteLookup.test.ts` (`api` mocked as in `tests/remoteSessionRoute.test.ts`; the `openingNote` tests move here and the old file goes away when it is empty):
- `shouldLookup`: true for linked, `open`, no summary, `pending`; false when any one of the four differs (one case each).
- `runLookup`: a summary gives `found`; null with a date gives `gone` with that date; null without one gives `gone` with null; a rejection gives `failed`.
- `runLookup`: after the returned function was called, a late answer sets nothing.
- `afterState`: `failed` becomes `pending` for `reconnecting`, stays for `open`; `found` and `gone` stay for every state.
- `openingNote`: one test per rule 1 to 9 with the literal text and button; `gone` wins from `failed` inline; the refusal text of rule 6 is shown as it is.
- `showsHistory`: first and now `done`: true; `opened`: false; now `idle`: false; first `idle`, now `done`: false; first null: false.

`tests/remoteHistoryView.test.ts` (`renderToStaticMarkup` of `RemoteHistoryFrame`, `api` mocked):
- title, `● Mini`, `Export Markdown` and `Open session` are there, and there is no `textarea`.
- state `reconnecting`: both buttons are disabled with the title `Not connected to Mini.`
- `assistant: true`: no `Open session`.
- events null: `Loading the transcript…`; with an error: the error and not the loading line.
- `loadHistory`: replay answers, and `sessions.events` is not called; replay rejects and events has entries: those; replay rejects and events is empty: rejects with the replay's error.

`tests/remoteLinksView.test.ts`:
- the window shows `h1`, the session is `done`: `openComputerLink` selects `{ kind: 'history', sessionId }`.
- the window shows `h1`, the session is `idle`, is not in the list, or the list call rejects: `{ kind: 'session', sessionId }`.
- the window shows This Mac: `remote-session`, and `sessions.list` is not called.

**Mutation:** in `shouldLookup`, drop the `linked` condition. The test "false when not linked" must fail. (Without it a lookup can run before the
target is set, and this Mac would answer for the other computer.)

## Smoke

Two test copies as in slice 258 (`docs/DEVELOPMENT.md`, "Remote"): each with its own scratch `DOZER_HOME` and `--user-data-dir`, and on the launch
command itself `DOZER_TEST_COPY=1 DOZER_FAKE_SDK=1 DOZER_FAKE_CODEX=1 DOZER_FAKE_COPILOT=1`. The host copy also gets `DOZER_REMOTE_HOST=1`; the client copy
`DOZER_REMOTE_SSH=scripts/fake-ssh.sh` and `DOZER_FAKE_SSH_SOCKET=<host home>/remote/host.sock`. Only `Test-*` names. Restart with `SMOKE_RESTART=<pid>`. Stop
only your own pids, and check at the end that none is left.

1. Host: start `Test-Done`, run one turn, mark it Done. Client: add the host as `Test-Mini`, and have a session write the link of `Test-Done` with `@Test-Mini`.
2. Click the link: the read-only view with the conversation, `● Test-Mini`, both buttons and no message box. Screenshot.
3. Press `Open session` and send a message: the session runs on the host copy and is no longer Done there.
4. Mark it Done on the host, click the link again, then resume it on the host: the client's view becomes the normal one.
5. Click a link with an id that does not exist: `Test-Mini does not have this session.` and `Back`. Screenshot.
6. Stop the host copy, click the link: `Not connected to Test-Mini.` with `Retry`. Screenshot. Start the host copy again on the same home: the session
   opens with no click.
7. Start 21 sessions on the host and open the link of the one that is not in the Remote section: the normal view.
8. Switch the client window to `Test-Mini` and click the link of a Done session: the history view with `Open session`.

## Manual steps for waldo

- M1: on the laptop, click a link to a Done session of the Mac mini over the real ssh, with the same version on both: read it, press `Open session`, send a message.
- M2: the same for a real Done Codex session; the smoke only uses fakes.

## User guide and changelog

`docs/user/linking-sessions.md`, the bullet **A link** under "Sessions on another computer": the text from `The window shows only the open sessions` up to
and including ``it reads `Not connected to <computer>.` `` is replaced by:

> A Done session opens read-only, with **Export Markdown** and **Open session**: after that button your next message resumes it on that computer. While the computer cannot be reached, the window says so with a **Retry** button, and the session opens by itself once it is back. A session that is in the Trash there, or no longer exists, says so.

`CHANGELOG.md`, under `## Unreleased`:

```
- A link to a session on another computer now opens any session there: a Done one opens read-only with an Open session button. When that computer is offline, the link opens once it is back.
```

## Files

Owned: `src/renderer/src/remote/remoteLookup.ts`, `src/renderer/src/remote/RemoteHistoryView.tsx`, `tests/sessionLookup.test.ts`, `tests/remoteLookup.test.ts`,
`tests/remoteHistoryView.test.ts`.

Edits: `src/shared/contracts.ts` (the type and the method), `src/shared/remoteClasses.ts` (one name), `src/main/sessions/manager.ts` (one method),
`src/main/ipc/sessions.ts` (one line), `src/renderer/src/remote/RemoteSessionRoute.tsx`, `src/renderer/src/remote/remote.css`,
`src/renderer/src/sessionLinks/SessionLinkProvider.tsx`, `tests/remoteSessionRoute.test.ts`, `tests/remoteLinksView.test.ts`,
`tests/remoteInlineRoute.test.ts`, `docs/user/linking-sessions.md`, `CHANGELOG.md`, `docs/DEVELOPMENT.md` (one line), `docs/slices/STATUS.md` (own row).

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
