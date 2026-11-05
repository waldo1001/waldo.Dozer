# Slice status

Update your own row only. States: `todo`, `in progress (session name)`, `done (commit)`, `blocked (why)`.

| Slice | State | Notes |
|---|---|---|
| 01 Database | done (5e99de6) | SQLite via `getDb()`; repos in `src/main/db/repositories.ts` (`make*Repo(db)` for tests). Unknown account is `profileId ''` in memory, NULL on disk. |
| 02 Profiles | done (see git log: Slice 02) | `ProfileStore` via `getProfileStore()`; now wired into slices 03 (profiles, persist, login-shell PATH), 04 (`ipc/mcp.ts`) and 06 (`profileLookup.ts`, `loginShellPath`); their notes on a pending slice 02 are obsolete. |
| 03 Auth | done | main-process auth service, monitor and IPC; profile list and persist are injected in `src/main/index.ts` until slice 02 (TODO there) |
| 04 MCP drift | done (84134d6) | Profiles come from an injected function; reads `profiles.json` until slice 02's `ProfileStore` is wired (TODO in `src/main/ipc/mcp.ts`). |
| 05 App shell | todo | wave 2 |
| 06 Session manager | done | Fake-SDK tests only; real-account smoke failed on an expired OAuth refresh, rerun needs waldo (see README) |
| 07 Chat UI | done (see git log: Slice 07) | `ChatPane` renders any `ChatEvent[]`; fixture route `CLAUNES_FIXTURE=chat`. Markdown links are inert until main opens them externally; no image previews until the CSP allows `img-src data:`. |
| 08 Overview | todo | wave 2 |
| 09 Archive copy | todo | |
| 10 Archive index | todo | wave 2 |
| 11 Archive browser | todo | wave 3 |
| 12 Pickers | todo | wave 3 |
