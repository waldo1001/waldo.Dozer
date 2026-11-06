---
slice: 39
title: Clean copy: hidden and empty content
parts: 39
depends: 36, 38
owns.39: tests/copyHiddenEmpty.test.ts
edits.39: src/renderer/src/copy/cleanCopy.ts, src/renderer/src/copy/installCleanCopy.ts, tests/copyListener.test.ts, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 39: Clean copy: hidden and empty content

**Released by waldo 2026-11-06 (decisions 253-257, P1-P5 in order).** Before starting, re-run the "Verified against the code" list if the code moved.

`now`. Depends on: 36, 38 (both done). Decisions: 5, 43, 86, 239-248 (slice 38) and 253-257 (P1-P5 below). Owns: `tests/copyHiddenEmpty.test.ts`; edits `src/renderer/src/copy/{cleanCopy,installCleanCopy}.ts` and `tests/copyListener.test.ts`. Renderer only; no IPC, no new dependency, the preload stays frozen.

## Goal

The HTML that Cmd+C writes holds what waldo can see and nothing empty. A hidden Files pane or the body of a closed `<details>` does not go out in a mail, and a triple-click no longer leaves a stray empty bullet or code block. Each code block also stops adding an empty `<div></div>`.

Out of scope: the plain-text part (decision 241 stands, P4), including the one blank line a selection from a Copy-only code block into the next paragraph gains from `.md-actions`; content hidden by CSS alone (P1); `Markdown.tsx` and `chat.css`; card text that runs together under slice 38's rule 3; the unrealistic fake DOM shape of slice 38's T18.

## Verified against the code (2026-11-06, 2aa9f64)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `range.cloneContents()` is converted to `CopyNode`s, and every attribute name is lowercased into `attrs` | `copy/installCleanCopy.ts:12`, `:63` | `hidden` and `open` reach the pure cleaner; no live DOM walk is needed (P1) |
| The only `hidden=` in the renderer is the Files pane | `grep -rn 'hidden={' src/renderer/src` → `panel/RightPanel.tsx:138` | Rule 1 covers it |
| Closed `<details>` exist only in the Overview tab; the section-level ones are `open` | `panel/overview/ContextView.tsx:55,69`; `Tasks.tsx:96`; open at `OverviewTab.tsx:55`, `Context.tsx:27`, `Tasks.tsx:91`, `Connectors.tsx:94` | Rule 2 covers them |
| CSS-only hiding: `.panel-pane[hidden]` is rule 1's case; `visibility: hidden` is on buttons (dropped already) and a scrollbar `display: none` holds no content; `user-select: none` only on `body.resizing` | `panel/panel.css:49-50`; `workspace/workspace.css:85`, `:28`; `spaces/spaces.css:258`; `styles.css:45-47` | P1: attributes are enough today |
| `details` and `summary` are not in `KEPT`, so they are unwrapped today | `copy/cleanCopy.ts:20-23`, `:88` | Rule 2 only filters children |
| `writeNode` writes a kept element even with nothing inside | `copy/cleanCopy.ts:90` | Rule 3 |
| Shells wrap the contents even when they are empty | `copy/cleanCopy.ts:108-109` | Rule 4 |
| `cleanCopyHtml` always starts with `<meta charset="utf-8">` | `copy/cleanCopy.ts:17`, `:112` | Rule 5 can compare with it |
| `handleCopy` writes both types whatever the HTML holds | `copy/installCleanCopy.ts:66-69` | Rule 6 returns before them |
| `.md-actions` is a `div` holding only buttons, inside `.md-code` | `chat/Markdown.tsx:41` (`CodeBlock`) | Rule 3 removes the leftover `<div></div>` with no edit there |
| Existing tests hold no empty kept element: T4 has `pre` with text, T5 has `p` with `ok`, T9 and T10 have text | `tests/copyClean.test.ts:35-60`, `:96-110` | They stay green unchanged |
| Tests run in `node`, with no DOM library | `vitest.config.mts:12`; spec 38's table | New tests build `CopyNode` trees by hand |
| The chat fixture has a numbered list, a `ts` block and a table; it opens through Settings, not the URL | `chat/fixtures.ts:41-44`; `src/renderer/src/App.tsx:25`; `36-copy-code-block.md:189-192` | The smoke uses that route |

## Behaviour

All in `src/renderer/src/copy/cleanCopy.ts` (`writeNode`, `cleanCopyHtml`) except rule 6. Slice 38's rules stay; these come first.

1. **Hidden** (P1). An element whose `attrs` has the key `hidden`, with any value, writes nothing, with all its content. This check comes before the `DROPPED` check in `writeNode`.
2. **Closed `details`** (P2). A `details` element whose `attrs` has no key `open` writes only its direct children with tag `summary`; `details` and `summary` stay unwrapped, so `<details><summary>s</summary><p>b</p></details>` writes `s`. With `open` it writes all its children, as today.
3. **Empty kept elements** (P3). In `writeNode`, after writing a kept element's children into `inner`: when `inner.trim() === ''` the element writes `''`. Because children are written first this works bottom-up, so `<ol>\n<li></li></ol>` and `<div><div></div></div>` write nothing. Not removed:
   - `table`, `thead`, `tbody`, `tfoot`, `tr`, `th`, `td`: they are written even when empty, so an empty cell cannot shift a column. Add `const TABLE_PARTS = new Set([...])` for this.
   - `br`, `hr`: void, as today. A `p` holding only a `br` stays, because its `inner` is `<br>`.
   Whitespace inside `pre` counts as empty. A newline that rule 6 of slice 38 has turned into `<br>` does not count as empty.
4. **Empty ranges** (P3). In `cleanCopyHtml`, when a range's written contents satisfy `inner.trim() === ''`, that range writes `''` and no shells, table shells included.
5. **Nothing left**. When the joined body satisfies `body.trim() === ''`, `cleanCopyHtml` returns exactly `<meta charset="utf-8">`, with no whitespace after it.
6. **Fallback** (P5, in `installCleanCopy.ts`, `handleCopy`). When `html === EMPTY_CLEAN_COPY`, return before any `setData`, without `preventDefault` and without `console.warn`, so Chromium's default copy runs. A lone selected image still copies as an image.
7. **Plain text** (P4). Unchanged: `selection.toString()`.

## Interfaces

```ts
// src/renderer/src/copy/cleanCopy.ts
/** What cleanCopyHtml returns when nothing is left to write. */
export const EMPTY_CLEAN_COPY: string   // '<meta charset="utf-8">', the existing META value
```

`cleanCopyHtml`, `toCopyNodes`, `ancestorsOf`, `handleCopy` and `installCleanCopy` keep their signatures.

## Decisions

Follows 5, 43, 86, 239-248. waldo's choices, 2026-11-06:

- **P1 Detecting hidden content.** By attributes in the pure cleaner: `hidden` and `details` without `open`. A future surface hidden by CSS alone is not caught.
- **P2 Closed `details`.** The `summary` stays, the collapsed body goes: the paste matches the screen.
- **P3 Empty elements.** Removed bottom-up, including ancestor shells around nothing, a whitespace-only `pre` and slice 36's `.md-actions` div. Table parts always stay in the contents, so empty cells keep their columns; a range with no contents writes no shells, table shells included.
- **P4 Plain text.** Decision 241 stands: the blank line from `.md-actions` stays; no edit to `Markdown.tsx` or `chat.css`.
- **P5 Nothing left after cleaning.** Chromium's default copy runs, the same fallback as decision 247.

## Tests (Red first)

`tests/copyHiddenEmpty.test.ts` (pure, hand-built `CopyNode` trees through local `el(tag, attrs, classes, ...children)` and `txt(s)` helpers, and `one(...nodes)` giving one range with no ancestors; `M` is `<meta charset="utf-8">`):

- T1 `div` with `attrs {hidden: ''}` holding `p` `x`, beside `p` `y` → exactly `${M}<p>y</p>`.
- T2 `span` with `attrs {hidden: 'until-found'}` holding text `x`, beside text `y` → exactly `${M}y`.
- T3 `details` with no `open`, holding `summary` `s` and `p` `b` → exactly `${M}s`.
- T4 `details` with `attrs {open: ''}`, holding `summary` `s` and `p` `b` → exactly `${M}s<p>b</p>`.
- T5 `p` `a`, then `ol` holding text `\n` and an empty `li` → exactly `${M}<p>a</p>`.
- T6 `p` `a`, then empty `pre`; and separately `pre` holding text ` \n` → exactly `${M}<p>a</p>` for both.
- T7 `div.md-code` holding `pre` `x` and `div.md-actions` holding `button` `Copy` → exactly `${M}<div><pre>x</pre></div>`.
- T8 `p` holding `br` → `${M}<p><br></p>`; `hr` alone → `${M}<hr>`.
- T9 `table > tbody > tr` with `td` `a` and an empty `td` → output holds two `<td style=`.
- T10 range with ancestors `[ul, li]` and no contents → exactly `M`; range with ancestors `[table, tbody, tr]` and no contents → exactly `M`.
- T11 `img` alone → exactly `M`; text `  \n` alone → exactly `M`.
- T12 `p` holding empty `strong` → exactly `M`; `EMPTY_CLEAN_COPY` equals `M`.

`tests/copyListener.test.ts` (edit; its existing fakes):

- T25 `clone` returns a fragment with no children → no `setData`, no `preventDefault`, no `console.warn`.
- T26 `clone` returns a fragment holding `fakeEl('div')` with `{name:'hidden', value:''}` pushed onto its `attributes` and holding text `SECRET`, beside `fakeEl('p')` with text `seen` → the `text/html` value holds `seen` and not `SECRET`; `text/plain` is `selection.toString()`.

**Mutation:** in `writeNode`, remove the `hidden` check of rule 1. T1 must fail.

## Smoke

Only a test copy: scratch `CLAUNES_HOME`, its own `--user-data-dir` and `CLAUNES_TEST_COPY=1`, all set by `scripts/smoke.sh`. No login. The synthetic event writes to its own `DataTransfer`, never to waldo's clipboard; never use Edit > Copy or `webContents.copy()` in a test copy on waldo's Mac.

```sh
export CLAUNES_HOME=$(mktemp -d)
scripts/build-app-copy.sh --adhoc     # prints the bundle path
SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9343
E() { node scripts/eval-window.mjs 9343 "$1"; }
E "[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Settings').click(); 1"
sleep 1
E "document.querySelector('section[aria-label=\"Chat fixture\"] button').click(); 1"
sleep 1
# Install a helper: copy one range and return its HTML.
E "window.__h=(set,on)=>{const s=getSelection();s.removeAllRanges();const r=document.createRange();set(r);s.addRange(r);const d=new DataTransfer();on.dispatchEvent(new ClipboardEvent('copy',{clipboardData:d,bubbles:true,cancelable:true}));return d.getData('text/html')}; 1"
# Triple-click shape: from the paragraph's start to offset 0 of the list's first item.
E "(()=>{const l=document.querySelector('.chat ol');const p=l.previousElementSibling;const h=__h(r=>{r.setStart(p,0);r.setEnd(l.querySelector('li'),0)},p);return {hasP:h.includes('<p>'),noOl:!h.includes('<ol'),noLi:!h.includes('<li')}})()"
# A code block: no empty div left by .md-actions.
E "(()=>{const c=document.querySelector('.chat .md-code');const h=__h(r=>r.selectNode(c),c);return {pre:h.includes('<pre>'),noEmptyDiv:!h.includes('<div></div>'),noButton:!h.includes('Copy')}})()"
# Hidden and closed content inserted beside a real paragraph.
E "(()=>{const l=document.querySelector('.chat ol');const p=l.previousElementSibling;const a=document.createElement('div');a.hidden=true;a.textContent='HIDDENMARK';const b=document.createElement('details');b.innerHTML='<summary>SUMMARK</summary><p>BODYMARK</p>';p.after(a,b);const h=__h(r=>{r.setStartBefore(p);r.setEndAfter(b)},p);a.remove();b.remove();return {noHidden:!h.includes('HIDDENMARK'),noBody:!h.includes('BODYMARK'),summary:h.includes('SUMMARK')}})()"
# Nothing left: an empty selection target falls back.
E "(()=>{const c=document.querySelector('.chat .md-actions');const s=getSelection();s.removeAllRanges();const r=document.createRange();r.selectNode(c);s.addRange(r);const d=new DataTransfer();const e=new ClipboardEvent('copy',{clipboardData:d,bubbles:true,cancelable:true});c.dispatchEvent(e);return {notPrevented:!e.defaultPrevented}})()"
kill <the pid smoke.sh printed>
```

Expect every value `true`. Stop only that pid. If `.chat ol` has no paragraph before it in the fixture, stop and report; do not change the fixture.

## Manual steps for waldo

- **M1 (not blocking).** In the new build, triple-click a paragraph right before a list, press Cmd+C and paste into a new Outlook mail: no stray empty "1.". Do the same with a paragraph before a code block: no empty block.

## Files

Owned: `tests/copyHiddenEmpty.test.ts`. One-concern edits: `src/renderer/src/copy/cleanCopy.ts` (rules 1-5, the export), `src/renderer/src/copy/installCleanCopy.ts` (rule 6, one import and one line), `tests/copyListener.test.ts` (T25, T26), `README.md` (at the end of the clean-copy paragraph at line 128, one sentence: "Hidden panes, collapsed sections and empty leftovers stay out of it."), `docs/slices/STATUS.md` (row 39), `docs/slices/README.md` (row 39).

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke values are all `true`; the mutation fails T1; README line and `STATUS.md` row updated; `claunes-reviewer` returns LAND; landed on main with `Slice 39` in the commit title.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
