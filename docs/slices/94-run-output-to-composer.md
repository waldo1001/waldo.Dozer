---
slice: 94
title: Run output to the composer
parts: 94a, 94b
depends: 24
owns.94a: src/main/terminal/runCapture.ts, tests/terminalRunCapture.test.ts, tests/terminalRunOutput.test.ts
edits.94a: src/main/terminal/service.ts, src/main/terminal/shellInit.ts, tests/fakes/fakePty.ts, tests/terminalShellInit.test.ts, tests/terminalShellInit.real.test.ts
owns.94b: src/renderer/src/terminal/runOutputDraft.ts, tests/terminalRunOutputDraft.test.ts
edits.94b: src/renderer/src/App.tsx, src/renderer/src/overview/SessionView.tsx
---

# Slice 94: Run output to the composer

`queued`, released (decisions 1089-1099). Depends on: 24 (terminal and Run, done). Decisions: 93-96, 100 (P4 busy refused, P9 output never persisted, P10 bracketed paste),
120-132 (composer drafts, memory only), 683, 780 (Codex and Copilot terminals), 1089-1099 (P1-P11 below). 94a then 94b (94b
listens to the event 94a adds).

## Goal

After a click on Run on a shell block, the command's output is captured in main. When the command ends (or after 2 minutes, or when the
shell goes away) the session's composer gets a draft with the command, its exit code and the tail of its output, ready for waldo to read
and send, so Claude (or Codex, or Copilot) can act on what happened in the terminal. Today Claude cannot see the Claunes terminal at all.

Out of scope: commands typed into the terminal by hand (only a Run click is captured); sending anything automatically (P2); a Settings
switch (P8); a second draft when a command finishes after the 2-minute draft (P10); stripping the echoed command from the output (P9);
persisting output anywhere (decision 100 P9 stands: the draft is renderer memory, decision 120).

## Verified against the code (2026-11-20, 9fe1a89)

| Fact | Where | Consequence |
|---|---|---|
| Run button: `run(command)` from `RunScriptContext`, disabled while streaming, in flight or blocked | `src/renderer/src/chat/Markdown.tsx:32-64` | Unchanged; the capture starts in main. |
| One Run path for every provider: only `SessionView` passes `onRunScript` | `grep -rln "onRunScript=" src/renderer` -> `src/renderer/src/overview/SessionView.tsx` only; `SessionView.tsx:286` | Claude, Codex and Copilot sessions all get it (P3). |
| `runScript` opens the Terminal tab, calls `api.terminal.run(id, text)`, sets the notice line from the result | `src/renderer/src/overview/SessionView.tsx:102-123` | 94b adds a listener next to it for the ready notice. |
| `run()` refuses `starting` and `busy`, then `entry.pty.write(runBytes(text, bracketed))` and returns `{ ok: true }` at once | `src/main/terminal/service.ts:262-278` | 94a starts the capture right after the write. |
| `TerminalRunResult` = `{ok:true}` / `busy` with `process` / `starting` | `src/shared/contracts.ts:995` | No change; a Run during a pending capture returns `busy` (B1.6). |
| pty data goes through `pty.onData` -> `output.push(data)` | `src/main/terminal/service.ts:192-198` | 94a feeds the capture in the same handler. |
| pty exit: `onExit` sets `exited`, emits `terminal:exit` unless `suppressExit` | `service.ts:199-211` | 94a finishes a pending capture there (B1.4). |
| Done: `onSummary` sets `removeOnExit = true` and SIGHUPs an idle shell, or waits until idle (P7) | `service.ts:224-254` | A capture ended by Done is dropped (P6). |
| Restart sets `removeOnExit = false`, `suppressExit = true`, SIGHUPs, then detaches | `service.ts:301-331` | A capture ended by a restart drafts `shellEnded` (P6). |
| `OutputTracker` keeps 524,288 chars; `promptSeen` stays true once seen, so it cannot tell a later prompt | `src/main/terminal/output.ts:3,30-41,52-54` | 94a needs its own per-Run capture (`RunCapture`), not `OutputTracker`. |
| The prompt marker is the fixed OSC `\x1b]6973;claunes-prompt\x07`; xterm ignores unknown OSC | `output.ts:4-5`; tests pin it: `tests/terminalOutput.test.ts:42`, `tests/fakes/fakePty.ts:49`, `tests/terminalShellInit.real.test.ts:13`, `tests/codexTerminalShell.real.test.ts:13` | The marker stays byte-identical; the exit code goes in a separate OSC printed just before it (B2). |
| zsh: `_claunes_prompt() { printf marker; }`; `precmd_functions+=(_claunes_enforce _claunes_prompt)` in `.zshrc`, re-appended in `.zlogin` | `src/main/terminal/shellInit.ts:83,99,147,154-160` | 94a adds `_claunes_status` at the FRONT of `precmd_functions` (B2). |
| bash: `PROMPT_COMMAND="${PROMPT_COMMAND:+$PROMPT_COMMAND;}_claunes_enforce;_claunes_prompt"` | `shellInit.ts:182` | 94a puts `_claunes_status;` first (B2). |
| Codex and Copilot terminals use the same init files (enforce blocks only differ) | `shellInit.ts:75-81,92-99,102-113` | One change covers all three providers. |
| `runBytes` sends a multi-line block as one bracketed paste when the shell enabled it, else lines joined with `\r` | `src/main/terminal/input.ts:21-24` | Whether one Run gives one prompt is probed (P-2). |
| `ClaunesEvents` holds `terminal:data` and `terminal:exit`; contracts are add-only | `src/shared/contracts.ts:911-913` | 94a adds `terminal:runOutput`. |
| The service's `emit` dep is typed to `'terminal:data' \| 'terminal:exit'` | `service.ts:26` | 94a widens it by one name. |
| `instance.ts` emits through the generic `emitEvent` | `src/main/terminal/instance.ts:26` | No change there. |
| Renderer events are generic: `api.on(event, handler)`, no whitelist | `src/shared/ipc.ts:20-34`; e.g. `src/renderer/src/panel/files/FilesTab.tsx:151` | 94b needs no preload or ipc change. |
| Drafts: `draftStore` (module singleton), per key, memory only; `get`, `setText` (clears `sendError`), `subscribe` | `src/renderer/src/chat/drafts.ts:1-8,21-41,75-77,124` | 94b appends with `get` + `setText`. |
| A session's composer key is the session id | `SessionView.tsx:276` (`draftKey={id}`) | Draft key = `sessionId` of the event. |
| The composer re-renders on store changes (useSyncExternalStore) | `src/renderer/src/chat/useDraft.ts:8`; `drafts.ts:22-23` | A draft appears live, also in a mounted composer. |
| Notice line text helpers | `src/renderer/src/terminal/notice.ts:1-15`; shown by `TerminalView.tsx:195-197` | 94b sets `terminalNotice` to the ready text. |
| The dev fake answers a prompt containing `script` with a `bash` block `echo claunes-run-ok ...` | `src/main/sessions/devFakeSdk.ts:20,601-610` | Smoke uses it. |
| `FakePty.prompt()` emits only the prompt marker; `emit(data)` pushes data | `tests/fakes/fakePty.ts:44-50` | 94a adds `status(code)` to the fake (B2). |
| Service tests build the service with `createFakeSpawn` and capture `emit` calls | `tests/terminalService.test.ts:17-38` | 94a's tests copy this setup. |

## Behaviour

### B1. Capture (94a, `src/main/terminal/service.ts`, `src/main/terminal/runCapture.ts`)

1. In `run()`, right after `entry.pty.write(...)`, the entry gets `entry.capture = new RunCapture(text)` (the validated run text, as
   written) and a timer of `RUN_WAIT_MS` (120,000 ms) that finishes it as `running`.
2. Every chunk in `pty.onData` (when not detached) is also passed to `entry.capture.push(chunk)`. `push` returns the exit code when it
   finds the end pair (B2), else `null`. On an exit code the capture finishes as `ended` with that code.
3. Timer fires first: finishes as `running` (output so far, `exitCode: null`). The command keeps running; nothing more is drafted for this
   Run (P10).
4. `pty.onExit` with a pending capture: if `entry.removeOnExit` is true (Done, P6) the capture is dropped without an event; otherwise
   (exit by itself, `exit` typed, restart) it finishes as `shellEnded` (`exitCode: null`). This runs before the restart's detach, so a
   restart drafts.
5. Finishing a capture: clear the timer, set `entry.capture = undefined`, then emit `terminal:runOutput` with `capture.result(end, code)`,
   unless the session's summary is `done` by then (`deps.sessions()` lookup), in which case nothing is emitted. `endAll()` drops every
   capture without emitting.
6. `run()` while `entry.capture` is set returns `{ ok: false, reason: 'busy', process: <first word of the pending command> }` (decision 100
   P4: a busy shell refuses Run; the capture is pending exactly while the command has not given the prompt back). The first word is
   `command.trim().split(/\s+/)[0]`.
7. Logging: `log('info', 'terminal', 'run output', { sessionId, end, chars, cutChars })`. Never the command or the output (decision 100 P9,
   README "never log content").

### B2. The end pair and the exit code (94a, `src/main/terminal/shellInit.ts`, `runCapture.ts`)

1. New OSC printed by the init files just before the prompt marker: `\x1b]6973;claunes-status;<n>\x07` where `<n>` is the exit status of the
   last command. The prompt marker `\x1b]6973;claunes-prompt\x07` stays byte-identical.
2. zsh: add `_claunes_status() { _claunes_rc=$?; }`. `_claunes_prompt` becomes
   `_claunes_prompt() { printf '\033]6973;claunes-status;%s\007' "${_claunes_rc:-0}"; printf '\033]6973;claunes-prompt\007'; }`.
   In `.zshrc` after the existing `precmd_functions+=(...)` line: `precmd_functions=(_claunes_status ${precmd_functions:#_claunes_status})`.
   In the `.zlogin` block, after its re-append: the same line again (so a hook the user's `.zlogin` added cannot run before it).
3. bash: the same `_claunes_status` and `_claunes_prompt` in `bashEnforce`; the line becomes
   `PROMPT_COMMAND="_claunes_status;${PROMPT_COMMAND:+$PROMPT_COMMAND;}_claunes_enforce;_claunes_prompt"`.
4. `RunCapture.push` looks, in its raw buffer, for the regex `/\x1b\]6973;claunes-status;(\d{1,3})\x07\x1b\]6973;claunes-prompt\x07/`. It
   matches across chunk borders (it scans the raw buffer, not the chunk). The output is the raw text before the match start. Only the first
   match after the Run counts.
5. Probe P-1 decides that `$?` survives to `_claunes_status` (below). Probe P-2 decides one Run of a multi-line block gives one end pair.

### B3. Output text (94a, `runCapture.ts`)

1. Raw buffer: keeps at most `RUN_CAPTURE_RAW_CHARS` = 200,000 chars (drops from the front), plus a running `droppedRawChars` count.
2. `stripTerminal(raw: string): string`, in this order: remove OSC (`ESC ]` ... `BEL` or `ESC \`); remove CSI (`ESC [` params, final byte
   `0x40-0x7e`); remove any other `ESC` + one char; `\r\n` -> `\n`; on each line keep only the text after the last lone `\r` (progress
   bars); a `\b` deletes itself and the char before it; drop every other char in `U+0000-U+001F` and `U+007F` except `\n` and `\t`. Trailing
   blank lines are removed.
3. Cut: when the stripped text is longer than `RUN_OUTPUT_CHARS` = 20,000, keep the last 20,000 chars, then drop up to and including the
   first `\n` if there is one in the first 2,000 chars of that tail (start at a line start). `cutChars` = stripped length - kept length.
   When the raw buffer itself overflowed, `cutChars` is a lower bound and `cutKnown` is false (B5.3).
4. The echoed command stays in the output as the terminal showed it (P9).

### B4. The draft (94b, `src/renderer/src/terminal/runOutputDraft.ts`)

1. `installRunOutputDrafts(api, store)` subscribes `api.on('terminal:runOutput', ...)` and returns the unsubscribe. `App.tsx` calls it once
   in a `useEffect(() => installRunOutputDrafts(api, draftStore), [])` in `App()`, so a draft lands while another session is on screen.
2. Append (P5): `const now = store.get(sessionId).text`; `store.setText(sessionId, now === '' ? draft : \`${now}\n\n${draft}\`)`.
3. Draft text, `runOutputDraftText(o)`, lines joined with `\n` (P4, waldo picked the "Command, exit, output" layout):

   ```
   I ran this in the terminal:

   <F>bash
   <command>
   <F>

   <status line>

   <output heading>

   <F>text
   <output>
   <F>
   ```

   - `<F>` is a fence of backticks one longer than the longest backtick run in `command` and `output`, at least 3.
   - status line: `ended` -> `Exit code: <n>`; `running` -> `The command was still running after 2 minutes.`; `shellEnded` ->
     `The shell ended before the command finished.`
   - output heading: not cut -> `Output:`; cut -> `Output (last 20,000 characters, <cutChars> cut):`; cut with `cutKnown` false ->
     `Output (last 20,000 characters, more than <cutChars> cut):`. Numbers with `toLocaleString('en-US')`.
   - empty output: heading line `No output.` and no output block.
4. Nothing is sent; waldo presses Send (P2).

### B5. Ready notice (94b, `SessionView.tsx`)

1. `SessionView` subscribes `api.on('terminal:runOutput', ...)` in a `useEffect` keyed on `id`; for its own `sessionId` it calls
   `setTerminalNotice('Output of the run is in the composer.')`. Nothing while the command runs (P7). Dismissable as every notice today.
2. No `.sv-error` text when the panel is hidden by the narrow rule (the draft is visible in the composer).

## Interfaces

```ts
// src/shared/contracts.ts (add-only, 94a)
/** Slice 94: one Run click's captured output. Memory only; never logged or persisted (decision 100 P9). */
export interface TerminalRunOutput {
  sessionId: SessionId
  /** The run text as written to the shell. */
  command: string
  end: 'ended' | 'running' | 'shellEnded'
  /** Only for `ended`. */
  exitCode: number | null
  /** Escape codes stripped, at most 20,000 chars, starting at a line start when cut. */
  output: string
  /** Chars cut from the front of the stripped text (a lower bound when `cutKnown` is false). */
  cutChars: number
  /** False when the raw buffer (200,000 chars) overflowed. */
  cutKnown: boolean
}
// in ClaunesEvents:
  'terminal:runOutput': TerminalRunOutput

// src/main/terminal/runCapture.ts (94a, pure)
export const RUN_WAIT_MS = 120_000
export const RUN_OUTPUT_CHARS = 20_000
export const RUN_CAPTURE_RAW_CHARS = 200_000
export const STATUS_OSC_PREFIX = '\x1b]6973;claunes-status;'
export function stripTerminal(raw: string): string
export class RunCapture {
  constructor(command: string)
  readonly command: string
  /** The exit code once the status+prompt pair is found (the first time only), else null. */
  push(chunk: string): number | null
  result(sessionId: SessionId, end: TerminalRunOutput['end'], exitCode: number | null): TerminalRunOutput
}

// src/main/terminal/service.ts (94a)
emit: <E extends 'terminal:data' | 'terminal:exit' | 'terminal:runOutput'>(event: E, payload: ClaunesEvents[E]) => void
// ShellEntry gains: capture: RunCapture | undefined; captureTimer: ReturnType<typeof setTimeout> | undefined

// tests/fakes/fakePty.ts (94a)
/** The init files' status OSC, then the prompt marker. */
status(code: number): void

// src/renderer/src/terminal/runOutputDraft.ts (94b, pure apart from the subscription)
export const RUN_READY_NOTICE = 'Output of the run is in the composer.'
export function runOutputFence(...texts: string[]): string
export function runOutputDraftText(o: TerminalRunOutput): string
export function appendRunDraft(store: DraftStore, sessionId: SessionId, draft: string): void
export function installRunOutputDrafts(api: Pick<ClaunesApi, 'on'>, store: DraftStore): () => void
```

## Probes (94a, step 1, before coding B1-B3)

- **P-1** (in `tests/terminalShellInit.real.test.ts`, real zsh and real bash, scratch `HOME` with a user rc that adds a precmd /
  `PROMPT_COMMAND` hook running `true`): run `false`, then `true`, then `(exit 7)`; the status OSCs read `1`, `0`, `7`. If zsh or bash shows
  `0` for `false`, stop and report to waldo; do not work around it.
- **P-2** (same file): a two-line block `echo one\necho two` through `runBytes(text, bracketed)` with the bracketed mode the shell reports;
  count status OSCs after the write. One -> B2.4 holds. More than one -> stop and report to waldo with the count per shell; do not invent a
  rule.
- Record both results in `docs/SDK-FACTS.md` under "Terminal (slice 94)".

## Decisions

Follows 93-96, 100 (P4, P9, P10), 120-132, 683, 780. Choices waldo made (2026-11-20), released as decisions 1089-1099 (P1 = 1089 ... P11 = 1099):

- **P1** What lands: the command and its captured output (not a pointer note, not a user-only note).
- **P2** How it reaches the model: into the composer as a draft; waldo presses Send. Never sent automatically.
- **P3** Providers: Claude, Codex and Copilot sessions alike.
- **P4** Layout: "I ran this in the terminal:", the command block, `Exit code: N`, the output heading and block (B4.3).
- **P5** Composer already holds text: append after a blank line.
- **P6** Shell exits or is restarted before the end: draft what was seen with `The shell ended before the command finished.`; ended by Done:
  no draft.
- **P7** Feedback: only a ready notice `Output of the run is in the composer.`; nothing while running.
- **P8** No Settings switch: always on.
- **P9** The echoed command stays in the output.
- **P10** One Run, one draft: a command still running at 2 minutes gives the partial draft and nothing later.
- **P11** Cut into two parts, 94a (main) then 94b (renderer).
- Also chosen by waldo in the same rounds: the 2-minute wait (`running` draft), the 20,000-char tail, and the exit code via a status OSC in
  the init files.

## Tests (Red first)

94a, `tests/terminalRunCapture.test.ts` (pure):
- `stripTerminal` on `'\x1b[31mred\x1b[0m\r\n'` -> `'red'`.
- `stripTerminal` on `'\x1b]0;title\x07a\x1b]8;;x\x1b\\b'` -> `'ab'`.
- `stripTerminal` on `'10%\r50%\r100%\n'` -> `'100%'`.
- `stripTerminal` on `'ab\bc'` -> `'ac'`.
- `RunCapture.push('out\n')` -> `null`; `push('\x1b]6973;claunes-status;2\x07\x1b]6973;claunes-prompt\x07')` -> `2`; `result('s1','ended',2).output` -> `'out'`.
- Pair split over three chunks (`'\x1b]6973;claunes-st'`, `'atus;0\x07\x1b]6973;claunes-pro'`, `'mpt\x07'`) -> third push returns `0`.
- A bare prompt marker without status -> `push` returns `null`.
- After a first end, a second pair -> `push` returns `null`.
- 30,000 chars of `'x'.repeat(99)+'\n'` lines -> `output.length <= 20000`, output starts at a line start, `cutChars` = stripped length - output length, `cutKnown` true.
- 250,000 raw chars -> `cutKnown` false, `cutChars >= 230000`.

94a, `tests/terminalRunOutput.test.ts` (service with `createFakeSpawn`, fake timers):
- Run `npm test`, `fake.ptys[0].emit('ok\n')`, `status(1)` -> one `terminal:runOutput` with `end 'ended'`, `exitCode 1`, `output` containing `'ok'`.
- Run, `emit('x')`, advance 120,000 ms -> event `end 'running'`, `exitCode null`; then `status(0)` -> no second event.
- Run, `emit('half')`, pty exit -> event `end 'shellEnded'`, output `'half'`.
- Run, set summary `done`, `onSummary` (idle shell SIGHUP), pty exit -> no event.
- Run then `restart` -> event `end 'shellEnded'` before the new snapshot.
- Run with a pending capture and an idle `process` -> `{ ok:false, reason:'busy', process:'npm' }`.
- `endAll()` with a pending capture -> no event.
- Log spy: no logged argument contains the command or the output text.

94a, `tests/terminalShellInit.test.ts` (extend): `.zshrc` and `.zlogin` contain `precmd_functions=(_claunes_status ${precmd_functions:#_claunes_status})`; bashrc's `PROMPT_COMMAND=` line starts with `PROMPT_COMMAND="_claunes_status;`; both print `\\033]6973;claunes-status;%s\\007`.

94a, `tests/terminalShellInit.real.test.ts` (extend): P-1 and P-2 as above.

94b, `tests/terminalRunOutputDraft.test.ts`:
- `runOutputDraftText` for `ended`, code 0, output `'ok'` -> exactly the B4.3 text with `Exit code: 0` and `Output:`.
- `running` -> contains `The command was still running after 2 minutes.` and no `Exit code`.
- `shellEnded` -> contains `The shell ended before the command finished.`.
- `cutChars 3412`, `cutKnown` true -> `Output (last 20,000 characters, 3,412 cut):`; `cutKnown` false -> `more than 3,412 cut`.
- empty output -> `No output.` and only the command fence pair.
- output holding ```` ``` ```` -> the fences are ```` ```` ```` (four).
- `appendRunDraft` on an empty store -> text = draft; on `'hello'` -> `'hello\n\n' + draft`.
- `installRunOutputDrafts` with a fake `on`: firing `terminal:runOutput` for `s2` writes key `s2`; the returned function unsubscribes.

**Mutation (94a):** in `RunCapture.push`, return the code on the bare prompt marker without requiring the status OSC before it ->
"A bare prompt marker without status -> push returns null" fails. **Mutation (94b):** in `appendRunDraft`, replace instead of append ->
the `'hello'` append test fails.

## Smoke

94a: `npm test -- terminalRunCapture terminalRunOutput terminalShellInit` and the real-shell tests; no app launch needed beyond the 94b smoke.

94b (dev fake, scratch home, test copy):

```
SMOKE_KEEP=1 CLAUNES_HOME=$(mktemp -d)/home scripts/smoke.sh
```

In the test copy (yellow banner), with a `Test-*` profile on the fake SDK: start a session in a scratch folder, send `send me a script`,
click Run on the first `bash` block (via `scripts/eval-window.mjs <port>`): the Terminal tab shows `claunes-run-ok 1`; within a few seconds
the composer's textarea value starts with `I ran this in the terminal:` and contains `Exit code: 0` and `claunes-run-ok`; the notice line
reads `Output of the run is in the composer.`. Type `draft` in the composer first, Run again: the value starts with `draft\n\nI ran this`.
Nothing is sent (the message list has no new user message). Stop only the smoke's own pid.

Manual steps for waldo (M1): in a real Claude session, Codex session and Copilot session, Run a `false` block -> draft with `Exit code: 1`;
Run `sleep 200` -> after 2 minutes a draft with `The command was still running after 2 minutes.`

## Files

94a owns `src/main/terminal/runCapture.ts`, `tests/terminalRunCapture.test.ts`, `tests/terminalRunOutput.test.ts`. Edits:
`src/main/terminal/service.ts` (B1), `src/main/terminal/shellInit.ts` (B2), `tests/fakes/fakePty.ts` (`status(code)`),
`tests/terminalShellInit.test.ts`, `tests/terminalShellInit.real.test.ts`. Shared: `src/shared/contracts.ts` (add `TerminalRunOutput` and
the event, one block), `docs/SDK-FACTS.md` (P-1, P-2).

94b owns `src/renderer/src/terminal/runOutputDraft.ts`, `tests/terminalRunOutputDraft.test.ts`. Edits: `src/renderer/src/App.tsx` (one
`useEffect`), `src/renderer/src/overview/SessionView.tsx` (B5 listener).

## Done when

README rules, `STATUS.md` rows 94a and 94b, the review by `claunes-reviewer` per part, then land; 94b after 94a has landed.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
