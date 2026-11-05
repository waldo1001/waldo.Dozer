# Slice 04: MCP server drift and one-click sync

Wave 1. Depends on: foundations. Decisions: 14, 41. Owns `src/main/mcp/**`, `src/main/ipc/mcp.ts`, `tests/mcp*.test.ts`.

## Goal

Show which user-scope MCP servers each profile has, which are missing where, flag secrets, and copy a server to other
profiles through the official `claude mcp add-json` command. Nothing is changed without an explicit `sync` call.

## Facts

`docs/SDK-FACTS.md`, "Config files per config dir": user-scope servers live in `<configDir>/.claude.json` under
`mcpServers` when `CLAUDE_CONFIG_DIR` is set. The plain terminal `claude` (variable unset) uses `~/.claude.json`, which on
waldo's Mac holds 10 servers that the Dynex profile (decision 41) does not see. That file is a read-only extra source
named "terminal (~/.claude.json)" in the drift view.

Server config shapes (sdk.d.ts `McpStdioServerConfig`, `McpSSEServerConfig`, `McpHttpServerConfig`): `type?`,
`command`/`args`/`env` for stdio, `url`/`headers` for sse and http.

## Files and interfaces

`src/main/mcp/read.ts`: `readUserServers(configFile: string): Record<string, unknown>` (missing file → `{}`; invalid
JSON → throws `McpReadError`). Reads only the `mcpServers` key; never logs values.

`src/main/mcp/secrets.ts`: `looksSecret(key: string, value: unknown): boolean` true for keys matching
`/token|secret|key|password|authorization|cookie/i` or values matching `/^(sk-|ghp_|xox[bap]-|Bearer )/`;
`serverHasSecrets(config): boolean` scans `env` and `headers`.

`src/main/mcp/drift.ts`: `computeDrift(sources: { id: string; servers: Record<string, unknown> }[]): McpServerDrift[]`
pure; `presentIn`/`missingIn` list source ids; sorted by name.

`src/main/mcp/sync.ts`: `syncServer(name, from: { configFile }, to: { profile }[], deps: { cli, envFor })`: reads the
config from `from`, runs `claude mcp add-json <name> <json> --scope user` per target with that target's env, returns
per-target `{ profileId, ok, message }`. Refuses when the target already has the server (no overwrite).

`src/main/ipc/mcp.ts`: `registerMcp()` building the sources from the live profiles plus the terminal file.

## Tests

- readUserServers: fixture files (present, missing, invalid).
- looksSecret and serverHasSecrets on stdio env and http headers; a plain `PATH` env is not a secret.
- computeDrift: three sources with overlapping servers; empty sources.
- syncServer with a fake CLI: builds the right `add-json` arguments per target, skips targets that already have it, reports a failed exit.

## Smoke

In the DevTools console of a scratch-home app: `await window.claunes.mcp.drift()` shows the terminal source's 10
servers missing in the default profile. Do NOT sync into the real default profile during the smoke test; sync only
into a `Test-*` profile created for the check, then delete that profile.

## Done when

README rules; `registerMcp()` wired; `STATUS.md`.
