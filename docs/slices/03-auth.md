# Slice 03: Account status, login and health check

Wave 1. Depends on: foundations (uses `Profile` type only; takes a `ProfileStore`-like `getProfile(id)` function so it can be tested without slice 02).
Decisions: 17, 18, 40. Owns `src/main/auth/**`, `src/main/ipc/auth.ts`, `tests/auth*.test.ts`.

## Goal

For each profile: who it is signed in as, whether the login is valid, a login flow that confirms the account
afterwards, periodic checks, and warnings for credentials that would outrank the login.

## Facts

`docs/SDK-FACTS.md`: "CLI commands" (`claude auth status --json`, `claude auth login --claudeai`), "Auth precedence",
"Keychain". The CLI runs through `cliRunner` with `buildSessionEnv({ base: process.env, configDir, loginShellPath })`.

## Files and interfaces

`src/main/auth/status.ts`
```ts
export function parseAuthStatus(stdout: string): { loggedIn: boolean; email: string | null; organization: string | null; subscriptionType: string | null; expiresAt: string | null }
export async function checkAccount(profile: Profile, deps: { cli: CliRunner; env: Record<string,string>; settingsWarnings: () => string[] }): Promise<AccountStatus>
```
`state` is `logged_in` when `loggedIn` is true, `needs_login` when false, `error` when the CLI exits non-zero or the
JSON is invalid (the `warnings` array then holds the stderr tail, max 300 chars). `accountChanged` is true when the
profile has a `lastAccountEmail` and it differs from the current email (decision 40).

`src/main/auth/warnings.ts`: `settingsWarnings(configDir)` reads `<configDir>/settings.json` if present and returns a
warning when `apiKeyHelper` is set, and one when `env` contains any name from `SCRUBBED_ENV_NAMES`. Invalid JSON gives
one warning "settings.json is not valid JSON".

`src/main/auth/login.ts`
```ts
export async function login(profile: Profile, deps, onOutput: (text: string) => void): Promise<AccountStatus>
```
Starts `claude auth login --claudeai` with `cli.start`, forwards stdout/stderr lines to `onOutput` (the UI shows them,
including a pasted-code prompt), waits for exit (10 minute timeout, then kill and `error`), then runs `checkAccount`.
It does NOT decide whether the account is right; the UI asks the user to confirm (decision 17) and calls `logout` on
"wrong account".

`src/main/auth/monitor.ts`: `startAuthMonitor({ profiles: () => Profile[], check, interval = 15 min, onStatus })` checks
all live profiles at start and every interval, and exposes `recheck(profileId)` for the session manager to call on an
auth error (decision 18). Stores results in memory (`getLastStatus(id)`); persists `lastAccountEmail`, `lastAuthState`,
`lastAuthCheckedAt` through an injected `persist(id, fields)` callback (slice 02's store provides it; until merged, the
IPC file passes a no-op).

`src/main/ipc/auth.ts`: `registerAuth()` for `api.auth.*`; emits `profile:auth` events through `emitEvent`.

## Tests (fake `CliRunner` that returns scripted stdout/exit codes)

- parseAuthStatus: logged in JSON with email, org and subscription; logged out JSON; garbage → throws.
- checkAccount: maps the three states; `accountChanged` true only when the stored email differs; stderr tail on error.
- settingsWarnings: apiKeyHelper, scrubbed env names, invalid JSON, missing file (no warnings).
- login: forwards output lines; exit 0 then status logged in; exit 1 → `error` state with the stderr; timeout path with a fake clock.
- monitor: runs at start for every profile, again after the interval (fake timers), `recheck` runs one profile, `onStatus` receives each result, `persist` called with the three fields.

## Smoke

With `CLAUNES_HOME` set to a scratch folder and the default profile present, run in the DevTools console
`await window.claunes.auth.status(<default id>)` and check it reports the real `~/.claude` account as logged in (read
only; no login is started). Do not run `login` in the smoke test: that needs waldo's browser. List it in the final
message as the manual step for waldo.

## Done when

README rules; the monitor is started from `src/main/index.ts` after the profile store exists (if slice 02 is not merged
yet, start it with an empty profile list and leave a one-line TODO naming slice 02).
