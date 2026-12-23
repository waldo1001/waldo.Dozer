---
slice: 217
title: Operators text cleanup
parts: 217
depends: 215
owns.217: tests/staleGuideText.test.ts
edits.217: src/main/help/server.ts, tests/helpServer.test.ts, src/renderer/src/overview/OverviewProvider.tsx, src/renderer/src/schedules/ScheduledSection.tsx, docs/user/settings.md, docs/user/local-models.md, docs/user/schedules.md, docs/user/operators.md, docs/user/assistant.md
---

# Slice 217: Operators text cleanup

`queued`. Depends on: 215 (done; every part of the Operators chain 209-215 is done). Decisions: 1726, 1734, 2344-2373 (210, the built-in
operator Dozer), 2444-2459 (214), 2460-2476 (215), and P1-P8 below. Owns: see the frontmatter.

After the Operators chain landed, some text still describes the old Dozer Assistant: an icon in the Chats header, a Scheduled section
between Chats and Spaces, an Operators section that hides on another Mac. This slice brings the help sentence every project session gets,
five guide pages and two code comments in line with the app as it is. Text only: no behaviour changes.

Two corrections to done specs ship with this spec itself, not with the coding part (P6): slice 213's smoke step 3 (report_run counts only in
the run's scheduled turn) and slice 215's B2.1 and P8 (the host's Assistant chats stay in Chats). They are already applied in the pull
request that adds this file.

## Goal

Afterwards a session that asks the help server where to start other sessions is told about Dozer in the Operators section and about the
user's own operators, and the guide says where Dozer, its chats and the Scheduled section really are.

Out of scope, by name: renaming the Settings card `Dozer Assistant` or any other UI string (P2); the header `<account> · Assistant`, the
dialog text `Pick the Claude account the Assistant runs on...` and the Archive label `Assistant` stay as they are; the smoke step 5 of slice
210, the smoke step 3 wording of slice 209 (`report news`), decision 2437 and the CODEX-FACTS T2 line (another spec session covers those);
the landing policy of `/dev-loop` (`--admin`).

## Verified against the code (2026-12-23, ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `PROJECT_SENTENCE` is `' A session works in its own folder; the Dozer Assistant (its icon is in the Chats header) can start sessions and schedules in any space.'`; `helpInstructions(false)` appends it, `helpInstructions(true)` does not | `src/main/help/server.ts:26-30` | B1 replaces the constant. |
| The test pins the same sentence and asserts the Assistant's text has no `Dozer Assistant` | `tests/helpServer.test.ts:98-108` | The test's `SENTENCE` changes with it. |
| The Assistant icon left the Chats header in 210c; Dozer is the fixed first block of the Operators section | `tests/assistantModel.test.ts:178`, `docs/DEVELOPMENT.md:871` | The help sentence and the comment point to the Operators section. |
| The comment says the Assistant `opens from the icon in the Chats header and from the update banner only` | `src/renderer/src/overview/OverviewProvider.tsx:207` | B4.1. |
| The sidebar order is Operators, Spaces, Chats, Scheduled, Remote | `src/renderer/src/overview/Slots.tsx:35-46` (`TreeSlot`) | schedules.md and the ScheduledSection comment say "after Chats". |
| The comment says `Layout slot tree, between Chats and Spaces` | `src/renderer/src/schedules/ScheduledSection.tsx:188` | B4.2. |
| schedules.md says the Scheduled section `sits between **Chats** and **Spaces**` | `docs/user/schedules.md:11` | B3.3. |
| settings.md: the card line `See the page on the Dozer Assistant.`, line 39 `the Assistant's account ... Assistant chat`, the Tip heading `### Give the Assistant a home`, line 45 names the card | `docs/user/settings.md:19`, `:39`, `:43`, `:45` | B3.1; line 45 keeps the card name (P2). |
| The Settings card is titled `Dozer Assistant` (h3 and aria-label) | `src/renderer/src/assistant/AssistantCardView.tsx:17`, `:20` | Unchanged (P2); the guide keeps naming it so. |
| The guide page `assistant.md` is titled `# Dozer, the built-in operator` | `docs/user/assistant.md:1` | settings.md links to it by that name. |
| local-models.md lists `Sessions, chats, schedules, nested sessions and the Dozer Assistant` | `docs/user/local-models.md:7` | B3.2. |
| Operators run on any profile kind since 214; operators.md:77 still opens with `An operator works on Claude and Local model profiles` | `docs/user/operators.md:69`, `:77`, `src/main/operators/validate.ts:31` | B3.4 rewords :77. |
| A session or schedule an operator starts in a space still uses that space's profile, which must be Claude or Local model | `docs/user/operators.md:56`, `src/main/operators/reach/actions.ts:127-133` (`resolveTarget`) | The rewording keeps that limit. |
| assistant.md says the Operators section is hidden while the window shows another Mac | `docs/user/assistant.md:38` | Stale since 215b: B3.5. |
| While attached, `OperatorsSectionView` shows the host's operators without the Dozer block, and `ChatsSection` passes `remote.showsHost` as `includeAssistant` | `src/renderer/src/operators/OperatorsSection.tsx:94-100`, `src/renderer/src/chats/ChatsSection.tsx:31`, `src/renderer/src/chats/model.ts:24-26` | The host's Dozer chats are in Chats, read-only (decision 1726). |
| assistant.md calls Dozer `the Assistant` in running text on lines 15, 20, 23, 25, 29, 35, 49, 57; line 20 also quotes the dialog text and the card name | `grep -n Assistant docs/user/assistant.md` | B3.5 replaces running text only. |
| No test reads the text of the guide lines this slice changes | `grep -rn "Give the Assistant\|between \*\*Chats\*\*\|The Assistant searches\|An operator works on Claude" tests` (no hit) | Only the new guard test pins them. |
| `tests/userGuide.test.ts` checks every page: title, the four headings, 400 to 12,000 characters, no developer words | `tests/userGuide.test.ts:23-40` | The edits keep headings and sizes; it must stay green. |
| `report_run` counts only while `reportOpen`, set for the run's first turn | `src/main/sessions/manager.ts:611`, `:666-674`, `src/main/schedules/tools.ts:267` | The 213 smoke correction (applied in this PR). |
| The fakes parse `call-schedule <name>\|<cron>\|<prompt>` with the prompt to the end of the line, so the prompt may hold `\|` | `src/main/codex/devFakeCodex.ts:333`, `src/main/copilot/devFakeCopilot.ts:255` | `call-schedule Daily\|0 9 * * *\|call-report false\|` gives the prompt `call-report false\|`. |
| A run whose report says no news closes when its turn ends | `src/main/sessions/manager.ts:3007` | Corrected step 3 holds. |

## Behaviour

### B1 The help sentence (`src/main/help/server.ts`, `PROJECT_SENTENCE`)

1. The constant becomes exactly (P1):
   `' A session works in its own folder; Dozer, the built-in operator at the top of the Operators section, can start sessions and schedules in any space, and your own operators in the spaces on their list.'`
2. `BASE_INSTRUCTIONS` and `helpInstructions` stay as they are: the Assistant (Dozer) gets the base text only.

### B2 The guard (`tests/staleGuideText.test.ts`, new, P5)

1. It reads `src/main/help/server.ts` and every `docs/user/*.md`.
2. None of them contains `Chats header`.
3. No `docs/user/*.md` contains `between **Chats** and **Spaces**`, `the Dozer Assistant run` or `the **Operators** section and the banner are hidden`.

### B3 The guide

Every quoted line below is the whole new line; replace the old line with it. Nothing else on those pages changes.

1. `docs/user/settings.md` (P2, P7):
   - line 19: `- **Dozer Assistant**: the **Account** that Dozer, the built-in operator, runs on, with the first choice **Not set**. A change applies to the next Dozer chat. See the page on Dozer, the built-in operator.`
   - line 39: `- Changing Dozer's account does not move an open Dozer chat: it takes effect for the next one.`
   - line 43: `### Give Dozer a home`
   - line 45 stays (it names the card `Dozer Assistant`).
2. `docs/user/local-models.md` line 7 (P3): replace `Sessions, chats, schedules, nested sessions and the Dozer Assistant run on such an account` by
   `Sessions, chats, schedules, nested sessions and operators, Dozer among them, run on such an account`; the rest of the line stays.
3. `docs/user/schedules.md` line 11: replace `sits between **Chats** and **Spaces**` by `sits after **Chats**`; the rest stays.
4. `docs/user/operators.md` line 77 (P7): `- A session or a schedule that an operator starts in one of your spaces runs on that space's profile, which must be a Claude or Local model profile; a space whose profile runs Codex or GitHub Copilot cannot be used for that yet.`
5. `docs/user/assistant.md` (P4, P7). In running text `the Assistant` becomes `Dozer`; the dialog text, the card name and the header stay:
   - line 15, last sentence: `Dozer is for what only it can do: starting, scheduling and talking to other sessions.`
   - line 20: only the end changes: `a change applies to the next Assistant chat.` becomes `a change applies to the next Dozer chat.` (the bold
     `**Pick the Claude account the Assistant runs on**` and `**Dozer Assistant**` stay: they are the window's own labels).
   - line 23: `the same open Assistant chat` becomes `the same open Dozer chat`.
   - line 25: `opens the Assistant and asks` becomes `opens Dozer and asks`.
   - line 29: `- Dozer runs on a Claude account or a Local model account, not on a Codex or GitHub Copilot account.`
   - line 35: `- Reading a session of yours asks once per session: **Allow once** on that card holds until you mark the Dozer chat **Done**. A session Dozer started itself it may read at once.`
   - line 38: `- While the window shows another Mac, Dozer is not in the **Operators** section and the banner is hidden; that Mac's Dozer chats stay in **Chats**, read-only.`
   - line 49: `Dozer searches the guide and answers with numbered steps and a prompt you can paste.`
   - line 57: `and the Assistant may read it afterwards` becomes `and Dozer may read it afterwards`.
   - line 21 stays (it quotes the header `<account> · Assistant`).

### B4 Code comments (P7)

1. `src/renderer/src/overview/OverviewProvider.tsx:207`: `// Slice 152e (E3, P36), 210c: the Assistant (Dozer) opens from the Dozer row of the Operators section and from the update banner only.`
2. `src/renderer/src/schedules/ScheduledSection.tsx:188`: `/** Layout slot \`tree\`, after Chats (decision 1028, amends P27; order of slice 210b P16): the schedules and their open runs. */`

## Interfaces

```ts
// src/main/help/server.ts (constant only; no signature changes)
const PROJECT_SENTENCE = ' A session works in its own folder; Dozer, the built-in operator at the top of the Operators section, can start sessions and schedules in any space, and your own operators in the spaces on their list.'
```

No contract, IPC or renderer API changes.

## Decisions

Follows 1726 (no Assistant on another Mac; its chats read-only), 1734 (the Assistant opens from one place), 2344-2373 (210: Dozer is the
fixed first operator, its icon left the Chats header), 2444-2459 (214: operators on any profile kind), 2460-2476 (215: the Operators section
while attached).

New, from waldo (2026-12-23):

- **P1** The help sentence names Dozer, its place at the top of the Operators section, and the user's own operators in the spaces on their
  list (B1.1).
- **P2** The Settings card keeps the title `Dozer Assistant`; only the guide changes. No UI string changes in this slice.
- **P3** local-models.md lists `operators, Dozer among them`.
- **P4** assistant.md line 38 names both: Dozer is not in the Operators section on another Mac, and that Mac's Dozer chats stay in Chats,
  read-only.
- **P5** A guard test pins the stale phrases out (B2).
- **P6** The corrections to the done specs 213 (smoke step 1 and 3) and 215 (B2.1, P8) land with this spec's pull request, not with the
  coding part.
- **P7** Also in: the two stale code comments, the misleading operators.md line 77, and `the Assistant` in the running text of assistant.md
  and settings.md.
- **P8** No changelog line: guide wording only.

## Tests (Red first)

- `tests/helpServer.test.ts` `helpInstructions (B6)`: `SENTENCE` becomes the B1.1 text; `helpInstructions(false)` is `BASE + SENTENCE`,
  `helpInstructions(true)` is `BASE` and does not contain `Dozer Assistant` (unchanged assertions). Red before B1.
- `tests/staleGuideText.test.ts` `the help sentence has no Chats header`: read `src/main/help/server.ts`, expect it not to contain
  `Chats header`. Red before B1.
- `tests/staleGuideText.test.ts` `no guide page mentions the Chats header`: for every file in `docs/user/*.md`, expect no `Chats header`.
- `tests/staleGuideText.test.ts` `the guide has the sidebar order and the remote Dozer right`: for every `docs/user/*.md`, expect none of
  `between **Chats** and **Spaces**`, `the Dozer Assistant run`, `the **Operators** section and the banner are hidden`. Red before B3.
- `tests/userGuide.test.ts` stays green unchanged (headings, sizes, no developer words).

**Mutation:** put the old `PROJECT_SENTENCE` (with `(its icon is in the Chats header)`) back in `src/main/help/server.ts`: both
`helpInstructions (B6)` in `tests/helpServer.test.ts` and `the help sentence has no Chats header` in `tests/staleGuideText.test.ts` must
fail. Restore it.

## Smoke

Text only, so no app launch: the fake SDK does not echo its MCP server instructions, and the unit tests read the real constant and pages.

1. `npm test -- helpServer staleGuideText userGuide` is green.
2. `grep -rn "Chats header" src/main/help docs/user` prints nothing.
3. `npm run typecheck` and `npm test` are green.

## User guide and changelog

- `docs/user/settings.md`, `local-models.md`, `schedules.md`, `operators.md`, `assistant.md`: the lines in B3, nothing else.
- `CHANGELOG.md`: no line (P8).

## Files

- Owned: `tests/staleGuideText.test.ts` (new).
- Edits: `src/main/help/server.ts` (`PROJECT_SENTENCE`), `tests/helpServer.test.ts` (`SENTENCE`), `src/renderer/src/overview/OverviewProvider.tsx`
  (one comment), `src/renderer/src/schedules/ScheduledSection.tsx` (one comment), the five guide pages of B3.
- Shared: the `STATUS.md` row; one line in `docs/DEVELOPMENT.md`.
- Not touched: `docs/slices/209-*.md`, `210-*.md`, `docs/CODEX-FACTS.md`, `DECISIONS.md` 2437 (the other spec session's), `CHANGELOG.md`.

## Done when

The rules of `docs/slices/README.md`, the `STATUS.md` row `done`, a review by `dozer-reviewer` with LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
