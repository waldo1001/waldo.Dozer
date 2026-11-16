---
slice: 79
title: Codex Markdown Export
depends: 78
owns.79: tests/codexExport.test.ts
edits.79: src/main/archive/export.ts, src/main/ipc/archive.ts, src/main/sessions/manager.ts, src/main/archive/codexReplay.ts, tests/archiveBrowser.export.test.ts
---

# Slice 79: Codex Markdown Export

`now`, released 2026-11-16. Depends on: 78 (shares manager.ts). Decisions: 814, 815, 828 (77b), P1-P4 below = 829-832.
waldo, 2026-11-16: "I want that fixed too" (the known gap of 77b, its P-g). One part, one session.

## Goal

Export (Save as Markdown and `archive.exportMarkdown`) of a Codex session gives its conversation, from the same read-only source as the
archive window: `thread/read` through a short process on the Codex account, else the archive copy. A Claude session's export is unchanged.

## Verified against the code (2026-11-16, origin/main d4419c2)

| Fact | Where | Consequence |
|---|---|---|
| `exportMarkdown` calls `replayEvents` (the Claude transcript reader) for every session | `src/main/archive/export.ts:104-108` | a Codex session exports empty or wrong |
| The archive window already routes Codex through `archiveReplay(cdb, id, codexRoute)` | `src/main/ipc/archive.ts` (`replay`), `src/main/archive/replay.ts:220` | export reuses the same route |
| `manager.codexArchiveReplay(summary)` is read-only, Codex accounts only, and applies `limitEvents` defaults (20,000 events, 50,000 chars) | `src/main/sessions/manager.ts:719`, `src/main/archive/codexReplay.ts` (`limits` input) | export must pass unlimited limits, as the Claude export does (`maxToolOutput: Infinity, maxEvents: Infinity`) |
| `toMarkdown` headings are `## You` / `## Claude`; `codex_picture` and `notice` events are dropped | `export.ts:48-82` | P2, P3 |

## Build

1. `exportMarkdown` and `saveExport` take the Codex route as an argument (as `archiveReplay` does) and call
   `archiveReplay(cdb, id, codexRoute, { maxToolOutput: Infinity, maxEvents: Infinity })`; `ipc/archive.ts` passes
   `(summary) => sessionManager().codexArchiveReplay(summary, { maxEvents: Infinity, maxToolOutput: Infinity })`.
2. `codexArchiveReplay` gains an optional limits argument passed to `codexReplay`'s `limits`. Default unchanged (the window keeps its caps).
3. `toMarkdown` takes the agent name: `## Codex` for a Codex session (the row has a thread id or a Codex account), else `## Claude`.
4. A `codex_picture` event becomes a line `Picture: <prompt>` (no prompt: `Picture`) under the agent heading. No image bytes, no path.
5. A `notice` event becomes a quoted line `> <text>` (so the archive-copy notice "Shown from the archive copy: only the messages, without
   tools or pictures." travels with the export).
6. Nothing else changes: same front matter, same file name, same 0600 write, same secrets note.

## Choices (decisions 829-832)

| P | Choice | Answer |
|---|---|---|
| P1 | Source | The archive window's read-only route, unlimited for export. |
| P2 | Agent heading | `## Codex` for a Codex session. |
| P3 | Pictures | `Picture: <prompt>` line, no bytes. |
| P4 | Notices | Kept as quoted lines. |

## Tests (tests/codexExport.test.ts)

- A Codex row exports `## You` / `## Codex` with the thread's messages (fake `thread/read`), the `Picture: <prompt>` line, no limit notice for
  more than 20,000 events (use a small fake count with limits proven unlimited: assert the route was called with `Infinity`).
- Account gone: the archive copy is exported with the quoted notice.
- A Claude row's export is byte-identical to before (existing `archiveBrowser.export.test.ts` stays green).
- Read-only: archive and Codex home snapshots unchanged; the short process is stopped.
- Mutation: route the export back to `replayEvents`; the Codex test must fail.

## Smoke

Test copy (`scripts/build-app-copy.sh --adhoc`, scratch `CLAUNES_HOME` and `HOME`, fake Codex): run a Codex session with a picture, open it in
the archive, Export: the file has `## Codex`, the reply and `Picture: ...`.

## M1 (waldo)

Export a real Codex session from the archive and open the file.

## 79 notes (coder)

- P-a: `exportMarkdown` and `saveExport` take the Codex route as a required argument after `profiles` (`saveExport(cdb, id, profiles, codexRoute, deps)`); the existing `saveExport` calls in `archiveBrowser.export.test.ts` pass `async () => []` (a Claude row never calls it). No behaviour of the Claude export changed.
- P-b: the unlimited limits are one constant, `EXPORT_REPLAY_LIMITS` (`{ maxToolOutput: Infinity, maxEvents: Infinity }`) in `export.ts`, used for the Claude replay and by `ipc/archive.ts` for the Codex route, so a test can assert them.
- P-c: the agent heading is `Codex` when the row has `codexThreadId` (the same test `archiveReplay` uses to take the Codex route); the account is not looked at.
- P-d: `fromArchiveCopy` in `codexReplay.ts` cut the copy to a fixed 20,000 messages before `limitEvents`; it now uses `limits.maxEvents` when given (default unchanged), or the export of a long archive copy would be cut silently.
- P-e: every whitespace run of a picture prompt (also a bare CR) becomes one space, one `Picture:` line; a notice is split on CRLF, CR or LF and gets `> ` on every line (review fix). A notice before the first message sits between the front matter and the first heading. `toMarkdown` also quotes notices for a Claude export, but the unlimited Claude replay produces none.
- P-d is covered by a test (archive copy of 20,002 messages through the export route); reverting `codexReplay.ts` to the fixed `MAX_EVENTS` fails it (review fix).
- Smoke: test copy with fake SDK, login and Codex, scratch `CLAUNES_HOME` and `HOME`; `archive.exportMarkdown` through the window bridge (the save dialog cannot be clicked headless). The archive-copy fallback is covered by the unit test only.
