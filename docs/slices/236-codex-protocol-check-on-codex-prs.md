---
slice: 236
title: The Codex protocol check on every PR that touches Codex code
depends: 227, 241
owns.236: tests/codexProtocolPrGate.test.ts
edits.236: .github/workflows/bump-gates.yml, .claude/skills/dev-loop/SKILL.md, .claude/skills/dozer-slice/SKILL.md
---

# Slice 236: the Codex protocol check on every PR that touches Codex code (widens 2605, 2615)

Queued. Depends on: 227 (done), 241 (the check also compares the pinned text). Decisions: 2156, 2605, 2614, 2615, 2623, 2636, 2654, 2655. Written by Neo's
spec session on 2026-12-24; answered by waldo on 2026-12-25.

## Goal

`node scripts/codex-protocol.mjs check` runs only on a Codex bump PR (`agents/codex-*`). The scope of the pin is computed from the method names the app
uses (`src/main/codex/**`, `src/main/sessions/codex/**`, `src/main/archive/codexReplay.ts`, decision 2636). A normal PR that starts using a new method,
or that edits the pin, changes what the check compares, and nobody sees it until the next Codex bump turns red for a reason that is not the bump.
After this slice such a PR shows the result itself. Out of scope: the content of the pin, Copilot, a required check.

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| `bump-codex-protocol` runs only when the head branch starts with `agents/codex-` | `.github/workflows/bump-gates.yml:64-78` (`if: startsWith(github.head_ref, 'agents/codex-')`) | A Codex code PR never runs it. |
| The workflow runs on every `pull_request` to main, on hosted `macos-26`, read-only, no secret | `.github/workflows/bump-gates.yml:10-19`; decision 2623 | A new job there runs PR code safely, as the bump gates already do (2156). |
| The scope comes from literals in three source paths | `scripts/codex-protocol.mjs:49` (`SOURCE_DIRS`, `SOURCE_FILES`), decision 2636 | Editing those files can change the compared set. |
| `check` exits 0 no change, 1 changed, 2 could not generate | `scripts/codex-protocol.mjs:5-7`, `scripts/lib/codexProtocol.mjs:176-196` | The job's result maps directly. |
| `check` needs the installed Codex package of the pin version (`npm ci`) | `scripts/codex-protocol.mjs:33-41` | The job needs `npm ci` like the bump job. |
| The only required check on main is `ci-mac` | ruleset 29719454 (`gh api`) | A new job only reports unless waldo makes it required. |
| The `yaml` package is not a dependency; the workflow tests read the text and cut a job out of it | `tests/bumpGatesWorkflow.test.ts` (`job`), `tests/bumpMergeWorkflow.test.ts:5` | The new test does the same. |
| A landing waits only for the `CI` entry of `gh pr checks` | `.claude/skills/dozer-slice/SKILL.md` step 7.4, `.claude/skills/dev-loop/SKILL.md` (row `reviewer LAND`) | P2 A adds `codex-protocol` to that wait, only for a PR that touches one of the five paths. |

## Behaviour

1. `.github/workflows/bump-gates.yml`, new job `codex-protocol`: `if: "!startsWith(github.head_ref, 'agents/') && github.event.pull_request.head.repo.full_name == github.repository"`,
   `runs-on: macos-26`, `timeout-minutes: 20`, the same pinned `actions/checkout` and `actions/setup-node` as `bump-codex-protocol`, checkout with
   `ref: ${{ github.event.pull_request.head.sha }}`, `fetch-depth: 0`, `persist-credentials: false`. The header comment of the file gets one line for it.
2. First step after the checkout, `id: files`, with `env` `BASE: ${{ github.event.pull_request.base.sha }}` and `HEAD: ${{ github.event.pull_request.head.sha }}` (no expression inside the script):
   `git diff --name-only --no-renames "$BASE...$HEAD"`; a line that matches
   `^(src/main/codex/|src/main/sessions/codex/|src/main/archive/codexReplay\.ts$|docs/codex-protocol/|scripts/lib/codexProtocol\.mjs$)` writes `run=true` to `$GITHUB_OUTPUT`;
   none prints `codex-protocol: no Codex file changed`. A failing `git diff` fails the step.
3. The steps `actions/setup-node`, `npm ci` and `node scripts/codex-protocol.mjs check` carry `if: steps.files.outputs.run == 'true'`. Without it the job ends green after step 2.
4. `.claude/skills/dozer-slice/SKILL.md` step 7.4: when the PR changes one of the five paths of rule 2, the entry named `codex-protocol` of
   `gh pr checks <n> --json name,bucket` must be `pass` too. `fail`: read the job's log. `codex-protocol: the protocol changed`: run `node scripts/codex-protocol.mjs pin` in
   the worktree, commit only `docs/codex-protocol/` as `Codex protocol pin for <slice>`, push the branch and stop for review of that diff. Any other failure:
   report `landing failed: codex-protocol on PR <url>` and stop.
5. `.claude/skills/dev-loop/SKILL.md`, row `reviewer LAND`: a red `codex-protocol` is treated like a red `CI`: the coder pins (dozer-slice step 7.4), and
   `dozer-reviewer` reads the pin diff before the part lands.

## Decisions

Follows 2156, 2605, 2615, 2623, 2636. Answered by waldo, 2026-12-25 ("all recommended"):

- **P1** (decision 2654) A job `codex-protocol` in `bump-gates.yml` on hosted `macos-26`, for every same-repo PR that is not `agents/*`, that runs the check only when
  one of the five paths changed. Rejected: a step in `ci-mac` (the real Codex binary on the Mac Mini, and every PR pays); a test in `npm test` (every
  local run needs the binary, Windows has none).
- **P2** (decision 2655) It reports and is not a required check; the dev loop waits for it and pins again on red. Rejected: a required check in ruleset 29719454
  (every PR waits for the job).

## Tests (Red first)

- `tests/codexProtocolPrGate.test.ts`: reads `.github/workflows/bump-gates.yml` as text and cuts out the job (the `job` helper of `tests/bumpGatesWorkflow.test.ts`), asserts `runs-on: macos-26`, the `if` of rule 1, `fetch-depth: 0`, `persist-credentials: false` and the five paths of rule 2 in its `files` step.
- same file: asserts that `npm ci` and `node scripts/codex-protocol.mjs check` stand under `if: steps.files.outputs.run == 'true'`.
- same file: asserts the job holds no `secrets.`, no `permissions:` of its own and no `${{` inside a `run:` script.
- same file: takes the pattern of rule 2 from the YAML and tests it: `src/main/sessions/codex/runner.ts`, `src/main/archive/codexReplay.ts` and `docs/codex-protocol/VERSION` match, `src/main/copilot/runtime.ts` and `src/main/archive/codexReplay.tsx` do not.
- same file: the dozer-slice and dev-loop skills hold `codex-protocol`, the first also `node scripts/codex-protocol.mjs pin`.
- `tests/bumpGatesWorkflow.test.ts` passes unchanged.
- Mutation: drop `src/main/sessions/codex/` from the pattern; the first and the fourth test fail.

## Smoke

None locally: the job runs on the slice's own PR, which changes none of the five paths, so it must end green with `codex-protocol: no Codex file changed`.
Manual step for waldo: the first PR that touches `src/main/codex/` runs the check.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/codexProtocolPrGate.test.ts`; edits `.github/workflows/bump-gates.yml` (one job), `.claude/skills/dozer-slice/SKILL.md` (step 7.4) and `.claude/skills/dev-loop/SKILL.md` (one sentence).

## Done when

README rules, the STATUS row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path.
- [x] Every behaviour has the literal strings it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer.
- [x] Nothing needs SDK or CLI behaviour.
- [x] The smoke section touches nothing real.
