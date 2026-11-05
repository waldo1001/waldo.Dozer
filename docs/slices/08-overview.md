# Slice 08: Many sessions, Needs me, notifications, shortcuts, quit guard, titles, persistence

Wave 2. Depends on: 06, 07, 02 merged (01 for persistence). Decisions: 20, 22, 23, 24, 25, 26, 27, 28.
Owns `src/main/overview/**`, `src/renderer/src/overview/**`, `tests/overview*.test.ts`; may extend
`src/main/sessions/manager.ts` (slice 06 is merged by now) and `src/main/sessions/repository.ts` with the SQLite
implementation backed by slice 01's `sessionsRepo`.

## Goal

The sidebar tree Profile → Project → Session with status badges, the Needs me list at the top, macOS notifications and
the dock badge, Cmd+1..9 / Cmd+K / Cmd+. shortcuts, the quit guard, generated titles, Done, resume of past sessions,
and the new-session dialog.

## Files

- `src/main/overview/needsMe.ts` (pure): `needsMeList(summaries): SessionSummary[]` = waiting sessions sorted by
  `needsMeSince` ascending, then unread idle ones the same way.
- `src/main/overview/notifications.ts`: on summary changes, `new Notification({ title, body, silent })` with the rules
  of decision 23 (waiting: sound; finished/error: silent; none for the session the renderer reports as viewed through a
  new `api.sessions.setViewed(id | null)` method you add to `contracts.ts`). Click focuses the window and selects the session.
- `src/main/overview/dockBadge.ts`: `app.dock.setBadge(count ? String(count) : '')` with count = waiting sessions (decision 24).
- `src/main/overview/quitGuard.ts`: `before-quit` handler: when any session is working or waiting, prevent, emit
  `app:quit-requested` with the list, and quit for real after `api.sessions.confirmQuit()` (add to contracts) calls
  `manager.quitAll()`; a second quit while the dialog is open quits anyway.
- `src/main/overview/titles.ts`: after the first `turn_result`, run `generateTitle(firstMessage, firstReply)` through a
  one-turn SDK query under the same profile with `maxTurns: 1`, `permissionMode: 'dontAsk'`, `tools: []`, model from
  `profile.defaultModel ?? 'claude-haiku-5-5'`, prompt "Reply with a 3 to 6 word title for this conversation, no quotes".
  Only applies when `titleSource === 'first_message'` (decision 25). Failures are logged and ignored.
- `src/main/sessions/sqliteRepository.ts`: `SessionRepository` over `sessionsRepo`; at start, sessions in `working` or
  `waiting` from a previous run become `interrupted`.
- `src/renderer/src/overview/Tree.tsx`, `NeedsMe.tsx`, `QuickSwitcher.tsx` (Cmd+K; fuzzy over title, project basename,
  profile name; implement a small scorer in `fuzzy.ts`, tested), `NewSessionDialog.tsx` (profile select, project folder
  with recent list from `projectsRepo.recent` through a new `api.sessions.recentProjects()` and a folder picker through
  a new `api.sessions.pickFolder()` that uses `dialog.showOpenDialog` in main, optional first message), `shortcuts.ts`
  (Cmd+1..9 follow the Needs me order, Cmd+. → stop, Cmd+N → new session, Cmd+K → switcher), `QuitDialog.tsx`,
  `SessionView.tsx` (header with profile color, project, model and mode text, Done button; `ChatPane` from slice 07 below).
- `App.tsx`: replace the placeholder detail with `SessionView`, mount `NeedsMe` in the sidebar's `top` slot and `Tree`
  in `tree`.

## Behaviour

1. Status badges: 🟢 working, 🟠 waiting, ⚪ idle (bold title when unread), 🔴 error, ⏸ interrupted, ✅ done (hidden from
   the tree, shown in the archive browser later).
2. Opening a session calls `markRead` and `setViewed`.
3. Done sessions leave the tree; the project node disappears when empty.
4. Resume: a Done or interrupted session opened and sent a message continues through slice 06's resume path.

## Tests

needsMe ordering; fuzzy scorer; quit guard logic as a pure decision function (`shouldPreventQuit(summaries)`); title
prompt builder and the "only when first_message" rule; SQLite repository round-trip and the startup interruption rule;
dock badge count function.

## Smoke

Scratch home, the real default profile (read-only config dir), a scratch project folder: start two sessions with short
prompts, see both badges move, see Needs me fill, use Cmd+1 and Cmd+K, quit with one running and confirm the dialog
and the `interrupted` badge after relaunch. Notification: trigger a permission by asking the agent to run `ls`.

## Done when

README rules; `api.sessions` additions documented in `contracts.ts`.
