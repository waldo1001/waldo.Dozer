---
slice: 36
title: Copy button on code blocks
parts: 36
depends: 07, 24b
owns.36: src/renderer/src/chat/copyBlock.ts, src/renderer/src/chat/CodeCopyButton.tsx, tests/chatCopyBlock.test.ts, tests/chatCopyButton.test.ts
edits.36: src/renderer/src/chat/Markdown.tsx, src/renderer/src/chat/chat.css, src/renderer/src/panel/files/FilesTab.tsx, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 36: Copy button on code blocks

**Released by waldo 2026-11-06 (decisions 197-204, P1-P8 in order; P9 added in FIX round 1, decision 249).** Before starting, re-run the "Verified against the code" list if the code moved.

`now`. Depends on: 07 (done), 24b (done). Decisions: 96, 100 (P10, P13, P14), 197-204, 249. Owns: `src/renderer/src/chat/copyBlock.ts`, `src/renderer/src/chat/CodeCopyButton.tsx`, `tests/chatCopyBlock.test.ts`, `tests/chatCopyButton.test.ts`. Renderer only.

## Goal

waldo can copy the content of any fenced code block in a transcript with one click on an icon button, next to Run where Run exists, also in the Archive and on languages that have no Run.

Out of scope: tool card panes in `ToolCard.tsx` (P2), `PermissionCard` panes, inline code, copying a whole message, a keyboard shortcut, any change to what Run does or when it shows.

## Verified against the code (2026-11-06, commit b8e2acb)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Every fenced block goes through `RunnablePre`; without Run it returns a bare `<pre>` | `chat/Markdown.tsx:22,28,53` | The one place to change; the bare `<pre>` stays only for an empty block or a non-code `pre` |
| Run's text comes from `commandText`, which strips the prompts of `console` blocks | `shared/runnable.ts:15-23` | Copy must not use it (P3); it gets its own `copyTextOf` |
| `hasBlockedChars` is pure and shared | `shared/runnable.ts:31` | Reused for the warning title (P5) |
| `codeBlockOf` returns the block's source text and needs no Run provider | `chat/runScript.tsx`, function `codeBlockOf` | Copy reads the same source text |
| The Run provider is `null` in the Archive and without a terminal | `chat/ChatPane.tsx:55`, `archive/ArchiveBrowser.tsx:180`, `overview/SessionView.tsx:197` | Copy must not depend on `RunScriptContext` (P1) |
| `StreamingContext` defaults to `false` and is set only by the assistant message | `chat/runScript.tsx`, `chat/AssistantMessage.tsx:19` | A plan card's Copy is never disabled |
| `Markdown` is rendered by the assistant message, the plan card and the Files tab preview | `grep -n "<Markdown" -r src/renderer/src`: `AssistantMessage.tsx:22`, `pickers/PlanCard.tsx:27`, `panel/files/FilesTab.tsx:276` | User messages get no Copy. The Files preview is outside `.chat`, so the Copy CSS does not reach it: it gets no Copy (decision 249, below) |
| Run is absolutely positioned on `.md-code` | `chat/chat.css:736-759` | Moves into a positioned group (Behaviour 7) |
| The streaming dot sits on the last child of `.assistant`, with an exception for a bare `pre` | `chat/chat.css:195,206` | Once every block is wrapped, the wrapper needs the same exception (Behaviour 8) |
| A direct last child of `.assistant` loses its bottom margin; a `pre` inside the wrapper does not | `chat/chat.css:112` (`.chat .assistant > :last-child`) | A wrapped block at the end of a message needs its margin removed (Behaviour 8) |
| `navigator.clipboard.writeText` is already used, with a failure branch; main sets no permission handler | `accounts/LoginSheet.tsx:110`; `grep -rnE "setPermissionRequestHandler\|setPermissionCheckHandler\|clipboard" src/main src/preload` finds nothing | Same call; failure is an explicit state; M1 confirms the real clipboard |
| Vitest runs in `environment: 'node'`, so no DOM clicks | `vitest.config.mts:12` | Logic goes in a pure module; markup is tested through `renderToStaticMarkup`, as `tests/chatRunButton.test.ts` does |
| `tests/chatMarkdown.test.ts` asserts nothing on `<pre>`, `md-code` or `md-run` | `grep -n "<pre\|md-code\|md-run" tests/chatMarkdown.test.ts` finds nothing | Stays green unchanged |
| The fixture holds a `ts` block and no Run provider | `chat/fixtures.ts:43`, `chat/ChatFixtureRoute.tsx` | The smoke sees Copy without Run |

## Behaviour

1. **Which blocks (P1, P8).** `CodeBlock` in `chat/Markdown.tsx` (renamed from `RunnablePre`) shows Copy on every `pre` for which `codeBlockOf(node)` is not null and `copyTextOf(block.text)` is not empty. Any language, labelled or not, live session, Archive and plan card, but not where `CodeCopyContext` is `false` (the Files tab preview, P9, decision 249). Otherwise it returns a bare `<pre>{children}</pre>`. A block of only spaces has text and keeps Copy.
2. **Run stays as it is.** Run shows under exactly today's conditions: `run` is set, `isRunnableLang(block.lang)`, and `commandText(...)` is not empty. Its title, disabled rules and click do not change.
3. **What is copied (P3).** `copyTextOf(raw)`: `raw` with one trailing `\n` removed, nothing else. A `console` block keeps its prompts and output.
4. **While streaming (P4).** Disabled, title `Wait until the message is complete`.
5. **Hidden characters (P5).** `hasBlockedChars(copyTextOf(raw))` true: enabled, copies the exact text, title `Copy (contains control or invisible characters)`.
6. **Feedback (P6).** Icon and title, for `COPY_FEEDBACK_MS = 1500`, then back to idle:
   - `idle`: copy icon. Title `Copy`, or the title of rule 4 or 5.
   - `copied`: check icon, title `Copied`.
   - `failed`: cross icon, title `Could not copy. Select the text and copy it yourself.`

   `copyTitle` priority: `copied`, `failed`, streaming, blocked, `Copy`. The button is not disabled during the feedback; a second click copies again and restarts the 1.5 s. `aria-label` equals `title`. A click that fails shows only this, with no notice elsewhere.
7. **Look and place (P7).** Group `<div className="md-actions">` at the top right of `.md-code`, holding `<CodeCopyButton>` first, then Run. Always visible at the same 75 % opacity as Run, full on block hover or keyboard focus. Without Run the group holds only the icon, in the same corner. The buttons stay outside `<pre>`, so selecting the code by hand does not pick them up.

   Exact CSS in `chat/chat.css`: remove `position`, `top` and `right` from `.chat .md-run`, add the group, and share the hover, focus and disabled rules:

   ```css
   .chat .md-actions {
     position: absolute;
     top: 6px;
     right: 8px;
     display: flex;
     align-items: center;
     gap: 6px;
   }
   .chat .md-copy {
     display: inline-flex;
     align-items: center;
     justify-content: center;
     width: 26px;
     height: 24px;
     padding: 0;
     border: 1px solid var(--c-line);
     border-radius: 6px;
     background: var(--c-bg);
     color: var(--c-fg);
     cursor: pointer;
     opacity: 0.75;
   }
   .chat .md-code:hover .md-run,
   .chat .md-code:hover .md-copy,
   .chat .md-run:focus-visible,
   .chat .md-copy:focus-visible {
     opacity: 1;
   }
   .chat .md-run:disabled,
   .chat .md-copy:disabled {
     opacity: 0.4;
     cursor: default;
   }
   ```
8. **Keep the look of blocks that had no wrapper.** Every block now sits in `.md-code`, so in `chat/chat.css` add `.chat .assistant.streaming > .md-code:last-child::after` to the existing `content: none` rule at `:206`, and add `.chat .assistant > .md-code:last-child > pre { margin-bottom: 0; }`. A Run block at the end of a streaming message thereby loses the dot it shows today, the same as every other block.
9. **Icons (`chat/CodeCopyButton.tsx`).** `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">`, the attributes of `chat/KindIcon.tsx:36`, with:
   - copy: `<rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />`
   - check: `<path d="M3.5 8.5l3 3 6-7" />`
   - cross: `<path d="M4 4l8 8M12 4l-8 8" />`
10. **Comment.** Extend the doc comment at the top of `chat/Markdown.tsx` with one bullet: a Copy button appears on every non-empty code block and writes to the clipboard only on a click, never on render.

## Interfaces

```ts
// src/renderer/src/chat/copyBlock.ts (pure, no React, no DOM)
export type CopyState = 'idle' | 'copied' | 'failed'
export const COPY_FEEDBACK_MS = 1500
/** The text a Copy click puts on the clipboard: `raw` with one trailing newline removed. */
export function copyTextOf(raw: string): string
export function copyTitle(state: CopyState, streaming: boolean, blocked: boolean): string
export interface CopyController {
  /** Calls `write`, reports 'copied' or 'failed', then 'idle' after COPY_FEEDBACK_MS. A new copy cancels the pending reset and any older result. */
  copy(text: string): Promise<void>
  /** Clears the pending reset and ignores a result still on its way. The controller stays usable (React StrictMode runs effects twice). */
  dispose(): void
}
/** A `write` that throws synchronously or rejects counts as 'failed'. */
export function createCopyController(write: (text: string) => Promise<void>, onState: (state: CopyState) => void): CopyController
```

```tsx
// src/renderer/src/chat/CodeCopyButton.tsx
/** True by default. `FilesTab.tsx` provides `false` around its `<Markdown>`; `CodeBlock` then returns the bare `<pre>` (P9, decision 249). */
export const CodeCopyContext: React.Context<boolean>
export function CodeCopyButton({ text }: { text: string }): React.JSX.Element
// Reads StreamingContext. Holds CopyState in useState, one controller per mount in useRef, dispose in the cleanup of useEffect.
// write is (t) => navigator.clipboard.writeText(t), so a missing clipboard reaches the failure branch.
// <button type="button" className="md-copy" title={...} aria-label={...} disabled={streaming} onClick={...}>
```

No change to `src/shared/contracts.ts`, IPC, or the main process.

## Decisions

Follows 96 and 100 (P13, P14) for Run, unchanged. Asked of waldo, 2026-11-06:

- **P1** Every fenced Markdown block gets Copy: any language, live sessions, the Archive and plan cards. Answer: yes, as recommended.
- **P2** Markdown blocks only; tool card panes stay out, available for a later slice. Answer: as recommended.
- **P3** Copy gives the exact visible text, `console` prompts and output included, minus the one trailing newline. Answer: as recommended.
- **P4** Copy is disabled while the message streams, with Run's title. Answer: as recommended.
- **P5** A block with control or invisible characters stays copyable, exact text, title `Copy (contains control or invisible characters)`. Answer: as recommended.
- **P6** Feedback: icon swaps to a check or a cross for 1.5 s, titles `Copied` and `Could not copy. Select the text and copy it yourself.`, no toast. Answer: as recommended.
- **P7** The icon sits left of Run, in a group at the top right, always visible, same opacity as Run. Answer: as recommended.
- **P8** An empty block has no Copy, like Run; a block of only spaces keeps it. Answer: as recommended.
- **P9** No Copy in the Files tab Markdown preview (waldo, 2026-11-06, decision 249): `CodeCopyContext` (exported by `CodeCopyButton.tsx`, default on) is provided as `false` around `<Markdown>` in `FilesTab.tsx`, and `CodeBlock` then returns the bare `<pre>`. Files can get Copy in a later slice.

## Tests (Red first)

`tests/chatCopyBlock.test.ts` (Vitest, `vi.useFakeTimers`, no DOM):

- T1 `copyTextOf('$ ls\nfile\n')` returns `'$ ls\nfile'`.
- T2 `copyTextOf('a\n\n')` returns `'a\n'`; `copyTextOf('a')` returns `'a'`; `copyTextOf('\n')` returns `''`; `copyTextOf('  \n')` returns `'  '`.
- T3 `copyTitle('idle', false, false)` is `Copy`; `('idle', true, false)` is `Wait until the message is complete`; `('idle', false, true)` is `Copy (contains control or invisible characters)`; `('idle', true, true)` is the wait title.
- T4 `copyTitle('copied', true, true)` is `Copied`; `copyTitle('failed', true, true)` is `Could not copy. Select the text and copy it yourself.`
- T5 controller, `write` resolves: `await copy('x')`; `write` got `'x'`, states are `['copied']`; advance 1499 ms, still `['copied']`; advance 1 ms, `['copied','idle']`.
- T6 controller, `write` rejects: states `['failed']`, then `'idle'` after 1500 ms.
- T7 controller, `write` throws synchronously: `copy` does not reject, states `['failed']`.
- T8 second copy after 1000 ms: no `'idle'` until 1500 ms after the second copy; exactly one `'idle'`.
- T9 first `write` pending, second copy resolves, then the first resolves: the first result reports nothing.
- T10 `dispose()` during the feedback: no `'idle'` after 1500 ms. `dispose()` with a `write` pending: its result reports nothing. `copy` after `dispose()` works and reports `'copied'`.

`tests/chatCopyButton.test.ts` (`renderToStaticMarkup`, the same `html` helper as `tests/chatRunButton.test.ts`):

- T11 a `ts` block with a Run provider: one `class="md-copy"`, no `class="md-run"`, `title="Copy"`, `class="md-code"` present.
- T12 a `bash` block with a provider: one `md-copy` and one `md-run`, and `md-copy` comes before `md-run` in the string.
- T13 a `bash` block without a provider: one `md-copy`, no `md-run`.
- T14 an unlabelled block without a provider: one `md-copy`.
- T15 an empty `bash` block: no `md-copy`, no `md-code`.
- T16 inline code `` `ls` ``: no `md-copy`.
- T17 a block of only spaces (a fence holding `   `): one `md-copy`.
- T18 streaming `true`, `ts` block: the `md-copy` button has `disabled` and the wait title.
- T19 blocked character (U+202E) in a `ts` block: `md-copy` has no `disabled`, title `Copy (contains control or invisible characters)`.
- T20 blocked character in a `bash` block with a provider: `md-run` has `disabled`, `md-copy` is present (its tag contains `class="md-copy"`, so a missing button cannot pass) and does not have `disabled`.
- T21 the code stays outside the buttons: the string has `</pre>` before `class="md-actions"`.
- T22 with `CodeCopyContext.Provider value={false}` around `Markdown`, a `ts`, a `bash` and an unlabelled block each render a bare `<pre>`: no `md-copy`, no `md-actions`, no `md-code`.
- T22b without that provider, a `ts` block still has one `md-copy`.
- T23 source guard on `panel/files/FilesTab.tsx` (no jsdom or happy-dom in the repo, and the preview only appears after effects run, so a static render cannot reach it): with comments stripped, exactly one `<Markdown ` and it sits directly inside `<CodeCopyContext.Provider value={false}>`.

`tests/chatRunButton.test.ts` stays unchanged and green. Its checks on `disabled` also see Copy's button, which agrees in every case it covers. If one fails, the code is wrong, not the test.

**Mutation:** in `copyTextOf`, return `commandText('console', raw)` instead (import it from `shared/runnable.ts`). T1 must fail. Restore.

## Smoke

Only a test copy: scratch `CLAUNES_HOME`, its own `--user-data-dir` and `CLAUNES_TEST_COPY=1`, all set by `scripts/smoke.sh`. No login is needed because the fixture route runs no session. The stub keeps the test copy off waldo's real clipboard, which every app on the Mac shares; never click Copy in a test copy without it.

```sh
export CLAUNES_HOME=$(mktemp -d)
scripts/build-app-copy.sh --adhoc     # prints the bundle path
SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9341
# The fixture is internal route state (src/renderer/src/App.tsx:25), not a URL: Settings, then "Chat fixture", Open.
node scripts/eval-window.mjs 9341 "[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Settings').click(); 1"
sleep 1
node scripts/eval-window.mjs 9341 "document.querySelector('section[aria-label=\"Chat fixture\"] button').click(); 1"
sleep 2
node scripts/eval-window.mjs 9341 "(()=>{window.__c=[];Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:(t)=>{window.__c.push(t);return Promise.resolve()}});const b=document.querySelector('.md-copy');window.__t=[b.title];b.click();setTimeout(()=>window.__t.push(b.title),300);setTimeout(()=>window.__t.push(b.title),3500);return {buttons:document.querySelectorAll('.md-copy').length,run:document.querySelectorAll('.md-run').length}})()"
sleep 5
node scripts/eval-window.mjs 9341 "({titles:window.__t,first:window.__c[0].slice(0,21),endsNewline:window.__c[0].endsWith('\n'),calls:window.__c.length})"
kill <the pid smoke.sh printed>
```

Look for: `buttons` at least 1 and `run` 0; `titles` equal to `["Copy","Copied","Copy"]`; `first` equal to `export function parse`; `endsNewline` false; `calls` 1. Kill only the pid `smoke.sh` printed. Report the values in the review.

Manual steps for waldo:

- M1, after deploy: in a real session click Copy on a shell block and on a `ts` block, paste each one. This is the only check of the real clipboard. A cross instead of a check means `writeText` is refused in the app; report it.
- M2, after deploy: judge the icon beside Run in dark and light mode, on a long first line. A size or spacing change is a small follow-up in `chat.css`.
- M3, optional (the reviewer already saw it in a test copy with `CLAUNES_FAKE_SDK=1`): open a `.md` file in the Files tab and check its code blocks look as before, with no Copy icon (P9).

## Files

Owned: `src/renderer/src/chat/copyBlock.ts`, `src/renderer/src/chat/CodeCopyButton.tsx`, `tests/chatCopyBlock.test.ts`, `tests/chatCopyButton.test.ts`.

Edits, one concern each: `src/renderer/src/chat/Markdown.tsx` (`RunnablePre` becomes `CodeBlock`, group markup, the doc comment), `src/renderer/src/panel/files/FilesTab.tsx` (wrap its `<Markdown>` in `CodeCopyContext.Provider value={false}`, P9), `src/renderer/src/chat/chat.css` (the slice 24b block at the end, plus the two rules of Behaviour 8), `README.md` (one sentence after the Run paragraph at line 325), `docs/slices/STATUS.md` and `docs/slices/README.md` (this slice's row).

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the mutation was seen failing and was restored; the smoke values are reported; README and the `STATUS.md` row are updated; `claunes-reviewer` returned LAND; landed on main with the slice number in the commit title. M1 and M2 do not block landing.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. `navigator.clipboard.writeText` is not recorded there: it already ships in `LoginSheet.tsx:110`, the failure path is an explicit state, and M1 checks it. No probe, because a probe would overwrite the real clipboard.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
