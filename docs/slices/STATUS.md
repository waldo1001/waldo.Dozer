# Slice status

Update your own row only. States: `todo`, `in progress (session name)`, `done (commit)`, `blocked (why)`.

| Slice | State | Notes |
|---|---|---|
| 01 Database | done (see git log: Slice 01) | SQLite via `getDb()`; repos in `src/main/db/repositories.ts`. Smoke found a foundation bug: the preload's Proxy groups fail contextBridge cloning, so `window.claunes` is undefined (see commit body). |
| 02 Profiles | todo | |
| 03 Auth | todo | |
| 04 MCP drift | done (84134d6) | Profiles come from an injected function; reads `profiles.json` until slice 02's `ProfileStore` is wired (TODO in `src/main/ipc/mcp.ts`). |
| 05 App shell | todo | wave 2 |
| 06 Session manager | todo | |
| 07 Chat UI | todo | |
| 08 Overview | todo | wave 2 |
| 09 Archive copy | todo | |
| 10 Archive index | todo | wave 2 |
| 11 Archive browser | todo | wave 3 |
| 12 Pickers | todo | wave 3 |
