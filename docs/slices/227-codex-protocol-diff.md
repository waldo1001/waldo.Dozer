---
slice: 227
title: Codex protocol diff and Codex and Copilot probes on a bump
parts: 227
depends: 224
owns.227: scripts/codex-protocol.mjs, scripts/lib/codexProtocol.mjs, tests/codexProtocol.test.ts, docs/codex-protocol/**
edits.227: .github/workflows/bump-gates.yml, tests/bumpGatesWorkflow.test.ts, docs/CODEX-FACTS.md
---

# Slice 227: Codex protocol diff and Codex and Copilot probes on a bump

`queued`. Depends on: 224 (owns `bump-gates.yml`). Decisions: 624, 969, 970, 2156, 2600-2619 (2602, 2605, 2614, 2615). Owns: see the frontmatter.

## Goal

On every Codex bump PR a check `bump-codex-protocol` regenerates the app-server protocol types from the new binary and compares them with a pin kept in
the repo. Empty diff: pass. Non-empty: fail, with the diff in the summary, and the PR goes to waldo (2605). Checks `bump-codex-probe` and
`bump-copilot-probe` run the no-login probes on the PR head (2614).
Out of scope: a Copilot protocol diff (no generator), merging (228).

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `codex app-server generate-ts --out <dir>` writes the protocol types of that exact version; 784 files on the probed version, 951 with `--experimental` | `docs/CODEX-FACTS.md:48,234`; `scripts/probe-codex.ts:500-514` | The generator exists and needs no login |
| No pin of the generated types is in the repo | `git ls-files \| grep -i protocol` (nothing) | This slice adds the pin under `docs/codex-protocol/` |
| Codex version is `PINNED_CODEX_VERSION` in `src/main/codex/binary.ts:8` (`0.178.0`); the bump rewrites it (970) | `src/main/codex/binary.ts:8`; `gh pr view 179 --json files` | The check reads old and new from there |
| The bump workflow runs the no-login probe on main's commit (it checks out main, then commits), so its result is no check of the PR head | `.github/workflows/agents-bump.yml` jobs `bump`, steps `Bump and commit`, `Probe (no login)` | The probes run again as PR checks (2614) |
| Codex runs only on a scratch `CODEX_HOME` accepted by `buildCodexEnv()`; never the real `~/.codex` | `CLAUDE.md` safety rules; decision 624 | The generator runs with a scratch `CODEX_HOME` and scratch `HOME` |

## Behaviour

1. `node scripts/codex-protocol.mjs generate --out <dir>`: runs the repo's Codex binary (the npm package of `PINNED_CODEX_VERSION`, as `probe-codex.ts`
   finds it) with `app-server generate-ts --out <dir>`, scratch `CODEX_HOME` and `HOME` under the temp dir, 120 s limit.
2. The pin `docs/codex-protocol/`: `VERSION` (the Codex version), `files.sha256` (one line per generated file: sha256 and relative path, sorted),
   and the generated files in scope (2615): start from every method and notification name used as a string literal in `src/main/codex/**` except
   `devFakeCodex.ts`, take the generated files that define their params, responses and notifications, and add every generated file those import, transitively.
   `scope.json` lists the names and the files. Only files in scope are compared; the hashes of the others are listed in `files.sha256` and ignored by `check`. `node scripts/codex-protocol.mjs pin` rewrites the pin from a fresh `generate`.
3. `node scripts/codex-protocol.mjs check`: generates into scratch, recomputes the scope and compares with the pin: same scoped file list and same hashes -> exit 0
   `codex-protocol: no change (<old> -> <new>)`; else exit 1 with `added`, `removed`, `changed` lists and a unified diff of the changed pinned files
   (at most 400 lines in `$GITHUB_STEP_SUMMARY`).
4. `bump-gates.yml` job `bump-codex-protocol`: `if: startsWith(github.head_ref, 'agents/codex-')` and same repo, `runs-on: macos-26`, `timeout-minutes: 20`,
   `npm ci`, `node scripts/codex-protocol.mjs check`.
5. After a non-empty diff waldo decides; resolving it includes `pin` on the bump branch (a commit by waldo, not by the App or the operator).
6. One line in `docs/CODEX-FACTS.md`: the pin, its scope and the check.
7. `bump-gates.yml` job `bump-codex-probe` (`agents/codex-`, same repo, `macos-26`, 20 min): bundles and runs `scripts/probe-codex.ts` default mode exactly as
   the step `Probe (no login)` of `agents-bump.yml` does, scratch folder only. Job `bump-copilot-probe` (`agents/copilot-`): the same with `scripts/probe-copilot.ts`. Each passes on exit 0.

## Interfaces

```
node scripts/codex-protocol.mjs generate --out <dir>    # exit 0, 2 binary missing or generator failed
node scripts/codex-protocol.mjs pin                       # rewrites docs/codex-protocol/
node scripts/codex-protocol.mjs check                     # exit 0 no change, 1 change, 2 could not generate
```

## Decisions

Followed: 624, 969, 2605, 2614, 2615.

P1: `scripts/lib/codexProtocol.d.mts` is added beside the owned library: typecheck needs it, as for the other `scripts/lib` files.
P2: the pinned files lie directly under `docs/codex-protocol/`, mirroring the generated tree.
P3: a response type is found by name (`XParams` -> `XResponse`, beside the params file); `account/logout` and `config/mcpServer/reload` have no params and are listed
by hand. A request without a findable response makes `check` and `pin` exit 2.
P4: `check` also fails when a pinned method name is gone from the new protocol (`methods gone`).
P5: the script loads the real `buildCodexEnv()` from `src/` through a Node resolve hook, without a build step.
P6: `generate` exits 2 when the installed Codex package is not `PINNED_CODEX_VERSION`.
P7: scope widened to src/main/sessions/codex (waldo, 2026-12-23, amends 2615). `src/main/codex/**` holds only the account and initialize calls; the
thread, turn, item and approval protocol is used in `src/main/sessions/codex/**`. `--experimental` is not added, so `thread/backgroundTerminals/*` stays uncovered.
Also in scope: src/main/archive/codexReplay.ts (thread/read), that file only (waldo, 2026-12-23).

## Tests (Red first)

- `tests/codexProtocol.test.ts`: `compareTrees` of two equal hash lists: no change; one changed hash: `changed` holds that path.
- `hashLines` sorts by path and formats `<sha256>  <path>`.
- `generate` with a fake binary (a temp script printing to `--out`) writes the files and passes a scratch `CODEX_HOME` (asserted from the fake's env dump).
- `check` with a pin of an older fake output: exit 1 and `changed` in stdout.
- `scopeOf` with a fake tree where `a.ts` imports `b.ts` and the method name maps to `a.ts`: both in scope, `c.ts` not.
- `tests/bumpGatesWorkflow.test.ts` (extended): jobs `bump-codex-protocol`, `bump-codex-probe` (`agents/codex-`) and `bump-copilot-probe` (`agents/copilot-`) exist on `macos-26` without `secrets.`.
- **Mutation:** `compareTrees` ignores removed files: a test with one removed file fails (add it). Restore.

## Smoke

`node scripts/codex-protocol.mjs pin` then `check` on main: exit 0 `no change`. Scratch `CODEX_HOME` only; never `~/.codex`.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter. Edits: the job in `bump-gates.yml` and its test, one line of CODEX-FACTS.

## Done when

README rules, `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
