---
slice: 35
title: Transcript emphasis
parts: 35
depends: 07
owns.35: src/renderer/src/chat/toolCardHead.ts, tests/chatToolCardHead.test.ts, tests/chatTranscriptEmphasis.test.ts
edits.35: src/renderer/src/chat/ToolCard.tsx, src/renderer/src/chat/chat.css, src/renderer/src/chat/fixtures.ts, src/shared/toolSummary.ts, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 35: Transcript emphasis

**Released by waldo 2026-11-06 (decisions 183-195, P1-P13 in order).** Before starting, re-run the "Verified against the code" list if the code moved.

`now`. Depends on: 07 (done). Decisions: 183-195. Owns: `src/renderer/src/chat/toolCardHead.ts`, `tests/chatToolCardHead.test.ts`, `tests/chatTranscriptEmphasis.test.ts`. Renderer only.

## Goal

While scrolling a transcript, waldo can spot his own messages and every Skill and MCP tool use at a glance. His message bubble gets a warm tint, Skill cards a violet tint, MCP cards a teal tint, and those two cards show the real skill or server and tool name in bold.

Out of scope: right-aligned messages (P2), Agent, Task, Bash and all other tool cards (P6), `QuestionCard` answers (P7), `PermissionCard` (P11), a Settings control for the colours (P12), Markdown exports and `toolSummary` output.

## Verified against the code (2026-11-06, commit 013f2e8)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The user bubble and tool cards share one background | `chat/chat.css:79` and `chat/chat.css:250` (`var(--c-surface)`) | This is why they blend; both get their own variable |
| `--c-surface` is 5 % text colour; `--c-accent` is `#c96442` in both colour schemes; `--c-bg` follows the scheme | `chat/chat.css:4,8,10`; `styles.css:3,19` | Mixing with `var(--c-bg)` gives opaque colours for light and dark from one line |
| Bubble markup is one element | `chat/MessageList.tsx:25`; `grep -rn "user-message" src tests scripts` finds only it and `chat.css:76` | One CSS rule is enough |
| Bubble is already left-aligned | `chat/chat.css:77` (`align-self: flex-start`) | Stays (P2) |
| Live sessions, the Archive and the fixture route all render `ChatPane` | `overview/SessionView.tsx:186`, `archive/ArchiveBrowser.tsx:180`, `chat/ChatFixtureRoute.tsx:20` | P3 needs no extra code |
| Card name and summary are set in one place | `chat/ToolCard.tsx:42,47,50-51` | The only component edit |
| Nested cards are also `ToolCard` | `chat/AssistantMessage.tsx:25` | P9 needs no nesting rule |
| `.tool-name` has `flex: none` and no ellipsis | `chat/chat.css:268-271` | A long bold name needs its own shrink rule |
| `toolSummary` is shared with the export and `PermissionCard` | `src/main/archive/export.ts:36`, `chat/PermissionCard.tsx:30`, `tests/chatSummary.test.ts:28-30` | Its output must not change; a new renderer function builds the card head |
| The default branch of `toolSummary` is "first non-empty string input, flattened, cut at 60 characters" | `src/shared/toolSummary.ts:41-46` | Extract and export it, no behaviour change |
| Plugin MCP names look like `mcp__plugin_documents_docs__doc_export` | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:4932` | The `plugin_<plugin>_` prefix can be stripped |
| The MCP tool name is untrusted text | `sdk.d.ts:1281` | React escapes it; never use `dangerouslySetInnerHTML` |
| The tool is named `Skill` | constant `"Skill"` in the bundled CLI, `grep -a` on `node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude` (SDK 0.3.318) | Exact, case-sensitive match |
| The Skill input is `{ skill: string, args?: string }` | Only source: the tool schema and a real call in the session that wrote this spec. Not in `sdk-tools.d.ts`; a perl search of the bundled CLI found nothing | Not recorded in `docs/SDK-FACTS.md`, so B4 has a fallback for any other shape, and M1 confirms it |
| No existing class or variable clashes | `grep -n "tool-skill\|tool-mcp\|c-user-bubble" -r src` finds nothing | Names are free |
| The chat fixture has no Skill or MCP card | `chat/fixtures.ts` `tool_use` names: Read, Agent, Grep, Edit, Write, Bash | Add one of each for the smoke |
| `CLAUNES_FIXTURE` is not wired any more, despite the comment and slice 07 | `chat/ChatFixtureRoute.tsx:6`; `grep -rn "CLAUNES_FIXTURE" src scripts` finds nothing in `src/main`. `App.tsx:29` still renders the route from `?fixture=chat` | The smoke sets `location.search` through `scripts/eval-window.mjs`. Fixing the env var is out of scope |
| `chat.css` is also edited by slice 33 | `docs/slices/33-usage-panel-section.md:7` | The queue runs them one after the other through the overlap rule; no `notWith` needed |

Colours, computed as `color-mix` over `--c-bg` (WCAG contrast of the text colour on the tint):

| Variable | Mix | Dark on `#262522` | Text contrast | Light on `#faf9f6` | Text contrast |
|---|---|---|---|---|---|
| `--c-user-bubble` | `--c-accent` 18 % | `#433028` | 10.40 | `#f1ded6` | 11.04 |
| `--c-tool-skill` | `#8b6fd6` 16 % | `#36313f` | 10.55 | `#e8e3f1` | 11.41 |
| `--c-tool-mcp` | `#2f9c95` 16 % | `#273834` | 10.34 | `#daeae6` | 11.55 |

## Behaviour

**CSS, all in `src/renderer/src/chat/chat.css`**

- B1. In the `.chat` block, after `--c-surface-2`, add exactly:
  ```css
  --c-user-bubble: color-mix(in srgb, var(--c-accent) 18%, var(--c-bg));
  --c-tool-skill: color-mix(in srgb, #8b6fd6 16%, var(--c-bg));
  --c-tool-mcp: color-mix(in srgb, #2f9c95 16%, var(--c-bg));
  ```
- B2. `.chat .user-message` gets `background: var(--c-user-bubble);`. Nothing else in that rule changes. Attachment chips inside it stay as they are.
- B3. After the `.chat .tool-card` rule, add:
  ```css
  .chat .tool-card.tool-skill {
    background: var(--c-tool-skill);
  }
  .chat .tool-card.tool-mcp {
    background: var(--c-tool-mcp);
  }
  .chat .tool-skill > .tool-head > .tool-name,
  .chat .tool-mcp > .tool-head > .tool-name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  ```
  The tint is on the card, so it covers the open body and nested cards (P9). `.chat .tool-card` keeps `var(--c-surface)` for every other tool. State dots, hover and error colours are unchanged.

**Card head, `toolCardHead(name, input)` in `src/renderer/src/chat/toolCardHead.ts`, pure**

- B4. `name === 'Skill'` (exact):
  - `kind` is `skill`.
  - `input.skill` is a non-empty string: `name` is `Skill <input.skill>`, for example `Skill claunes-spec`, and `summary` is `input.args` flattened and cut at 60 characters, or `''` when `args` is missing, empty or not a string.
  - Otherwise: `name` is `Skill` and `summary` is `firstStringInput(input)`.
- B5. `name` starts with `mcp__`:
  - `kind` is `mcp`. `rest` is the name without `mcp__`; `cut` is `rest.indexOf('__')`, the same split `toolSummary` uses.
  - `cut > 0`: `server` is `rest.slice(0, cut)`, `tool` is `rest.slice(cut + 2)`, and `name` is `` `${displayServer(server)} · ${tool}` `` with U+00B7 between two spaces.
  - Otherwise: `name` is `rest`.
  - `summary` is `firstStringInput(input)`.
- B6. `displayServer(server)` applies, in this order, `server.replace(/^plugin_[^_]+_(?=.)/, '')` and `.replace(/^claude_ai_(?=.)/, '')`:

  | Tool name | Card name |
  |---|---|
  | `mcp__plugin_bc-observatory_bc-code-atlas__bcatlas_diff` | `bc-code-atlas · bcatlas_diff` |
  | `mcp__claude_ai_Atlassian__search` | `Atlassian · search` |
  | `mcp__ifacto-token-tracker__report_token_waste` | `ifacto-token-tracker · report_token_waste` |

  A plugin name that itself holds an underscore leaves part of it visible (`plugin_a_b_srv` shows `b_srv`). Accepted: the name stays readable and nothing else depends on it.
- B7. Any other name, including `Agent`, `Task` and `skill`: `kind` is `plain`, `name` is the tool name unchanged, `summary` is `toolSummary(name, input)`. Plain cards look and read exactly as before.

**Component, `src/renderer/src/chat/ToolCard.tsx`**

- B8. Replace line 42 with `const head = toolCardHead(block.name, block.input)`. The card class is `` `tool-card ${state}${head.kind === 'plain' ? '' : ` tool-${head.kind}`}` ``. The name span shows `head.name` and the summary span shows `head.summary`. Drop the `toolSummary` import from this file.

**Shared, `src/shared/toolSummary.ts`**

- B9. Export `flattenAndCut(text: string): string` (`truncate(text.replace(/\s*\n\s*/g, ' ').trim(), BASH_LIMIT)`) and `firstStringInput(input)` (the current default branch), and make the default branch call `firstStringInput`. Output of `toolSummary` stays identical; `tests/chatSummary.test.ts` stays green unchanged.

**Fixture, `src/renderer/src/chat/fixtures.ts`**

- B10. After the `t-agent` tool result (line 95), insert:
  ```ts
  {
    type: 'assistant_message',
    messageId: 'm-tools',
    blocks: [
      { type: 'tool_use', id: 't-skill', name: 'Skill', input: { skill: 'date-helpers', args: 'parse ISO dates' } },
      { type: 'tool_use', id: 't-mcp', name: 'mcp__plugin_docs-kit_docs__search', input: { query: 'date-fns parseISO' } }
    ],
    model: 'claude-sonnet-4-5',
    at: at(16)
  },
  { type: 'tool_result', toolUseId: 't-skill', content: 'Launching skill: date-helpers', isError: false, at: at(16) },
  { type: 'tool_result', toolUseId: 't-mcp', content: 'parseISO parses an ISO 8601 string.', isError: false, at: at(16) },
  ```
  In the comment on line 47, change `A 30-event log` to `A log`.

## Interfaces

```ts
// src/renderer/src/chat/toolCardHead.ts
export type ToolCardKind = 'skill' | 'mcp' | 'plain'
export interface ToolCardHead {
  kind: ToolCardKind
  name: string
  summary: string
}
export function toolCardHead(name: string, input: Record<string, unknown>): ToolCardHead

// src/shared/toolSummary.ts (added exports)
export function flattenAndCut(text: string): string
export function firstStringInput(input: Record<string, unknown>): string
```

No change to `src/shared/contracts.ts`, IPC or the main process.

## Decisions

Numbered decisions followed: 62 and 69 are not touched (renderer only). Choices waldo made on 2026-11-06:

- P1. Your message bubble: warm accent tint, 18 % of `--c-accent` over `--c-bg`.
- P2. Your messages stay on the left.
- P3. The new look applies to live sessions and the Archive.
- P4. Skill and MCP cards get a tint per kind: Skill violet, MCP teal. All other cards stay grey.
- P5. The real name becomes the bold part (`Skill claunes-spec`, `bc-code-atlas · bcatlas_diff`), with the `plugin_<plugin>_` prefix stripped. `toolSummary` and Markdown exports stay unchanged.
- P6. Only Skill and MCP cards stand out; Agent and Task stay grey.
- P7. Answers in a `QuestionCard` stay as they are.
- P8. The grey text shows the Skill args or the first MCP text input, cut at 60 characters, and is empty without one.
- P9. The tint covers the whole card everywhere: open body and nested inside Agent cards.
- P10. The `claude_ai_` prefix is stripped too (`Atlassian · search`).
- P11. `PermissionCard` stays as it is.
- P12. Colours are fixed variables in `chat.css`; no Settings control.
- P13. One part.

## Tests (Red first)

`tests/chatToolCardHead.test.ts`, pure calls to `toolCardHead`:

- Skill with skill and args: `('Skill', { skill: 'claunes-spec', args: 'do it' })` returns `{ kind: 'skill', name: 'Skill claunes-spec', summary: 'do it' }`.
- Skill without args: `('Skill', { skill: 'x' })` has summary `''`.
- Skill with long multi-line args: `args` of `'a\n  b'` gives `'a b'`; 80 `x` characters give 60 `x` plus `…`.
- Skill with another input shape: `('Skill', { command: 'foo' })` returns `{ kind: 'skill', name: 'Skill', summary: 'foo' }`.
- Plugin MCP: `mcp__plugin_bc-observatory_bc-code-atlas__bcatlas_diff` gives kind `mcp`, name `bc-code-atlas · bcatlas_diff`.
- Connector MCP: `mcp__claude_ai_Atlassian__search` gives name `Atlassian · search`.
- Plain server: `mcp__ifacto-token-tracker__report_token_waste` gives name `ifacto-token-tracker · report_token_waste`.
- MCP without a tool part: `mcp__solo` gives kind `mcp`, name `solo`.
- MCP summary: `('mcp__a__b', { limit: 3, query: 'hello' })` has summary `hello`; `{ limit: 3 }` has summary `''`.
- Plain tools: `('Bash', { command: 'npm test' })` returns `{ kind: 'plain', name: 'Bash', summary: 'npm test' }`; `('Agent', { description: 'Find' })` has kind `plain`, summary `Find`; lowercase `skill` has kind `plain`.

`tests/chatTranscriptEmphasis.test.ts`:

- Each of Skill, MCP, Bash: `renderToStaticMarkup(createElement(ToolCard, { block, live: false }))` with a finished tool block; the class holds `tool-skill`, `tool-mcp`, or neither respectively, and the Skill and MCP markup holds the expected `tool-name` text.
- Read `chat.css` with `readFileSync`: the `.chat` block holds the three literal variable lines of B1.
- `chat.css`: the `.chat .user-message` rule holds `background: var(--c-user-bubble)` and `align-self: flex-start`, and does not hold `--c-surface`.
- `chat.css`: `.chat .tool-card.tool-skill` holds `var(--c-tool-skill)`, `.chat .tool-card.tool-mcp` holds `var(--c-tool-mcp)`, and the plain `.chat .tool-card` rule still holds `var(--c-surface)`.

`tests/chatSummary.test.ts` stays unchanged and green.

**Mutation:** in `chat.css`, set `.chat .user-message` back to `background: var(--c-surface);`. The test on the `.chat .user-message` rule must fail. Restore it.

## Smoke

Only a test copy: scratch `CLAUNES_HOME`, its own `--user-data-dir` and `CLAUNES_TEST_COPY=1`, all set by `scripts/smoke.sh`. No login is needed because the fixture route runs no session.

```sh
export CLAUNES_HOME=$(mktemp -d)
scripts/build-app-copy.sh --adhoc     # prints the bundle path
SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9341
node scripts/eval-window.mjs 9341 "location.search='?fixture=chat'; 1"
sleep 2
node scripts/eval-window.mjs 9341 "(()=>{const bg=s=>{const e=document.querySelector(s);return e?getComputedStyle(e).backgroundColor:null};const names=[...document.querySelectorAll('.tool-skill .tool-name,.tool-mcp .tool-name')].map(e=>e.textContent);return {user:bg('.user-message'),skill:bg('.tool-card.tool-skill'),mcp:bg('.tool-card.tool-mcp'),plain:bg('.tool-card:not(.tool-skill):not(.tool-mcp)'),names}})()"
kill <the pid smoke.sh printed>
```

Look for: all four colours non-null and all different, and `names` equal to `["Skill date-helpers","docs · search"]`. Kill only the pid `smoke.sh` printed. Report the values in the review.

Manual steps for waldo:

- M1, after deploy: in a real session, have a skill run and open its card. `Skill <name>` in bold confirms the input shape. A bare `Skill` means the input differs from this spec; report it, the card still works through the fallback.
- M2, after deploy: judge the three tints in dark and light mode while scrolling a real session. A shade change is a small follow-up in `chat.css` (P12).

## Files

Owned:

- `src/renderer/src/chat/toolCardHead.ts`
- `tests/chatToolCardHead.test.ts`
- `tests/chatTranscriptEmphasis.test.ts`

Edits:

- `src/renderer/src/chat/ToolCard.tsx`: B8.
- `src/renderer/src/chat/chat.css`: B1-B3.
- `src/renderer/src/chat/fixtures.ts`: B10.
- `src/shared/toolSummary.ts`: B9, two exports, no behaviour change.
- `README.md`: one line where the chat is described.
- `docs/slices/STATUS.md`, `docs/slices/README.md`: this slice's row only.

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the mutation was seen failing and was restored; the smoke values are reported; README and the `STATUS.md` row are updated; `claunes-reviewer` returned LAND; landed on main with the slice number in the commit title. M1 and M2 do not block landing.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. The Skill input shape is not recorded: B4 has a fallback for any other shape, so coding does not depend on it, and M1 confirms it.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
