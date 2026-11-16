---
slice: 64
title: Tell sessions when Claude in Chrome is off
depends: 63b
owns.64: tests/sessionLinksChromeNote.test.ts
edits.64: src/main/sessions/chrome.ts, src/main/sessionLinks/server.ts, src/main/sessionLinks/instance.ts, src/main/sessions/manager.ts, docs/SDK-FACTS.md
---

# Slice 64: Tell sessions when Claude in Chrome is off

`now`, released 2026-11-12 (see Decisions: waldo asked for spec, code and release while away). Depends on: 63 (done). Decisions: 48 (link
server), 581, 606-617; 618-622 (P1-P5 below). Owns: see the frontmatter. One part.

## Goal

On 2026-11-12 waldo opened a nested session for a browser task. Neither it nor its parent had Claude in Chrome: no profile had the switch on
(`~/.claunes/profiles.json`: `chromeEnabled` absent on all three profiles; the log of 0.7.15 has no `chrome` line). The child said "no Chrome
tools", and the parent improvised a headless `claude --chrome` from Bash, outside Claunes (no approval cards, its own manifest rewrite). After
this slice, every real session whose profile has Chrome off (or whose copy skipped it) is told so in its MCP server instructions, with the
way to turn it on, so the model tells the user instead of guessing or building a bridge of its own.

Out of scope: changing the default of the switch (decision 606 stays), turning it on for a profile, a per-session or nested-session Chrome
choice, a chat notice, the base system prompt (`systemPrompt` stays unset for real sessions), and blocking `claude --chrome` in Bash.

## Verified against the code (2026-11-12, commit 96ca3c8)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `launch()` computes `chrome = chromeLaunch(...)` after `links` and `nest`, and builds the link server with `links.serverFor(summary.id, { nest })` in the same options literal | `src/main/sessions/manager.ts:1219-1243` | The note is passed in that call; nothing else in `launch()` changes |
| `chromeLaunch` returns `'off'` for a chat and for a switch that is off, `'skipped'` for on but not the installed app, `'on'` otherwise | `src/main/sessions/chrome.ts:18-21` | B1 maps it to a note; a chat gets none |
| The deps type of the link service: `serverFor(readerId: string, opts?: { nest: boolean })` | `manager.ts:108`; implemented in `src/main/sessionLinks/instance.ts:66-68` | Both widen to `{ nest: boolean; chrome?: ChromeNote }` |
| `linkServer(service, readerId, opts)` passes the fixed `INSTRUCTIONS` string to `createSdkMcpServer` | `src/main/sessionLinks/server.ts:15`, `:37`, `:50` | B2 builds the string per server with a pure `linkInstructions(opts)` |
| One link server is built per launch | `manager.ts` comment "one new in-process server per launch" (`:1240`) | The note always matches the launch's state |
| The model sees the `claunes-links` instructions: this session (Claunes 0.7.15, bundled CLI 2.1.318) has a system prompt section "MCP Server Instructions" with "## claunes-links" and the `INSTRUCTIONS` text word for word | observed in session ef66ae60, 2026-11-12 | The channel works without touching `systemPrompt` |
| Instructions are part of the system prompt, which the CLI records per conversation (`snapshot`, default on) | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:2468-2489` | A switch flipped later reaches a resumed conversation only after compaction or in a new session; B3 says so |
| No profile has `chromeEnabled`; no `chrome` line in `~/.claunes/logs/claunes-2026-11-11.log` after the 0.7.15 install (23:47 UTC) | commands of 2026-11-12 00:52 CET | The failure was the switch, not the nested path (63a tests the nested path) |

## Behaviour

### B1. Which note (`src/main/sessions/chrome.ts`)

`export type ChromeNote = 'off' | 'skipped'` and `export function chromeNote(chat: boolean, launch: ChromeLaunch): ChromeNote | undefined`:
`undefined` for a chat (whatever `launch` is) and for `'on'`; otherwise `launch` (`'off'` or `'skipped'`).

### B2. The instructions (`src/main/sessionLinks/server.ts`)

`export function linkInstructions(opts: { nest: boolean; chrome?: ChromeNote }): string` returns `INSTRUCTIONS` when `chrome` is undefined,
else `INSTRUCTIONS + ' ' + text`, where text is, literally:

- `'off'`: `Claude in Chrome is off for the profile of this session, so it has no mcp__claude-in-chrome__* browser tools. When a task needs the browser, tell the user that the switch Claude in Chrome in the profile form turns it on for sessions started after that, nested sessions included. Do not start claude --chrome or another browser bridge from Bash on your own: it runs outside the approval cards of Claunes. Do it only when the user asks for it.`
- `'skipped'`: `Claude in Chrome is on for the profile of this session, but this copy of Claunes is not the app in /Applications and started the session without it, so it has no mcp__claude-in-chrome__* browser tools. When a task needs the browser, tell the user. Do not start claude --chrome or another browser bridge from Bash on your own: it runs outside the approval cards of Claunes. Do it only when the user asks for it.`

Both texts are exported constants `CHROME_OFF_NOTE` and `CHROME_SKIPPED_NOTE` in `chrome.ts`. `linkServer(service, readerId, opts)` takes
`opts: { nest: boolean; chrome?: ChromeNote }` (default `{ nest: false }`) and passes `instructions: linkInstructions(opts)`. `nest` does not
change the instructions (as today).

### B3. Wiring (`instance.ts`, `manager.ts`)

`serverFor(readerId, opts)` forwards `opts` unchanged. In `launch()` the call becomes
`links.serverFor(summary.id, { nest, chrome: chromeNote(chat, chrome) })`; the `chrome` key is left out when the note is undefined, so a
session with Chrome on, and every chat, get exactly today's `{ nest }`. Nothing else changes: no notice, no log line, no change to `extraArgs`,
`allowedTools` or `canUseTool`. Because the CLI records the system prompt per conversation, a resumed conversation keeps the note it started
with until it is compacted; a new session or a nested child reads the profile at its own launch.

### B4. SDK-FACTS

Append one bullet to the "Claude in Chrome" section of `docs/SDK-FACTS.md`: the observation of the verification table (the `claunes-links`
instructions appear in the model's system prompt under "MCP Server Instructions"), and that slice 64 uses that channel for the Chrome note.

## Interfaces

```ts
// src/main/sessions/chrome.ts
export type ChromeNote = 'off' | 'skipped'
export const CHROME_OFF_NOTE: string     // literal of B2 'off'
export const CHROME_SKIPPED_NOTE: string // literal of B2 'skipped'
export function chromeNote(chat: boolean, launch: ChromeLaunch): ChromeNote | undefined

// src/main/sessionLinks/server.ts
export function linkInstructions(opts: { nest: boolean; chrome?: ChromeNote }): string
export function linkServer(service: LinkService, readerId: string, opts?: { nest: boolean; chrome?: ChromeNote }): McpSdkServerConfigWithInstance

// src/main/sessions/manager.ts (deps of the link service) and src/main/sessionLinks/instance.ts
serverFor(readerId: string, opts?: { nest: boolean; chrome?: ChromeNote }): McpSdkServerConfigWithInstance
```

## Decisions

Followed: 48, 80 (an `sdk` server never reaches argv), 581, 606 (default off stays), 610, 611, 617.

waldo asked on 2026-11-12, before going to sleep, to "spec it, start coding the fix, and when fixed, release it", and could not answer
questions. The session made these choices under that instruction, the most conservative it saw; waldo reviews them when he is back
(decisions 618-622):

- **P1 Diagnosis.** The failure is the switch being off on every profile, plus a model that did not know it. The nested path is not changed.
- **P2 Channel.** The `claunes-links` server instructions, per launch. Not the base system prompt (`systemPrompt` stays unset), not a chat notice (every session of every profile would show it, since all are off).
- **P3 Who gets the note.** Real sessions with `chromeLaunch` `off` or `skipped`, nested ones included. Not chats, not sessions with Chrome on.
- **P4 Wording.** The two texts of B2: say that Chrome is off and where to turn it on, and steer away from a home-made `claude --chrome` without forbidding it when the user asks.
- **P5 Not changed.** The default (606), the profiles' settings, and Bash.

## Tests (Red first)

- `tests/sessionLinksChromeNote.test.ts`: `chromeNote(true, 'off')`, `chromeNote(true, 'on')`, `chromeNote(false, 'on')` are undefined; `chromeNote(false, 'off')` is `'off'`; `chromeNote(false, 'skipped')` is `'skipped'`.
- same file: `linkInstructions({ nest: false })` and `linkInstructions({ nest: true })` equal today's instructions string (copy the literal from `server.ts:15` into the test).
- same file: `linkInstructions({ nest: true, chrome: 'off' })` equals that string + `' '` + `CHROME_OFF_NOTE`; `CHROME_OFF_NOTE` equals the B2 literal.
- same file: `linkInstructions({ nest: false, chrome: 'skipped' })` equals that string + `' '` + `CHROME_SKIPPED_NOTE`; `CHROME_SKIPPED_NOTE` equals the B2 literal.
- same file: `linkServer(service, 'r', { nest: false, chrome: 'off' })` (fake service as in `tests/sessionLinksServer.test.ts`) still exposes read and wait handlers (`linkHandlersOf`), and no start handler.
- same file, manager (temp `CLAUNES_HOME`, fake SDK, the harness with `sessionLinks`, `serverFor` wrapped in a spy): a session of a profile with `chromeEnabled` false gets `serverFor(id, { nest: true, chrome: 'off' })`; with `chromeEnabled: true` and `chromeAllowed: true` it gets `{ nest: true }` with no `chrome` key; with `chromeEnabled: true` and `chromeAllowed` absent, `{ nest: true, chrome: 'skipped' }`; a chat gets `{ nest: false }` with no `chrome` key; a nested child of a parent whose profile is off gets `{ nest: false, chrome: 'off' }`.

**Mutation:** make `linkInstructions` ignore `chrome` (return `INSTRUCTIONS` always). The tests "`chrome: 'off'` equals that string + ..." and "`chrome: 'skipped'` ..." must fail.

## Smoke

`scripts/smoke.sh` (scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`, fake SDK), confirm the test copy by its banner
`Test copy — not your real app` or `testCopy=1` in the page URL. On a `Test-Chrome` profile: start a session with the switch off, then one with
it on: both start and answer on the fake SDK, the second shows the skipped notice of 63 exactly as before, no error in the log. Stop only the
smoke's own pid. The note itself is proven by the tests (the fake SDK has no model to read it).

### Manual steps for waldo

- M1 (after the release): switch on Claude in Chrome on the profile you use for browser work. Then the nested-session check of 2026-11-12
  again: the child should list Chrome tools. On a profile with the switch off, ask a session to open a web page: it should tell you the
  switch is off instead of starting `claude --chrome` itself.
- Review P1-P5 (decisions 618-622) and change any you disagree with.

## Files

- Owns: `tests/sessionLinksChromeNote.test.ts`.
- Edits, one concern each: `src/main/sessions/chrome.ts` (type, two constants, `chromeNote`), `src/main/sessionLinks/server.ts` (`linkInstructions`, the `opts` type, the `instructions:` line), `src/main/sessionLinks/instance.ts` (the `opts` type), `src/main/sessions/manager.ts` (the deps type at `:108` and the `serverFor` call in `launch()`), `docs/SDK-FACTS.md` (B4).

## Done when

README rules, the `STATUS.md` row `64`, the review by `claunes-reviewer` with LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions. (P1-P5 were made by the session under waldo's explicit instruction while he could not answer; marked as such.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
