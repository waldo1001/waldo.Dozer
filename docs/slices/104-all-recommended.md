---
slice: 104
title: All recommended on the question card
parts: 104
depends: 07, 59
owns.104: tests/chatAllRecommended.test.ts
edits.104: src/renderer/src/chat/answers.ts, src/renderer/src/chat/QuestionCard.tsx, src/main/sessions/devFakeSdk.ts
---

# Slice 104: All recommended on the question card

`now`, released by waldo 2026-11-24. Depends on: 07 (question card), 59 (skip a question, last edit of `QuestionCard.tsx` and `answers.ts`), both done.
Decisions: 540, 541, 1130; 1183-1194 (P1-P12 below, in order). Owns: `tests/chatAllRecommended.test.ts`.

## Goal

A question card (`AskUserQuestion`, from Claude, Codex or Copilot) gets a button `All recommended`: one click sends, for every question, the
option(s) whose label ends in `(Recommended)`, as one answer, exactly as if waldo had ticked them and pressed Submit. The button is disabled
when the advice is not complete or not unambiguous.

Out of scope: the Agent Brain side panel of slice 97 (decision 1130 stays: a question there shows its text and `Open session` only); marking
recommended options visually; any change to Submit, to the answer format, to main's permission flow or to Codex/Copilot mapping.

## Verified against the code (2026-11-24, 7d72f17)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The card keeps per-question state `selections: Selections` and sends with `onAnswer(request.id, { kind: 'answer', updatedInput: buildAnswerInput(request.input, selections) })` | `src/renderer/src/chat/QuestionCard.tsx:86-127`, Submit at `:115-123` | The new button builds its own `Selections` and calls the same `onAnswer` + `buildAnswerInput`; no new IPC |
| `buildAnswerInput` writes `answers[question] = label` (multiSelect: labels in option order joined with `", "`) | `src/renderer/src/chat/answers.ts:52-76` | The sent labels keep their `(Recommended)` suffix, same as Submit does today (P2) |
| `parseQuestions` returns `QuestionDef { question, header, multiSelect, options: {label, description}[] }` | `src/renderer/src/chat/answers.ts:24-49` | The new pure function works on `QuestionDef[]` |
| The SDK has no structured "recommended" field; the convention is a `(Recommended)` label suffix | `node_modules/@anthropic-ai/claude-agent-sdk/sdk-tools.d.ts:1160` (`label: string`); `grep -n Recommended` on that file and `grep -rn Recommended src` both return nothing | Detection is purely on the label text (P3, P5) |
| Codex questions reach this card as `AskUserQuestion` with `multiSelect: false` | `src/main/sessions/codex/approvals.ts:37`, `:119` | The button works for Codex when its labels carry the suffix (P4) |
| Copilot questions reach this card with `header: 'Copilot asks'`, `multiSelect: false`, `description: ''` | `src/main/sessions/copilot/runner.ts:359-360` | Same; without a suffix the button is disabled |
| The card renders only in the chat, through `MessageList` | `grep -rn QuestionCard src/renderer` -> `chat/MessageList.tsx:18,69` | One place to change |
| A resolved, inactive or read-only card renders the summary branch, without buttons | `QuestionCard.tsx:90-102` | No button there; nothing to change |
| Button styles `.chat .btn`, `.chat .btn.primary`, `.chat .btn:disabled` exist | `src/renderer/src/chat/chat.css:556-580` | No CSS change; the new button is `className="btn"` |
| The dev fake triggers its question on `lower.includes('question')` | `src/main/sessions/devFakeSdk.ts:538` | The new `recommended question` branch must sit before line 538, else the old branch wins |
| Renderer view tests use `renderToStaticMarkup` | `tests/chatCopyButton.test.ts:1-16` | T8-T10 render `QuestionCard` the same way |

## Behaviour

1. **Recognising a recommended option** (`isRecommended(label)` in `answers.ts`): `label.trim().toLowerCase().endsWith('(recommended)')`. So
   `Vanilla (Recommended)`, `Vanilla (recommended)`, `Vanilla(Recommended)  ` count; `(Aanbevolen)` and `Recommended` without brackets do not (P5).
2. **The recommended answer** (`recommendedSelections(questions)` in `answers.ts`) returns `null` when:
   - `questions` is empty, or
   - any question has no recommended option (P1), or
   - a question with `multiSelect: false` has more than one recommended option (P8).
   Otherwise it returns `Selections` with, per question, `{ selected: <recommended labels in option order>, otherChosen: false, otherText: '' }`.
   For a multiSelect question that is every recommended option (P2).
3. **The button** (`QuestionCard`, pending branch, inside `.permission-actions`, before Submit) (P6, P7):
   - Text `All recommended`, `type="button"`, `className="btn"` (not primary).
   - `disabled` when `recommendedSelections(questions) === null`; then `title="Not every question has one recommended option"` (P9). When
     enabled it has no `title` attribute.
   - Click: `onAnswer(request.id, { kind: 'answer', updatedInput: buildAnswerInput(request.input, rec) })` with `rec` from rule 2. What waldo
     already ticked or typed in the card is ignored (P10). Nothing is filled into the card first; the card resolves as for Submit (P2).
4. Submit, the Other field, the summary branch and slice 59's skip behaviour do not change.
5. **Dev fake** (`devFakeSdk.ts`, a new branch placed before the `lower.includes('question')` branch at line 538): a prompt containing
   `recommended question` streams `I have two questions before I continue.`, then asks `AskUserQuestion` with:
   - `{ question: 'Which flavour should the fake pick?', header: 'Flavour', multiSelect: false, options: [{ label: 'Vanilla (Recommended)', description: 'Plain and safe' }, { label: 'Chocolate', description: 'Richer, a little riskier' }] }`
   - `{ question: 'Which toppings should the fake add?', header: 'Toppings', multiSelect: true, options: [{ label: 'Nuts (Recommended)', description: 'Crunch' }, { label: 'Sprinkles', description: 'Colour' }, { label: 'Sauce (Recommended)', description: 'Sweet' }] }`
   On an answer it replies `You picked **<flavour>** with **<toppings>**.` (the two `answers` values); on no answer `No answer, so I will skip it.`
   Add one line to the trigger list in the file's header comment: `contains "recommended question" -> asks two AskUserQuestion questions with (Recommended) options (slice 104)`.
   The existing `question` branch stays as it is (P11).

## Interfaces

```ts
// src/renderer/src/chat/answers.ts (additions)
export const NO_RECOMMENDED_TITLE = 'Not every question has one recommended option'
/** Slice 104: true when the label ends in "(Recommended)", any case, ignoring surrounding whitespace. */
export function isRecommended(label: string): boolean
/** Slice 104: the selections of the All recommended button, or null when it must be disabled. */
export function recommendedSelections(questions: QuestionDef[]): Selections | null
```

```tsx
// src/renderer/src/chat/QuestionCard.tsx, pending branch
const recommended = useMemo(() => recommendedSelections(questions), [questions])  // declare beside the other hook, before the early return
<button type="button" className="btn" disabled={recommended === null}
  title={recommended === null ? NO_RECOMMENDED_TITLE : undefined}
  onClick={() => { if (recommended) onAnswer(request.id, { kind: 'answer', updatedInput: buildAnswerInput(request.input, recommended) }) }}>
  All recommended
</button>
```

Hooks rule: the `useMemo` goes with the existing `useMemo`/`useState` at the top of `QuestionCard`, before the `if (answer !== null ...)` return.

## Decisions

Follows 540, 541 (the composer skip and the question card stay as they are) and 1130 (the Brain side panel is untouched).

| P | Choice | waldo's answer (2026-11-24) |
|---|---|---|
| P1 | A question in the card without a recommended option | The button is disabled |
| P2 | Fill first or send at once | Send at once, one click, same `buildAnswerInput` as Submit; multiSelect gets every recommended option |
| P3 | Where | Only in the chat's question card, not in the Agent Brain side panel (1130 stays) |
| P4 | Which providers | Every provider, purely on the label suffix, no provider check |
| P5 | What counts as recommended | Label ends in `(recommended)` after trim, any case; `(Aanbevolen)` does not count |
| P6 | Button text | `All recommended` |
| P7 | Place and style | Left of Submit, a plain `btn` (Submit stays primary) |
| P8 | A single-select question with two or more recommended options | The button is disabled |
| P9 | Tooltip | Only when disabled: `Not every question has one recommended option` |
| P10 | Own picks or Other text already in the card | Ignored; only the advice is sent |
| P11 | Smoke support | A new dev-fake trigger `recommended question`; the existing `question` branch stays |
| P12 | Parts | One part |

## Tests (Red first)

All in `tests/chatAllRecommended.test.ts` (Vitest, no Electron, no IPC).

- T1 `isRecommended`: `'A (Recommended)'`, `'A (recommended)'`, `'A(Recommended)  '` are true; `'A'`, `'A (Aanbevolen)'`, `'Recommended A'`, `'A Recommended'` are false.
- T2 `recommendedSelections([])` is `null`.
- T3 single select with options `['A (Recommended)', 'B']`: returns `{ [q]: { selected: ['A (Recommended)'], otherChosen: false, otherText: '' } }`.
- T4 multiSelect with options `['X (Recommended)', 'Y', 'Z (Recommended)']`: `selected` is `['X (Recommended)', 'Z (Recommended)']` (option order).
- T5 two questions, the second without a recommended option: `null`.
- T6 single select with two recommended options: `null`.
- T7 `buildAnswerInput(input, recommendedSelections(parseQuestions(input))!)` for the two-question input of Behaviour 5 gives `answers` `{ 'Which flavour should the fake pick?': 'Vanilla (Recommended)', 'Which toppings should the fake add?': 'Nuts (Recommended), Sauce (Recommended)' }`.
- T8 `renderToStaticMarkup(<QuestionCard request={<Behaviour 5 input>} answer={null} active readOnly={false} onAnswer={noop} />)`: contains a `<button type="button" class="btn">All recommended</button>` without `disabled` and without `title`, and it appears before `Submit` in the markup.
- T9 same with the fixture of `chat/fixtures.ts` (no suffix): the `All recommended` button has `disabled=""` and `title="Not every question has one recommended option"`.
- T10 a resolved card (`answer` = `{ kind: 'answer', updatedInput: { answers: {} } }`): the markup contains no `All recommended`.

**Mutation:** in `recommendedSelections`, drop the `multiSelect === false && count > 1` check (rule 2, third bullet). T6 must fail.

## Smoke

`CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh` (the home set on the launch command), the dev fake SDK, a `Test-Recommended` profile:

1. New session, send `please ask a recommended question`. The card shows Flavour and Toppings; left of the primary Submit is an enabled `All recommended`.
2. Tick `Chocolate` and type `x` in Other of Toppings, then click `All recommended`. The card resolves to `Flavour ... Vanilla (Recommended)` and
   `Toppings ... Nuts (Recommended), Sauce (Recommended)`; the fake replies `You picked **Vanilla (Recommended)** with **Nuts (Recommended), Sauce (Recommended)**.`
3. Send `please ask a question`. The Flavour card shows `All recommended` greyed out; hovering it shows `Not every question has one recommended option`. Answer `Vanilla` with Submit: the card reads `Vanilla` (regression of slice 59 step 3).
4. Send `please ask a question`, type `never mind` and send: the card reads `Skipped` (regression of decision 540).

Stop only the smoke's own pid.

### Manual steps for waldo

- M1 (not blocking): in a real Claude session, ask for an `AskUserQuestion` with recommended options and use `All recommended`.

## Files

- Owned: `tests/chatAllRecommended.test.ts`.
- Edits: `src/renderer/src/chat/answers.ts` (two functions, one constant), `src/renderer/src/chat/QuestionCard.tsx` (one hook, one button),
  `src/main/sessions/devFakeSdk.ts` (one branch before line 538, one header comment line).
- Shared: one row in `docs/slices/STATUS.md`, one row in `docs/slices/README.md`; on release, P1-P12 in `DECISIONS.md`.

## Done when

Tests T1-T10 green, mutation kills T6, `npm test`, `npm run typecheck`, `npm run build` pass, smoke steps 1-4 seen, `STATUS.md` row `done`,
`claunes-reviewer` returns LAND, then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
