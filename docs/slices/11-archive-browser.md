# Slice 11: Archive browser, replay, resume, export, cleanup offer

Wave 3. Depends on: 10, 07, 05 merged (08 for resume). Decisions: 28, 31, 35 (no retros yet).
Owns `src/renderer/src/archive/**`, `src/main/archive/export.ts`, `src/main/archive/replay.ts`.

## Goal

A searchable archive view: filters by profile, project and date range, result list with snippets, read-only replay in
the chat renderer, "Resume" when Claude Code still has the session, Markdown export, and the one-time
`cleanupPeriodDays` offer.

## Files

- `src/main/archive/replay.ts`: `replayEvents(sessionId): ChatEvent[]` built from the archived transcript with the
  same translation rules as slice 06's `translate()` applied to transcript lines (reuse `parseTranscript` for reading,
  then map `user`/`assistant` lines to `user_message`, `assistant_message`, `tool_result`). Replace the stub in
  `src/main/ipc/archive.ts`.
- `src/main/archive/export.ts`: `toMarkdown(events, meta): string`: front matter (session id, profile, project, start,
  end, turns), then `## You` / `## Claude` sections, tool calls as collapsed `<details>` blocks with the summary line
  from slice 07's `toolSummary` (move that function to `src/shared/toolSummary.ts` so main can use it; update slice
  07's import). `api.archive.exportMarkdown` returns the text; the renderer offers Save through a new
  `api.archive.saveExport(sessionId)` that uses `dialog.showSaveDialog` in main.
- `src/main/archive/cleanupOffer.ts`: `readCleanupPeriod(configDir)` and `offerCleanup(profile)`: reads the shared
  `settings.json`, and when `cleanupPeriodDays` is absent or below 365, returns the proposal. `applyCleanup(configDir)`
  writes `cleanupPeriodDays: 365` by reading the JSON, setting the key, and writing it back atomically; it is the only
  settings write in the app (decision 31) and runs only after the user clicks Apply. Offered once per source profile
  (remember in `profiles.json` field `cleanupOfferedAt`, add it to `Profile` as optional).
- `src/renderer/src/archive/ArchiveBrowser.tsx`: search box, filter row, result list (title, profile color, project
  basename, date, snippet with the `[[ ]]` markers rendered as `<mark>`), detail with `ChatPane readOnly` and buttons
  Resume (enabled when `resumable`, starts a session through `api.sessions.start({ resumeSessionId })` under the
  hit's profile; for `attribution === 'mixed'` the user picks the profile first) and Export.
- `App.tsx`: an "Archive" entry in the sidebar's top area opening the browser.

## Tests

replayEvents on a fixture transcript (order, tool result attachment); toMarkdown golden test; cleanup offer logic
(absent, 30, 400, invalid JSON) and the atomic write on a temp file.

## Smoke

Scratch home with the slice 09 fixture profile: search, open a hit, export to a scratch file, see the cleanup offer for
the fixture profile and apply it there (never on the real `~/.claude` in the smoke test).

## Done when

README rules; the browser is reachable; `STATUS.md`.
