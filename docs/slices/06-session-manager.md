# Slice 06: Session manager, permission broker and event log

Wave 1. Depends on: foundations (`sdkClient.ts`, `env.ts`, `sessionState.ts`, fake SDK). Decisions: 5, 6, 13, 16, 20,
21, 22, 25, 39. Owns `src/main/sessions/**`, `src/main/ipc/sessions.ts`, `tests/sessions*.test.ts`.

## Goal

Run any number of Claude Code sessions in the main process, one SDK query per session, translate SDK messages into
`ChatEvent`s, drive the status through `transition()`, broker permissions and questions to the UI, and expose
`api.sessions.*`. Persistence to SQLite is slice 08's job; this slice keeps everything in memory behind a small
`SessionRepository` interface it defines (`src/main/sessions/repository.ts`, in-memory implementation included) so
slice 08 can swap in the database.

## Facts

All in `docs/SDK-FACTS.md`: "Starting a session", "env option", "Message shapes", "Permissions and questions".
The profile is looked up through an injected `getProfile(id): Profile` (slice 02's store once merged; tests pass a stub).

## Files and interfaces

`src/main/sessions/manager.ts`
```ts
export interface SessionManagerDeps {
  sdk: SdkClient
  getProfile(id: ProfileId): Profile
  repository: SessionRepository
  emit<E extends keyof ClaunesEvents>(event: E, payload: ClaunesEvents[E]): void
  loginShellPath?: () => Promise<string | undefined>
  claudePath: string                     // bundledClaudePath()
  now?: () => Date
}
export class SessionManager {
  constructor(deps: SessionManagerDeps)
  list(): SessionSummary[]
  start(request: NewSessionRequest): Promise<SessionSummary>
  send(id, text, attachments?): Promise<void>
  answer(id, requestId, answer: PermissionAnswer): Promise<void>
  stop(id): Promise<void>                // interrupt(); status via 'interrupt'
  markDone(id): Promise<void>
  markRead(id): Promise<void>
  rename(id, title): Promise<void>       // titleSource 'manual'
  setModel(id, model | null): Promise<void>
  setPermissionMode(id, mode): Promise<void>
  events(id): ChatEvent[]
  isProfileBusy(profileId): boolean      // any session of the profile in working or waiting
  quitAll(): Promise<void>               // decision 22: interrupt every working/waiting session, status 'app_quit'
}
```
`src/main/sessions/busy.ts` exports `isProfileBusy` bound to the singleton manager (slice 02 may have created a stub; replace it).
`src/main/sessions/translate.ts`: pure `translate(message: SDKMessage): ChatEvent[]` per the "Message shapes" table.
`src/main/sessions/permissions.ts`: `PermissionBroker` with `ask(sessionId, toolName, input, options): Promise<PermissionResult>`
that creates a `PermissionRequest`, emits it, and resolves when `answer()` arrives; `toResult(answer, options)` is pure:
`allow_once` → `{behavior:'allow', updatedInput: input}`; `allow_session` → same plus `updatedPermissions` = suggestions
with `destination === 'session'` only; `deny` → `{behavior:'deny', message: note ?? 'Denied by the user'}`;
`answer` → `{behavior:'allow', updatedInput}`. Abort signal → request removed, resolved as deny.
`src/main/sessions/input.ts`: `PromptQueue` turning `send()` calls into the `AsyncIterable<SDKUserMessage>` the SDK consumes.

## Behaviour

1. `start()`: creates the id locally as `crypto.randomUUID()` and passes it as `options.sessionId` so the Claude session id
   equals ours (or passes `resume: request.resumeSessionId` and uses that id). Options: `cwd: projectPath`,
   `env: buildSessionEnv(...)`, `pathToClaudeCodeExecutable`, `includePartialMessages: true`, `permissionMode`
   (request → profile default → 'default'), `model` (request → profile default → undefined),
   `settings: sessionSettingsOverride(profile)`, `canUseTool: broker.ask`, `abortController`, `stderr` → log.
   Then pushes the first message, status `send`, emits `session:summary`.
2. Every SDK message goes through `translate()`; events are appended to the session's log and emitted as `session:event`.
   `result` success → `turn_finished`, `unread = true`, `needsMeSince = now`; `result` error → `turn_failed`.
   Stream end without a result while working → `process_exited`.
3. A permission request → `permission_requested` with `waitingKind` `'question'` when `toolName === 'AskUserQuestion'`,
   else `'permission'`; `needsMeSince = now`. The answer → `permission_answered`, `needsMeSince = null`.
4. Title: `first_message` = first 80 chars of the first user message, single line. Generated titles are slice 08.
5. `send()` while waiting throws `InvalidTransition`; the UI prevents it. `send()` on a `done`, `error` or `interrupted`
   session whose SDK run has ended starts a new query with `resume: id` (same options) before pushing the message.
6. `markRead`: `unread = false`, `needsMeSince = null` unless status is `waiting`.
7. Summaries are written to the repository on every change and emitted as `session:summary`.

## Tests (fake SDK; `getProfile` stub; in-memory repository; collected emits)

- start passes the scrubbed env with the profile's config dir, `sessionId`, `cwd`, `includePartialMessages`, the profile's default mode and model, and the telemetry override for a profile with telemetry off.
- the first prompt arrives on the SDK input stream as a user message with the text.
- translate: each row of the "Message shapes" table, plus unknown subtypes → `[]`, plus subagent messages keep `parentToolUseId` (add that optional field to the events you need; contracts are add-only).
- a permission request flips the status to waiting with the right `waitingKind` and emits `permission_request`; `allow_session` returns only session-destination updates; `deny` carries the note; AskUserQuestion answer returns `updatedInput`.
- result success → idle + unread + `turn_result`; result error → error; stream end mid-turn → error.
- stop calls `interrupt` and status becomes idle; markDone refuses while working; quitAll interrupts two working sessions and marks them interrupted.
- send after done starts a second SDK run with `resume` equal to the id.
- isProfileBusy true while a session of that profile is working.

## Smoke (needs a logged-in profile: the real default profile, read-only on its config dir)

With `CLAUNES_HOME` scratch, in the DevTools console: `await window.claunes.sessions.start({profileId, projectPath: <a scratch git folder>, firstMessage: 'Reply with the single word pong and stop.'})`,
subscribe to `session:event` and confirm an `assistant_message` with "pong" and a `turn_result`. Then start one with
`firstMessage: 'Use AskUserQuestion to ask me which color I like, options red and blue.'`, confirm a `permission_request`
with `toolName 'AskUserQuestion'`, answer it, and record the exact `answers` shape that worked in `docs/SDK-FACTS.md`.
If no profile is logged in, stop and report that the smoke needs waldo's login.

## Done when

README rules; `registerSessions()` wired; the `app:quit-requested` flow is NOT in this slice (slice 08), but `quitAll()` exists.
