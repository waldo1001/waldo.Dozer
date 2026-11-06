---
slice: 44
title: Link cursor
depends: 07, 43
notWith: 43
owns.44: tests/chatLinkCursor.test.ts
edits.44: src/renderer/src/chat/Markdown.tsx, src/renderer/src/chat/chat.css, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 44: Link cursor

`now`, released by waldo 2026-11-06 (decisions 313-316, P1-P4 in order). Depends on: 07 (done), 43 (after it, never beside it, P4). Decisions: 244 (clean copy links, unaffected), 313-316. Owns: `tests/chatLinkCursor.test.ts`. Renderer only.

## Goal

Hovering a Markdown link whose click does something shows the pointer (hand) cursor; today, in Claude's messages, it shows the arrow. A link whose click does nothing shows the arrow everywhere Markdown renders, so the hand always means "this does something".

Out of scope (P3): link colour, underline, tooltip, hover effects, click behaviour, `Markdown.tsx` link routing, tool card paths (`.tool-path`), inline code paths (`code.md-path`, already a pointer) and links in the terminal tab.

## Verified against the code (2026-11-06, 8bf0fb5)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The rule for links in Claude's messages sets `cursor: default`; it dates from slice 07 | `src/renderer/src/chat/chat.css:146-151`; `git log -L146,151:src/renderer/src/chat/chat.css` shows bceba50 | This line is the bug. Remove it |
| `.chat .md-path` sets `cursor: pointer`, but on an `a` inside a message it loses: `.chat .assistant a` is (0,2,1), `.chat .md-path` is (0,2,0) | `src/renderer/src/chat/chat.css:816-818`, `:146` | File path links show the arrow too; removing line 150 fixes them without touching this rule |
| `MdLink` has three branches: http(s) with `target="_blank"`, a path with `className="md-path"`, and the rest with a swallowed click and no class | `src/renderer/src/chat/Markdown.tsx:91-118` | Only the third branch gets the new class |
| A path link with no `OpenPathContext` falls into the third branch | `src/renderer/src/chat/Markdown.tsx:98-99`; provided by `ChatPane.tsx:61` only with `onOpenPath` | A path in the Archive or a replay is inert, so it gets the arrow |
| `#top` is not a path to `parsePathRef` even with the context set; a `mailto:` is refused by its scheme check | `tests/panelMarkdownPath.test.ts:38-40`, `src/shared/chatPaths.ts:30-33` | Both reach the third branch |
| No author CSS sets a cursor on other `a` elements: `.chat .assistant a` is the only selector ending in a bare `a` rule on links | `grep -rnE "(^\|[ ,])a ?(\{\|:\|,)" src/renderer/src --include='*.css'` gives only `chat.css:146` | Plan cards and the Files preview use the browser's link cursor, which the smoke proves |
| `Markdown` renders in three places: messages inside `.assistant`, `PlanCard` in `.plan-body`, the Files tab in `.fp-md` | `AssistantMessage.tsx:20-22`, `chat/pickers/PlanCard.tsx:27`, `panel/files/FilesTab.tsx:274-276` | The arrow rule for inert links must not be scoped to `.chat .assistant` (P2) |
| `chat.css` is loaded whatever the route: `App.tsx` imports `ArchiveBrowser` statically, which imports `ChatPane`, which imports `chat.css`; nothing is lazy | `src/renderer/src/App.tsx:1`, `archive/ArchiveBrowser.tsx:3`, `chat/ChatPane.tsx:13`; `grep -rn "lazy(\|import('" src/renderer/src` finds nothing | An unscoped rule in `chat.css` also reaches the Files tab |
| Clean copy drops classes and turns non-http(s) links into their text | `src/renderer/src/copy/cleanCopy.ts:61-64`, decision 244, `tests/copyClean.test.ts:26` | The new class never reaches the clipboard; no copy change |
| Tests can read CSS as text and render Markdown to a string; the Vitest environment is `node`, so there is no computed style | `tests/chatTranscriptEmphasis.test.ts:11-18`, `tests/panelMarkdownPath.test.ts:7-10`, `vitest.config.mts:12` | Tests check the rules and the markup; only the smoke checks the real cursor |
| The chat fixture has an `.assistant` element but no links | `src/renderer/src/chat/fixtures.ts:61`; `grep -n "http\|\](" src/renderer/src/chat/fixtures.ts` finds nothing | The smoke adds its anchors with eval; the fixture stays as it is |
| Slice 43a is in progress in the worktree `loop-43a` and edits `chat.css` | `git worktree list`; `git -C ../waldo.Claunes.Agents-wt/loop-43a status --short` | Reason for the order in P4. Line numbers in this spec may shift once 43 lands: find the rules by selector |

## Behaviour

1. **Working links get the hand.** `src/renderer/src/chat/chat.css`: delete the line `cursor: default;` from the rule `.chat .assistant a`. Keep its other three declarations. http(s) links then use the browser's link cursor, and `a.md-path` gets `.chat .md-path`.
2. **Inert links get the arrow, everywhere.** `src/renderer/src/chat/Markdown.tsx`, `MdLink`: the last `<a>` (the branch whose `onClick` only calls `preventDefault`) gets `className="md-inert"`. The other two branches are unchanged.
3. **The rule.** `src/renderer/src/chat/chat.css`: directly after the rule `.chat .assistant a`, add this rule, unscoped so it also holds in plan cards and the Files preview:

   ```css
   /* Slice 44: a link whose click does nothing shows no hand. */
   a.md-inert {
     cursor: default;
   }
   ```

4. **Which link gets what:**

   | Link | Where | Class | Cursor |
   |---|---|---|---|
   | `https://…`, `http://…` | anywhere | none | pointer |
   | Path, e.g. `./docs/l.md` | with `OpenPathContext` set | `md-path` | pointer |
   | Path, e.g. `./docs/l.md` | no context (Archive, replay, plan card or Files preview outside a provider) | `md-inert` | arrow |
   | `mailto:…`, `#top`, an empty or dropped href | anywhere | `md-inert` | arrow |

5. Update the comment above `MdLink` only if it would otherwise be wrong; it stays accurate as written, so no change is expected.

## Interfaces

None. No contract, IPC or function signature changes. The one new name is the CSS class `md-inert`.

## Decisions

Follows 244. Waldo's choices, numbered at release:

- **P1 Inert links:** arrow. The hand appears only where a click does something. (waldo, 2026-11-06)
- **P2 Where:** the same rule everywhere Markdown renders, so plan cards and the Files preview change too. (waldo, 2026-11-06)
- **P3 Scope:** the cursor only. No hover effect, no other link styling, terminal tab links left out. (waldo, 2026-11-06)
- **P4 Order:** after slice 43, never beside it (`depends: 43` and `notWith: 43`). The arrow stays until 43a and 43b have landed. (waldo, 2026-11-06)

## Tests (Red first)

All in `tests/chatLinkCursor.test.ts`. CSS tests read `chat.css` with `readFileSync` and use a local `rule(selector)` helper copied from `tests/chatTranscriptEmphasis.test.ts:14-18`. Render tests use `renderToStaticMarkup` of `Markdown`, wrapped in `OpenPathContext.Provider` with `value: () => undefined` when "with context" is stated.

1. CSS: `rule('.chat .assistant a')` does not contain `cursor` and still contains `color: var(--c-accent)`.
2. CSS: `rule('a.md-inert')` contains `cursor: default`.
3. CSS: `rule('.chat .md-path')` contains `cursor: pointer`.
4. Render, no context: `[site](https://example.com/x)` contains `target="_blank"` and not `md-inert`.
5. Render, with context: `[site](https://example.com/x)` does not contain `md-inert`.
6. Render, with context: `[doc](./docs/l.md)` contains `class="md-path"` and not `md-inert`.
7. Render, no context: `[doc](./docs/l.md)` contains `class="md-inert"` and not `md-path`.
8. Render, with context: `[mail](mailto:a@b.c)` contains `class="md-inert"`.
9. Render, with context: `[top](#top)` contains `class="md-inert"`.
10. Render, no context: `[x](javascript:alert(1))` contains `class="md-inert"` and not `javascript:`.

**Mutation:** put `cursor: default;` back into the rule `.chat .assistant a`. Test 1 must fail. Revert it.

## Smoke

Only a test copy, through `scripts/smoke.sh`. Each Bash call is a new shell: set `CLAUNES_HOME` on the launch command itself. No login, fake SDK fixture only.

```sh
scripts/build-app-copy.sh --adhoc     # prints the bundle path
H=/tmp/claunes-44-smoke; mkdir -p "$H"; CLAUNES_HOME="$H" SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9346
node scripts/eval-window.mjs 9346 "[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Settings').click(); 1"
sleep 1
node scripts/eval-window.mjs 9346 "document.querySelector('section[aria-label=\"Chat fixture\"] button').click(); 1"
sleep 1
node scripts/eval-window.mjs 9346 "(()=>{const host=document.querySelector('.chat .assistant');const mk=(p,href,cls)=>{const a=document.createElement('a');a.href=href;a.textContent='x';if(cls)a.className=cls;p.append(a);const c=getComputedStyle(a).cursor;a.remove();return c};return {external:mk(host,'https://x.test'),path:mk(host,'./a.md','md-path'),inert:mk(host,'#top','md-inert'),outsideLink:mk(document.body,'https://x.test'),outsideInert:mk(document.body,'#top','md-inert')}})()"
kill <the pid smoke.sh printed>
```

Expected output of the last eval, exactly: `{"external":"pointer","path":"pointer","inert":"default","outsideLink":"pointer","outsideInert":"default"}`. `outsideLink` proves the browser's link cursor holds outside the chat, as in plan cards and the Files preview.

## Manual steps for waldo (not blocking)

M1. In the new build, in a live session, ask Claude for a message with `[site](https://example.com)` and `[doc](./README.md)`. Hover both: a hand. Add `[top](#top)`: an arrow.

## Files

- New, owned: `tests/chatLinkCursor.test.ts`.
- Edits: `src/renderer/src/chat/Markdown.tsx` (one attribute in `MdLink`), `src/renderer/src/chat/chat.css` (one line out, one rule in, directly after `.chat .assistant a`).
- Shared: `docs/slices/STATUS.md` (this slice's row), `docs/slices/README.md` (this slice's row state).
- `README.md`: no change, this restores expected behaviour and adds no feature.

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass, the mutation fails test 1, the smoke prints the expected line, the `STATUS.md` row is updated, `claunes-reviewer` returns LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
