# waldo.Claunes.Agents: notes for future sessions

Electron + React + TypeScript app using the official Claude Agent SDK, one window for several Claude accounts.
Read `DECISIONS.md` first: a decision not covered there goes to waldo, never guessed. Verified SDK and CLI facts live in
`docs/SDK-FACTS.md`; the work is cut into slices in `docs/slices/` (README has waves, ownership and the rules); the
`claunes-slice` skill is the workflow for completing one.

Layout: `src/main` holds all logic and process work (`db`, `profiles`, `auth`, `mcp`, `sessions`, `archive`,
`overview`, `platform`, `ipc`), `src/preload` the generic bridge (frozen), `src/renderer` the React UI, `src/shared`
the types across processes (add-only), `tests` Vitest with the fake SDK in `tests/fakes`, `scripts` probes, smoke and release.

Build and test: `npm test` (runs under Electron's Node so native modules match), `npm run typecheck`, `npm run build`,
`npm run dev`, `npm run app`, `scripts/smoke.sh`. Every dependency stays pinned to an exact version. Verify SDK and CLI
behaviour against `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts` or code.claude.com before building on it.

## Safety rules (non-negotiable)

- Automated tests use only temp dirs (`CLAUNES_HOME`), fixtures and the fake SDK. Manual runs use a scratch
  `CLAUNES_HOME` and `Test-*` profiles. The real `~/.claude` is a SOURCE-ONLY profile (decision 60) and read-only in every check: no
  sessions, no logins and no `claude auth status` on it, and never log in, log out, sync servers into it or change its
  settings during a check. Claunes enforces this in the main process via `isSourceOnly()`; keep it that way.
- Claunes writes into a config dir only through approved actions: decision 31 (`cleanupPeriodDays`), MCP sync through
  `claude mcp`, and the symlinks of decision 11. Never read, log or copy tokens. `.credentials.json` and `.claude.json`
  are never linked. Never touch `~/.clauth`.
- No hard deletes. Trash only for config dirs, never for the archive. Archive code only copies.
- No telemetry or network calls of the app's own.
- Build every session env with `buildSessionEnv()`: the SDK's `env` replaces the environment, and the builder scrubs
  every credential that outranks the login.
- Parallel sessions: stay inside your slice's files; shared files only as the slices README allows.
