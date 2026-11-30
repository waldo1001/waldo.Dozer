---
slice: 126
title: Big remote answers and the attached session list
parts: 126a, 126b
depends: 125
notWith:
owns.126a: tests/remoteResultParts.test.ts
edits.126a: src/shared/remote.ts, src/main/remote/frames.ts, src/main/remote/host.ts, src/main/remote/client.ts, tests/remoteFrames.test.ts, docs/slices/STATUS.md
owns.126b: tests/overviewRemoteLoad.test.ts, tests/shellSelectStable.test.ts
edits.126b: src/renderer/src/overview/OverviewProvider.tsx, src/renderer/src/shell/ShellProvider.tsx, src/renderer/src/spaces/useTrashedAt.ts, src/renderer/src/workspace/WorkspaceRoute.tsx, src/renderer/src/remote/HostSwitch.tsx, src/renderer/src/remote/remote.css, README.md, docs/slices/STATUS.md
---

# Slice 126: Big remote answers and the attached session list

`queued`. Depends on: 125 (done). Decisions: 1483-1489 (P1-P7 below). Two parts in order: 126a the transport (main), 126b the
attached view (renderer).

## Goal

A laptop attached to a host with many sessions sees the host's full session list. Today the Mac mini (94,893 sessions) answers
`sessions:list` with `The answer is too large.`, the laptop's list stays empty and opening a session shows
`This session is not in the list.` After this slice a big answer crosses in parts, a failed load is visible and retried, and a session
is never judged "not in the list" against a list that has not arrived.

Out of scope, by name: which imported sessions Claunes shows (the 92,811 imported Jarvis runs from `~/waldo-jarvis` on the mini get
their own spec, P2); the 32 MiB limit of a single frame; requests larger than 32 MiB (`The request is too large.` stays); speed
of the renderer with 95,000 summaries.

## Verified against the code (2026-11-30, 835f8dd plus ea64f55, 2696aba)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The real mini refuses the list | read-only frames over waldo's ssh, 2026-11-30: `hello` ok; `sessions:spaces` ok, 24,633 bytes, 3 items; `sessions:list` `ok false, error: The answer is too large.` | The root cause of waldo's `This session is not in the list.` |
| The mini has 94,893 sessions, 94,891 of them `origin = 'import'`, 92,811 with project path `~/waldo-jarvis`; the text columns alone are 15,116,252 bytes | read-only `sqlite3 -readonly` counts on the mini, 2026-11-30 | The list answer is about 60 MB as JSON, twice the frame limit |
| A frame is at most 32 MiB | `src/shared/remote.ts:4` (`MAX_FRAME_BYTES`), `src/main/remote/frames.ts:61, 74` (decoder) | A big answer must be split into frames below the limit |
| The host turns any answer over 32 MiB into the error | `src/main/remote/host.ts:119-123` (`answer()`) | 126a replaces that with parts up to the new ceiling |
| The host drops a client with more than 64 MiB unsent as `slow client` | `src/main/remote/host.ts:83-90` (`write()`, `MAX_UNSENT_BYTES`) | Parts are written one at a time on `drain` (P4) |
| The frame types are checked one by one | `src/main/remote/frames.ts:20-40` (`asFrame` switch) | A new `result-part` case is needed |
| The client handles `result` in one place | `src/main/remote/client.ts:371` (`case 'result'`) | The joined parts end there as one `result` |
| Host and client always run the same app version | `src/main/remote/host.ts:111` (`frame.appVersion !== deps.appVersion` is refused `versions differ`) | No protocol bump is needed: `REMOTE_PROTOCOL` stays 1, `src/shared` stays add-only |
| The overview list is loaded once and never retried | `src/renderer/src/overview/OverviewProvider.tsx:113-121` (`sessions.list()` without a rejection handler; `chatFolder()` rejection sets `''`) | Fix (a) of the investigation, P6 |
| `select` gets a new identity on every shell state change | `src/renderer/src/shell/ShellProvider.tsx:131` (inside `useMemo` with `state`) | Effects keyed on it re-run on every click (fix b) |
| A notification's session id is opened without a check | `src/renderer/src/overview/OverviewProvider.tsx:112` (`app:select-session` local, `src/shared/remoteClasses.ts:38`) | Fix (c) |
| A rejected `trashedAt` counts as "not trashed" | `src/renderer/src/spaces/useTrashedAt.ts:15` | During an outage any missing route shows the message; it must show nothing |
| The view shows the message when the route's id is not in `summaries` | `src/renderer/src/workspace/WorkspaceRoute.tsx:39-52`, `src/renderer/src/workspace/layout.ts:256-261` | No missing-check before the first list has arrived (P7) |
| The client logs nothing about remote calls | `grep -c remote ~/.claunes/logs/claunes-2026-11-30.log` on the laptop: 0; `src/main/remote/client.ts` has no `log(` call | Fix (d) |
| `HostSwitch` sits inside `OverviewProvider` | `src/renderer/src/App.tsx:57-66`, `src/renderer/src/shell/Layout.tsx:66` | It can read the overview's load state |
| The investigation (2026-11-30, two test copies, 25 switches, 150-1000 ms latency) did not reproduce the message with small lists | report in the session of 2026-11-30 | The size is the cause on the real mini; the other fixes remove the side effects it found |

## Behaviour

### Part 126a: answers in parts (main)

1. `src/shared/remote.ts` (add-only):
   - `export const RESULT_PART_BYTES = 1024 * 1024` and `export const MAX_ANSWER_BYTES = 512 * 1024 * 1024` (P3).
   - A new member of `RemoteFrame`: `{ t: 'result-part'; id: number; seq: number; total: number; data: string }`.
   - `REMOTE_PROTOCOL` and `MAX_FRAME_BYTES` stay as they are.
2. `src/main/remote/host.ts`, `answer()`:
   - `line = encodeFrame(result)`. When `Buffer.byteLength(line) <= RESULT_PART_BYTES`, write it as today.
   - When it is over `MAX_ANSWER_BYTES`, write `{ t: 'result', id, ok: false, error: 'The answer is too large.' }`.
   - Otherwise split the string `line` (without its trailing `\n`) into consecutive pieces of at most `RESULT_PART_BYTES` characters, and write them as `result-part` frames with `seq` 0 to `total - 1`.
   - Pieces are cut by characters, not bytes. The client joins the `data` strings, so a cut in the middle of a multibyte character cannot happen at the JSON level.
3. Pacing (P4):
   - The host writes one part, then waits for the socket's `drain` event (or continues at once when `socket.write` returned `true`) before the next part.
   - Pings, events and other answers may go between parts.
   - A part is never counted against `MAX_UNSENT_BYTES` beyond the one in flight.
   - When the client goes away mid-answer, the remaining parts are dropped.
4. `src/main/remote/frames.ts`, `asFrame`: a `result-part` frame is valid when `id` is a valid id, `seq` and `total` are integers with `0 <= seq < total`, and `data` is a string.
5. `src/main/remote/client.ts`:
   - Per call id it keeps the pieces until `total` have arrived, in order. A `seq` that is not the next one ends the connection as `bad frame`, the same as today's bad frames.
   - Parts for an unknown id are ignored.
   - When joined pieces exceed `MAX_ANSWER_BYTES` characters, the call rejects `The answer is too large.` and the remaining parts of that id are ignored.
   - When complete, the joined string is parsed (`JSON.parse`) and checked with `asFrame` as a `result` with the same id. It then goes through the existing `case 'result'` path.
   - A lost connection rejects pending calls as today and drops their pieces.
6. Client log (fix d, P5): every remote call that ends with an error (an `ok: false` result, a rejection on a lost connection, a `Not connected` rejection) writes `log('warn', 'remote', 'remote call failed', { channel, error })`. It never logs arguments or results.

### Part 126b: the attached view (renderer)

7. Load state in `OverviewProvider` (P6, P7):
   - Add `listLoaded: boolean` (false until the first successful `sessions.list()`), `loadError: string | null` and `reloadOverview(): void` to `OverviewValue` (add-only).
   - `sessions.list()` gets a rejection handler that sets `loadError` to the error text.
   - `chatFolder()` keeps a known folder on a rejection, and only sets `''` when it never had one.
   - When `remote:status` reaches `attached` while `listLoaded` is false or `loadError` is set, `sessions.list()`, `chatFolder()` and `diagnostics.get()` are taken again, the same way `watchSessionEvents` re-snapshots (`useSessionEvents.ts:37-43`).
   - `reloadOverview()` does the same on demand.
8. `HostSwitch` (P5, P7), while `showsHost`:
   - With `listLoaded` false and no `loadError`, it shows the line `Loading sessions of <name>…` under the switch.
   - With a `loadError`, it shows `Could not load the sessions of <name>: <error>` and a button `Try again` that calls `reloadOverview()`.
   - Style the lines in `remote.css` with the existing `.host-switch-error` look.
9. `WorkspaceRoute`: while `listLoaded` is false, a `session` route renders nothing (no `missing`, no `trashedAt` call).
10. `useTrashedAt`: a rejected `sessions.trashedAt` leaves the answer `undefined` (nothing shown), not `null`.
11. `ShellProvider`: `select` is a stable `useCallback(route => dispatch({ type: 'select', route }), [])`, used inside the memo.
12. `OverviewProvider`, `app:select-session`: opens the id only when it is in the current `summaries`; otherwise it does nothing.
13. README "Remote hosts" gets one paragraph: answers over 1 MiB go in 1 MiB parts up to 512 MiB, the loading and error lines, and the retry.

## Interfaces

```ts
// src/shared/remote.ts (add-only)
export const RESULT_PART_BYTES = 1024 * 1024
export const MAX_ANSWER_BYTES = 512 * 1024 * 1024
// RemoteFrame gains:
| { t: 'result-part'; id: number; seq: number; total: number; data: string }

// src/renderer/src/overview/OverviewProvider.tsx, OverviewValue gains:
listLoaded: boolean
loadError: string | null
reloadOverview(): void
```

## Decisions

- P1 = decision 1483 (waldo, 2026-11-30): a big answer crosses the connection split into parts that the client joins. Not compression, and not a page of the list.
- P2 = decision 1484 (waldo, 2026-11-30): whether Claunes shows the imported Jarvis runs (`~/waldo-jarvis` and its worktrees) gets its own spec later. This slice only fixes the transport.
- P3 = decision 1485 (waldo, 2026-11-30): parts of 1 MiB, and a whole answer of at most 512 MiB. Over that, the answer is still `The answer is too large.`
- P4 = decision 1486 (waldo, 2026-11-30): the host writes the next part only after `drain`, so a big answer never counts as a slow client.
- P5 = decision 1487 (waldo, 2026-11-30): a failed remote load shows `Could not load the sessions of <name>: <error>` with `Try again` under the switch, and every failed remote call is logged on the client (channel and error, never arguments or results).
- P6 = decision 1488 (waldo, 2026-11-30): the four smaller attached-view bugs are fixed in this slice: the retry on `attached`, the stable `select`, the checked `app:select-session`, and the logging of fix (d).
- P7 = decision 1489 (waldo, 2026-11-30): while the first list is on its way, the window shows `Loading sessions of <name>…` and judges no session as missing.

## Tests (Red first)

Part 126a, `tests/remoteResultParts.test.ts` (fake socket pair and the real `createRemoteHost` and client as in `tests/remoteRoundTrip.test.ts`, temp dirs only):

- "an answer of 3.5 MiB arrives whole in 4 parts": host handler returns an array whose JSON is about 3.5 MiB. Count the `result-part` frames on the wire (4), and the client call resolves to an equal value.
- "an answer of exactly 1 MiB stays one result frame": no `result-part` on the wire.
- "an answer over 512 MiB is too large": use an injected `MAX_ANSWER_BYTES` override or a stubbed `encodeFrame` length (the coder picks one and names it). The client call rejects `The answer is too large.`
- "the host waits for drain between parts": a fake socket whose `write` returns `false` until `drain` is emitted. Exactly one part is written before the drain, and the next one after it.
- "pings and events pass between parts": an event emitted while parts are pending reaches the client before the call resolves.
- "a part out of order is a bad frame": hand-made frames with `seq` 0 then 2. The connection ends as `bad frame`.
- "parts for an unknown id are ignored": no error, no resolved call.
- "a failed remote call is logged": an `ok: false` result. The injected log dep gets `('warn', 'remote', 'remote call failed', { channel, error })`, and no arguments.
- `tests/remoteFrames.test.ts`: add `result-part` validity cases (valid; `seq >= total` null; non-string `data` null). That file belongs to slice 122c; this one test is a named edit.

Part 126b, `tests/overviewRemoteLoad.test.ts` (source and model checks, as the renderer tests are):

- "a rejected list sets loadError and is taken again on attached": a fake api whose first `sessions.list` rejects `The answer is too large.`, then emit `remote:status` `attached`. `list` is called a second time and `listLoaded` becomes true (test through an extracted pure helper or the hook with the repo's existing pattern; the coder names which).
- "a rejected chatFolder keeps a known folder".
- "app:select-session with an unknown id changes nothing".
- "a rejected trashedAt stays undefined".
- "WorkspaceRoute renders nothing while the list is not loaded" (source check of the `listLoaded` guard before `routeTarget`).
- "HostSwitch shows the loading and the error line with Try again" (source check of the two strings and the button).
- `tests/shellSelectStable.test.ts`: "select keeps its identity across a state change".

Named mutations:

- M-a: in `host.ts` drop the drain wait (write all parts at once). "the host waits for drain between parts" must fail.
- M-b: in `OverviewProvider` remove the retry on `remote:status` `attached`. "a rejected list sets loadError and is taken again on attached" must fail.

## Smoke

Two test copies, the fake SDK and `scripts/fake-ssh.sh`, as in the slice 122 smokes (README "Remote hosts"). The host test copy gets a big
session list without touching any real data: the coder seeds the scratch host's database with 100,000 imported-looking session rows
through the app's own repository code in a small script in `/tmp` (never through `~/.claunes`). The client then:

- attaches;
- sees `Loading sessions of Test-Mini…`, then the full list;
- opens a session that is only in that list, and sees no `This session is not in the list.`

A second run kills the host mid-answer: the client shows `Could not load the sessions of Test-Mini: ...`, and after the host restarts,
`Try again` loads the list. Only the pids the coder started are stopped.

Manual steps for waldo: after the release (0.19.3) on both Macs, attach the laptop to the mini.
- **Expected:** `Loading sessions of MacMini1…` for a few seconds, then the full list, and no `not in the list`.
- **Then:** M5 as before.

## Files

126a owns `tests/remoteResultParts.test.ts`; edits `src/shared/remote.ts`, `src/main/remote/frames.ts`, `src/main/remote/host.ts`,
`src/main/remote/client.ts`, one test in `tests/remoteFrames.test.ts`. 126b owns `tests/overviewRemoteLoad.test.ts`,
`tests/shellSelectStable.test.ts`; edits the renderer files in the frontmatter and the README. Both edit `docs/slices/STATUS.md` (own row).

## Done when

Both STATUS rows are `done`, each part had a LAND from `claunes-reviewer`, and 0.19.3 is released and installed on both Macs.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
