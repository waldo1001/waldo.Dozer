---
slice: 236
title: Proposal: the Codex protocol check on every PR that touches Codex code
owns.236: tests/codexProtocolPrGate.test.ts
edits.236: .github/workflows/bump-gates.yml, .claude/skills/dev-loop/SKILL.md, .claude/skills/dozer-slice/SKILL.md
---

# Slice 236: the Codex protocol check on every PR that touches Codex code (proposal; widens 2605, 2615)

**Proposal: waldo decides P1 and P2 before anything is built.** The STATUS row is `proposal`, which `/dev-loop` never starts.

Queued. Depends on: 227 (done); best after 241 (the check also compares the pinned text). Decisions: 2156, 2605, 2614, 2615, 2623, 2636.

## Goal

`node scripts/codex-protocol.mjs check` runs only on a Codex bump PR (`agents/codex-*`). The scope of the pin is computed from the method names the app
uses (`src/main/codex/**`, `src/main/sessions/codex/**`, `src/main/archive/codexReplay.ts`, decision 2636). A normal PR that starts using a new method,
or that edits the pin, changes what the check compares, and nobody sees it until the next Codex bump turns red for a reason that is not the bump.
After this slice such a PR shows the result itself. Out of scope: the content of the pin, Copilot.

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| `bump-codex-protocol` runs only when the head branch starts with `agents/codex-` | `.github/workflows/bump-gates.yml:64-78` (`if: startsWith(github.head_ref, 'agents/codex-')`) | A Codex code PR never runs it. |
| The workflow runs on every `pull_request` to main, on hosted `macos-26`, read-only, no secret | `.github/workflows/bump-gates.yml:10-19`; decision 2623 | A new job there runs PR code safely, as the bump gates already do (2156). |
| The scope comes from literals in three source paths | `scripts/codex-protocol.mjs:49` (`SOURCE_DIRS`, `SOURCE_FILES`), decision 2636 | Editing those files can change the compared set. |
| `check` exits 0 no change, 1 changed, 2 could not generate | `scripts/codex-protocol.mjs:5-7`, `scripts/lib/codexProtocol.mjs:176-196` | The job's result maps directly. |
| `check` needs the installed Codex package of the pin version (`npm ci`) | `scripts/codex-protocol.mjs:33-41` | The job needs `npm ci` like the bump job. |
| The only required check on main is `ci-mac` | ruleset 29719454 (`gh api`) | A new job only reports unless waldo makes it required. |

## P1 (open, waldo decides): where does the check run?

| Option | What happens | Cost |
|---|---|---|
| **A. A job `codex-protocol` in `bump-gates.yml` (Recommended)** | On every same-repo PR to main that is not `agents/*`: a first step lists the PR's files (`git diff --name-only <base>...<head>`, checkout with `fetch-depth: 0`) and the job runs `npm ci` and `check` only when one is under `src/main/codex/`, `src/main/sessions/codex/`, `src/main/archive/codexReplay.ts`, `docs/codex-protocol/` or `scripts/lib/codexProtocol.mjs`; otherwise it ends green with `codex-protocol: no Codex file changed`. | About 3-5 min of hosted macOS on such PRs only; no third-party paths action. |
| B. A step in `ci-mac` (`ci.yml`) | Every PR runs it inside the required check. | Runs the real Codex binary on the self-hosted Mac Mini (decision 2247 keeps PR code of that kind on hosted runners); every PR pays for it. |
| C. In `npm test` | A test runs `check`. | Every local `npm test` runs the Codex binary; slow and needs the package everywhere (Windows CI has no darwin Codex). |

## P2 (open, waldo decides): report or block?

| Option | What happens | Cost |
|---|---|---|
| **A. Report, and the dev loop waits for it (Recommended)** | Not a required check. The `dev-loop` and `dozer-slice` landing step treats a red `codex-protocol` like a red `ci-mac`: the coder runs `pin` in its worktree, commits the pin, and the reviewer reads the pin diff. | Collaborator PRs that ignore it can still land; waldo sees it on the PR. |
| B. Required | waldo adds `codex-protocol` to ruleset 29719454. | Every PR waits for the job, also those that skip it in its first step (a few seconds then). |

## Behaviour (P1 A, P2 A, to be confirmed)

1. `.github/workflows/bump-gates.yml`, new job `codex-protocol`: `if: github.event.pull_request.head.repo.full_name == github.repository && !startsWith(github.head_ref, 'agents/')`,
   `runs-on: macos-26`, `timeout-minutes: 20`, the same pinned `actions/checkout` and `actions/setup-node` as `bump-codex-protocol` (`persist-credentials: false`, `fetch-depth: 0`).
2. Step `files`: `git diff --name-only ${{ github.event.pull_request.base.sha }}...${{ github.event.pull_request.head.sha }}`; a match of the five paths of P1 A sets `run=true`.
3. `run=true`: `npm ci`, then `node scripts/codex-protocol.mjs check`. Else one line `codex-protocol: no Codex file changed` and success.
4. `.claude/skills/dev-loop/SKILL.md` and `.claude/skills/dozer-slice/SKILL.md`: a red `codex-protocol` means `node scripts/codex-protocol.mjs pin` in the worktree and a commit `Codex protocol pin for <slice>`.

## Decisions

Follows 2156, 2605, 2615, 2623, 2636. P1 and P2 above are open.

## Tests (P1 A)

- `tests/codexProtocolPrGate.test.ts`: parses `.github/workflows/bump-gates.yml` (the `yaml` dev dependency, as `tests/bumpMergeWorkflow.test.ts` does), asserts a job `codex-protocol` with `runs-on: macos-26`, the `if` of rule 1 and the five paths of P1 A in its `files` step.
- same file: asserts no step of that job has `env` with `secrets.` and the job has no `permissions` beyond the workflow's `contents: read`.
- Mutation: drop `src/main/sessions/codex/` from the path list; the first test fails.

## Smoke

None locally; manual step for waldo: the first PR that touches `src/main/codex/` shows `codex-protocol`.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/codexProtocolPrGate.test.ts`; edits `.github/workflows/bump-gates.yml` (one job), `.claude/skills/dev-loop/SKILL.md` and `.claude/skills/dozer-slice/SKILL.md` (one sentence each).

## Done when

waldo has answered P1 and P2; the README rules, the STATUS row, `dozer-reviewer` LAND, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path.
- [x] Every behaviour has the literal strings it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer. **P1 and P2 are open: this is a proposal.**
- [x] Nothing needs SDK or CLI behaviour.
- [x] The smoke section touches nothing real.
