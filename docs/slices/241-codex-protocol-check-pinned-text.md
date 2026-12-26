---
slice: 241
title: codex-protocol check compares the pinned text, not only the hashes
owns.241: tests/codexProtocolPinnedText.test.ts
edits.241: scripts/lib/codexProtocol.mjs
---

# Slice 241: codex-protocol check compares the pinned text, not only the hashes

Queued. Depends on: 227 (done). Decisions: 2605, 2615, 2636, 2668-2669. Lessons of 24 Dec 2026, written by Neo's spec session.

## Goal

`node scripts/codex-protocol.mjs check` compares the generated hashes with `docs/codex-protocol/files.sha256` only. The pinned `.ts` files beside it are
never read by `check`: they can be edited, or left stale by a hand edit of `files.sha256`, and the gate stays green. After this slice `check` also
proves that each pinned `.ts` file is the text its hash says and the text the binary generates now, so the files a reviewer reads in the pin are
the files the gate compared. Out of scope: the scope rules (2615, 2636), where the check runs (slice 236).

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| `check` compares `only(pinnedHashes, pinned.files)` with `only(now.hashes, now.scope.files)` | `scripts/lib/codexProtocol.mjs:150-156` | The pinned `.ts` text is not an input. |
| `diffOf` reads the pinned `.ts` only to print a diff of files whose hash changed | `scripts/lib/codexProtocol.mjs:141-147` | A stale `.ts` with a right hash never shows. |
| `pin` writes the in-scope `.ts` files, `VERSION`, `files.sha256` (all generated files) and `scope.json` | `scripts/lib/codexProtocol.mjs:127-139` | The in-scope files exist in the pin; the others only as hashes. |
| `hashTree` is `sha256` of the file text | `scripts/lib/codexProtocol.mjs:93-95` | The same function proves text against hash. |
| Exit codes: 0 no change, 1 change, 2 could not generate | `scripts/codex-protocol.mjs:5-7`, `scripts/lib/codexProtocol.mjs:176` | A broken pin is a change (1), not a failure to generate. |
| `runCli` takes all paths through `deps` | `scripts/lib/codexProtocol.mjs:176-196` | Tests drive it with a temp pin and a fake binary as `tests/codexProtocol.test.ts` does. |

## Behaviour

1. `scripts/lib/codexProtocol.mjs`, new pure function `pinnedTextProblems({ files, pinnedTexts, pinnedHashes, generatedTexts })`: for each path of `files` (the pinned `scope.json` files), in sorted order, one entry per problem:
   - the pinned file is missing: `<path>: missing in the pin`;
   - `sha256(pinnedText) !== pinnedHashes[path]`: `<path>: pinned text does not match files.sha256`;
   - the path is also in the new scope and `pinnedText !== generatedTexts[path]`: `<path>: pinned text differs from the generated text`.
2. `check` reads each pinned scope file (`readFileSync(join(pinDir, path), 'utf8')`, a missing file gives `undefined`), calls `pinnedTextProblems`, and treats a non-empty list as a change: the head line stays `codex-protocol: the protocol changed (<old> -> <new>)` and a list `pinned text:` with one indented line per problem is added to the log lines and to the step summary, before the diff.
3. A path in both "changed" (hash differs) and "pinned text differs" is listed in both; `diffOf` is unchanged.
4. No change in `pin`: a fresh `pin` writes texts and hashes that pass rule 1.

## Interfaces

```js
export function pinnedTextProblems(input: { files: string[], pinnedTexts: Record<string, string | undefined>, pinnedHashes: Record<string, string>, generatedTexts: Record<string, string> }): string[]
```

## Decisions

Follows 2605, 2615, 2636. Recommended by Neo's spec session, accepted as written by waldo, 2026-12-25:

- **P1** (decision 2668) A pin problem is exit 1 (a change for waldo), not exit 2: it is a fact about the repo, not a failure of the generator.
- **P2** (decision 2669) Only the in-scope files are text-checked; the other generated files have only hashes in the pin (2615) and stay hash-only.

## Tests (Red first)

`tests/codexProtocolPinnedText.test.ts`:
- `pinnedTextProblems` with one file whose text, hash and generated text agree: `[]`.
- the pinned text edited, hash unchanged: `['<path>: pinned text does not match files.sha256', '<path>: pinned text differs from the generated text']`.
- the pinned text and its hash both edited consistently, generated text the old one: `['<path>: pinned text differs from the generated text']`.
- the pinned file deleted: `['<path>: missing in the pin']`.
- `runCli(['check'], deps)` with a temp pin made by `runCli(['pin'], deps)` and the fake binary of `tests/codexProtocol.test.ts`, then one pinned `.ts` edited by hand (hash untouched): returns 1 and the log holds `pinned text:` and `pinned text does not match files.sha256`.
- the same without the hand edit: returns 0.
- Mutation: skip the hash comparison in `pinnedTextProblems`; the second and the fifth test fail.

## Smoke

`npm ci` in the worktree, then `node scripts/codex-protocol.mjs check`: prints `codex-protocol: no change (<v> -> <v>)` with `<v>` the pinned version (0.180.0 since #179), exit 0. Uses scratch `HOME` and `CODEX_HOME` only (the script's own `buildCodexEnv`), never `~/.codex`.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/codexProtocolPinnedText.test.ts`; edits `scripts/lib/codexProtocol.mjs` (`check`, the new function).

P3 (coder, accepted in review): `scripts/lib/codexProtocol.d.mts` also gets the declaration line of `pinnedTextProblems`: typecheck needs it, as in slice 227 (its P1).

## Done when

README rules, the STATUS row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings and exit codes it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer.
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
