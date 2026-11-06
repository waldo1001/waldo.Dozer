---
slice: 41
title: Clean copy keeps visible whitespace
parts: 41
depends: 39
owns.41: tests/copyWhitespace.test.ts
edits.41: src/renderer/src/copy/cleanCopy.ts, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 41: Clean copy keeps visible whitespace

**Released by waldo 2026-11-06 (decisions 264-267, P1-P4 in order).** Before starting, re-run the "Verified against the code" list if the code moved.

`now`. Depends on: 39 (done). Decisions: 5, 43, 86, 239-248, 253-257 and 264-267 (P1-P4 below). Owns: `tests/copyWhitespace.test.ts`; edits `src/renderer/src/copy/cleanCopy.ts`. Renderer only; no IPC, no new dependency, the preload stays frozen.

## Goal

Pasting from the app no longer loses whitespace you can see. `x<strong> </strong>y` pastes as `x y` instead of `xy`, and a `&nbsp;` spacer stays. A selection whose range sits inside a hidden pane or a closed `details` body also writes nothing.

Out of scope: the plain-text part (decision 241); an empty `li` in the middle of a list, which still goes (P3); content hidden by CSS alone (decision 253); `installCleanCopy.ts`, whose fallback already covers an empty result.

## Verified against the code (2026-11-06, 67fbfcc)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Kept elements test emptiness with `content.trim() === ''` | `src/renderer/src/copy/cleanCopy.ts:101` | Rule 1 replaces it |
| Ranges and the whole body use `trim()` as well | `cleanCopy.ts:121`, `:125` | Rule 1 replaces these too, or an NBSP-only selection would still clean to nothing |
| `String.prototype.trim` removes U+00A0 and the other Unicode spaces | ECMAScript `WhiteSpace` and `LineTerminator` | This is why `<p>&nbsp;</p>` goes today |
| `escape` leaves U+00A0 as the literal character | `cleanCopy.ts:33-34` | A kept NBSP is written literally, under the `utf-8` meta |
| `writeNode` checks `hidden` and closed `details` for nodes in the contents only; ancestors are read only for shells and classes | `cleanCopy.ts:88`, `:92-96`, `:112-119` | Rule 3 adds the ancestor check |
| `ancestorsOf` passes each ancestor's attributes | `copy/installCleanCopy.ts:27-36` | `hidden` and `open` are available on ancestors |
| A selection inside the Files pane survives a tab switch and a synthetic copy then writes its text | Slice 39's review, in a test copy with the real pane | Rule 3 closes it. A real Cmd+C probably does not fire there, which was not tested |
| Slice 39's tests hold no whitespace-only inline element and no NBSP; its whitespace cases hold only ASCII | `tests/copyHiddenEmpty.test.ts:34-42`, `:71-75`, `:76-79` | They stay green unchanged |
| An empty result already falls back to Chromium's default copy | `copy/installCleanCopy.ts`, decision 257 | No edit there |

## Behaviour

All in `src/renderer/src/copy/cleanCopy.ts`.

1. **What counts as blank** (P2). Add `const isBlank = (s: string): boolean => /^[ \t\r\n\f]*$/.test(s)`. It replaces all three `trim()` tests: `:101`, `:121` and `:125`. Non-breaking spaces and every other Unicode space are not blank.
2. **Whitespace-only inline elements** (P1). Add `const INLINE = new Set(['strong', 'b', 'em', 'i', 'del', 's', 'code', 'a'])`. In `writeNode`, when a kept element's `content` is blank:
   - a tag in `TABLE_PARTS` is written as today;
   - a tag in `INLINE` writes `content` itself, with no tag, so `<strong> </strong>` writes one space and an empty `<strong></strong>` writes nothing;
   - any other tag writes `''`, as today.
   So `<p><strong> </strong></p>` still goes, because the `p`'s content is blank, and `<pre><code> \n</code></pre>` still goes.
3. **Ranges inside hidden content** (P4). In `cleanCopyHtml`, walking `range.ancestors` from outermost to innermost, the range writes `''` and no shells when:
   - an ancestor's `attrs` has the key `hidden`; or
   - an ancestor is a `details` without `open`, it is not the last ancestor, and the next ancestor's tag is not `summary`.
   When the last ancestor is a `details` without `open`, the contents are filtered first to their direct children with tag `summary`, as `writeNode` does at `:92-96`. Text nodes directly in that `details` go too. When the next ancestor is `summary`, the range is written as usual. A `details` with `open` changes nothing.
4. **Lists** (P3). An empty `li` goes wherever it is, as decision 255 says.
5. **Everything else** in slices 38 and 39 stays: `EMPTY_CLEAN_COPY` and the fallback, table parts and `br`/`hr`.

## Interfaces

No exported signature changes. `isBlank` and `INLINE` are private to `cleanCopy.ts`.

## Decisions

Follows 5, 43, 86, 239-248, 253-257. This narrows 255. waldo's choices, 2026-11-06:

- **P1 Inline whitespace.** Keep the space and drop the tag: `<p>x y</p>`.
- **P2 Blank characters.** ASCII whitespace only: space, tab, CR, LF, form feed. All Unicode spaces stay.
- **P3 Empty list items.** Left as decision 255 says; numbers after a blank middle item shift by one.
- **P4 Ranges inside hidden content.** Closed here: no real-clipboard check is needed from waldo.

## Tests (Red first)

`tests/copyWhitespace.test.ts` (pure, hand-built `CopyNode` trees through local `el(tag, attrs, classes, ...children)` and `txt(s)` helpers; `one(...nodes)` is one range with no ancestors; `M` is `<meta charset="utf-8">`):

- T1 `p(txt('x'), strong(txt(' ')), txt('y'))` → exactly `${M}<p>x y</p>`.
- T2 the same with each of `b`, `em`, `i`, `del`, `s`, `code`, and `a` with `href: 'https://x.test'` → exactly `${M}<p>x y</p>`.
- T3 `p(strong(txt(' ')))` → exactly `M`; `p(strong())` → exactly `M`.
- T4 `p(txt(' '))` → exactly `${M}<p> </p>`.
- T5 `p(txt(' '))` → exactly `${M}<p> </p>`.
- T6 `p(strong(txt(' ')))` → exactly `${M}<p><strong> </strong></p>`.
- T7 `pre(txt(' \n'))` → exactly `M`; `pre(code(txt(' \n')))` → exactly `M`.
- T8 `p(txt('a'))`, then `ol(txt('\n'), li())` → exactly `${M}<p>a</p>`.
- T9 `ol(li(txt('one')), li(), li(txt('three')))` → exactly `${M}<ol><li>one</li><li>three</li></ol>`.
- T10 contents `txt(' ')` → exactly `${M} `; contents `txt(' \n')` → exactly `M`.
- T11 range with ancestors `[div{hidden:''}, pre, code]` and contents `txt('x')` → exactly `M`.
- T12 range with ancestors `[details]` (no `open`) and contents `summary(txt('s'))`, `p(txt('b'))` → exactly `${M}s`; contents `txt('b')` alone → exactly `M`.
- T13 range with ancestors `[details, summary]` and contents `txt('s')` → exactly `${M}s`.
- T14 range with ancestors `[details, p]` and contents `txt('b')` → exactly `M`.
- T15 range with ancestors `[details{open:''}]` and contents `summary(txt('s'))`, `p(txt('b'))` → exactly `${M}s<p>b</p>`.

**Mutation:** in `isBlank`, use `s.trim() === ''`. T4 must fail.

## Smoke

Only a test copy, through `scripts/smoke.sh`. Each Bash call is a new shell: set `CLAUNES_HOME` on the launch command itself, because `export` does not carry over. No login. The synthetic event writes to its own `DataTransfer`, never to waldo's clipboard; never use Edit > Copy or `webContents.copy()`.

```sh
scripts/build-app-copy.sh --adhoc     # prints the bundle path
H=/tmp/claunes-41-smoke; mkdir -p "$H"; CLAUNES_HOME="$H" SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9345
node scripts/eval-window.mjs 9345 "[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Settings').click(); 1"
sleep 1
node scripts/eval-window.mjs 9345 "document.querySelector('section[aria-label=\"Chat fixture\"] button').click(); 1"
sleep 1
node scripts/eval-window.mjs 9345 "(()=>{const host=document.querySelector('.chat ol').parentElement;const a=document.createElement('p');a.innerHTML='x<strong> </strong>y';const b=document.createElement('p');b.innerHTML='&nbsp;';const c=document.createElement('p');c.textContent='z';host.append(a,b,c);const s=getSelection();s.removeAllRanges();const r=document.createRange();r.setStartBefore(a);r.setEndAfter(c);s.addRange(r);const d=new DataTransfer();a.dispatchEvent(new ClipboardEvent('copy',{clipboardData:d,bubbles:true,cancelable:true}));const h=d.getData('text/html');a.remove();b.remove();c.remove();return {joined:!h.includes('xy'),spaced:h.includes('<p>x y</p>'),nbsp:h.includes('<p> </p>'),noTag:!h.includes('<strong>')}})()"
node scripts/eval-window.mjs 9345 "(()=>{const host=document.querySelector('.chat ol').parentElement;const w=document.createElement('div');const p=document.createElement('p');p.textContent='HIDDENMARK';w.append(p);host.append(w);const s=getSelection();s.removeAllRanges();const r=document.createRange();r.selectNodeContents(p);s.addRange(r);w.hidden=true;const d=new DataTransfer();const e=new ClipboardEvent('copy',{clipboardData:d,bubbles:true,cancelable:true});p.dispatchEvent(e);const h=d.getData('text/html');w.remove();return {noMark:!h.includes('HIDDENMARK'),notPrevented:!e.defaultPrevented}})()"
kill <the pid smoke.sh printed>
```

Expect every value `true`. Stop only that pid.

## Manual steps for waldo

- **M1 (not blocking).** In a new build, select a reply that holds bold or a link next to a space, press Cmd+C and paste into a new Outlook mail: no words joined.

## Files

Owned: `tests/copyWhitespace.test.ts`. One-concern edits: `src/renderer/src/copy/cleanCopy.ts` (rules 1-3), `README.md` (at the end of the clean-copy paragraph at line 128, one sentence: "Spaces inside formatting and non-breaking spaces stay."), `docs/slices/STATUS.md` (row 41), `docs/slices/README.md` (row 41).

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke values are all `true`; the mutation fails T4; README line and `STATUS.md` row updated; `claunes-reviewer` returns LAND; landed on main with `Slice 41` in the commit title.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
