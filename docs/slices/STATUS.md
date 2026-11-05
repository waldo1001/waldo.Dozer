# Slice status

Update your own row only. States: `todo`, `in progress (session name)`, `done (commit)`, `blocked (why)`.

| Slice | State | Notes |
|---|---|---|
| 01 Database | done (5e99de6) | SQLite via `getDb()`; repos in `src/main/db/repositories.ts` (`make*Repo(db)` for tests). Unknown account is `profileId ''` in memory, NULL on disk. |
| 02 Profiles | done (see git log: Slice 02) | `ProfileStore` via `getProfileStore()`; now wired into slices 03 (profiles, persist, login-shell PATH), 04 (`ipc/mcp.ts`) and 06 (`profileLookup.ts`, `loginShellPath`); their notes on a pending slice 02 are obsolete. |
| 03 Auth | done | main-process auth service, monitor and IPC; profile list and persist are injected in `src/main/index.ts` until slice 02 (TODO there) |
| 04 MCP drift | done (84134d6) | Profiles come from an injected function; reads `profiles.json` until slice 02's `ProfileStore` is wired (TODO in `src/main/ipc/mcp.ts`). |
| 05 App shell | done | Layout with slots `top` and `tree` (App.tsx passes none yet), profile screens, settings with the "Chat fixture" entry (`CLAUNES_FIXTURE=chat` still opens it bare). Sticky account-change warning: `Profile.pendingAccountChange` + `auth.acknowledgeAccountChange`. Markdown links open externally through `src/shared/externalUrl.ts`. |
| 06 Session manager | done | Fake-SDK tests only; real-account smoke failed on an expired OAuth refresh, rerun needs waldo (see README) |
| 07 Chat UI | done (see git log: Slice 07) | `ChatPane` renders any `ChatEvent[]`; fixture route `CLAUNES_FIXTURE=chat`. Markdown links are inert until main opens them externally; no image previews until the CSP allows `img-src data:`. |
| 08 Overview | done (see git log: Slice 08) | Tree, Needs me, Cmd+1..9/K/./N, notifications, dock badge, quit guard, titles, SQLite sessions. `CLAUNES_FAKE_SDK=1` runs sessions on a scripted fake (`devFakeSdk.ts`) for later checks. Mounted in slice 05's Layout slots (`top`: Needs me and the Fake SDK badge, `tree`: tree) with the route `{ kind: 'session' }`. |
| 09 Archive copy | done (see git log: Slice 09) | Roots are injected (`archive/copy/roots.ts`); the profile store minus the default profile, plus the smoke fixture root (`CLAUNES_ARCHIVE_FIXTURE_ROOT`, needs `CLAUNES_HOME`). Slice 10 turns on the default profile (`~/.claude`) and slice 06/08 should call `copyNow()` at session end. |
| 10 Archive index | done (see git log: Slice 10) | `createArchiveIndex` (`archive/index/service.ts`) is fed by `startArchiveCopy({ onCopied, onProgress, onPass })`; `search`/`status` are in `ipc/archive.ts`, `replay`/`exportMarkdown` still throw for slice 11. Only top-level transcripts are indexed (sub-agent files are archived, not indexed). The default profile is archived only while `CLAUNES_HOME` is unset. |
| 11 Archive browser | done (see git log: Slice 11) | Sidebar "Archive" entry and `ArchiveBrowser` (search, filters, read-only replay, Resume under the hit's own profile, Markdown export, cleanupPeriodDays offer). `archive.replay/exportMarkdown/saveExport/cleanupOffers/applyCleanup/dismissCleanup` in `ipc/archive.ts`; session-end copy and import `idle` wired in `main/index.ts`. `archive:progress` and `status()` gained `copy` and `indexing`. Not verified: the native save dialog and a live session-end copy (the fake SDK writes no transcript). |
| 12 Pickers | done (see git log: Slice 12) | Model and mode pickers in the session header and a model picker in `ProfileForm`; `PlanCard` for `ExitPlanMode`; `api.sessions.models(profileId)`. Checked on the fake SDK only: the real `ExitPlanMode` input shape and real model list are unverified (docs/SDK-FACTS.md). |
| 14a Accounts store and auth | todo | |
| 14b Setup injection | done (see git log: Slice 14b) | `src/main/setups/{build,options}.ts` and the manager: every start, resume and title query gets the account config dir plus the profile's setup (plugin `shared`, settings, installed plugins, MCP, CLAUDE.md). Temporary adapter in `sessions/singleton.ts` (TODO 14a): account = profile, empty MCP reader. `sessions.account_id` (migration 003). Fixture probe: `scripts/probe-setup-options.ts`. |
| 14c Accounts UI | todo | after 14a |
