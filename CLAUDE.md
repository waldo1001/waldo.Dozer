# waldo.Claunes.Agents: notes for future sessions

Electron + React + TypeScript app using the official Claude Agent SDK. Read `DECISIONS.md` first: any decision not covered
there goes to waldo through the question tool, then gets appended.

Layout: `src/main` holds all logic and process work, `src/preload` the typed bridge, `src/renderer` the React UI,
`src/shared` the types across processes, `tests` Vitest, `scripts` probes and release.

Build and test: `npm test` (runs under Electron's Node, so native modules match), `npm run typecheck`, `npm run dev`, `npm run app`.
Every SDK and Electron dependency stays pinned to an exact version. Verify SDK and CLI behaviour against the installed
types or the docs at code.claude.com before building on it.

## Safety rules (non-negotiable)

- Automated tests use only temp dirs and a fake SDK. Manual runs use `Test-*` profiles.
- Claunes reads `~/.claude` and writes there only through approved actions: decision 31, and MCP sync through `claude mcp`.
- Never read, log or copy tokens. `.credentials.json` and `.claude.json` are never linked. Never touch `~/.clauth`.
- No hard deletes. Trash only for config dirs, never for the archive. Archive code only copies.
- No telemetry or network calls of the app's own.
- Build every session env explicitly: the SDK's `env` replaces the environment. Scrub `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
  `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_PROFILE`, federation variables and `CLAUDE_CODE_USE_*`.
