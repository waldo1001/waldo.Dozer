---
slice: 224
title: Claude probes in CI on the old and the new SDK
parts: 224
depends: 223
owns.224: .github/workflows/bump-gates.yml, scripts/bump-probes.mjs, scripts/lib/bumpProbes.mjs, tests/bumpProbes.test.ts, tests/bumpGatesWorkflow.test.ts
edits.224: docs/SDK-FACTS.md
---

# Slice 224: Claude probes in CI on the old and the new SDK

`queued`. Depends on: 223. Decisions: 80, 114, 969, 985, 2156, 2227-2234, 2299-2308, 2600-2613 (2602, 2603). Owns: see the frontmatter.

## Goal

On every Claude bump PR, a check `bump-probes` runs the six no-login Claude probes on the old SDK (the version on main) and on the new one (the
PR head) and passes only when their results are equal. This replaces the manual live check (2603) as far as probes go.
Out of scope: the mock turn (225), the re-read (226), merging (228).

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The six probes exist: `probe-argv-secrets.ts`, `probe-sdk-delivery.ts`, `probe-auto-unchecked.ts`, `probe-bash-permissions.ts`, `probe-local-compact.ts`, `probe-models.ts` | `ls scripts` | Reused unchanged |
| The bump job already bundles `probe-argv-secrets.ts` with rolldown, `--external @anthropic-ai/claude-agent-sdk` | `.github/workflows/agents-bump.yml` step `Probe (no login)` | Same bundling; the external import resolves against the SDK of the folder the bundle sits in |
| Slice 206a ran the probes against a scratch install by writing the bundle into that install (header of `scripts/probe-sdk-delivery.ts`) | `docs/slices/206-claude-sdk-0355.md` rule 3, 5 | The old SDK is a scratch `npm install --save-exact @anthropic-ai/claude-agent-sdk@<main's version>` |
| `probe-model-mock.ts` binds only 127.0.0.1 | `scripts/probe-model-mock.ts:4` | `probe-bash-permissions` and `probe-local-compact` stay offline |
| Bump PR runs wait as `action_required` and the GitHub watch approves every waiting run of the head (`ci release pr-<n>`) | `scripts/github-watch.mjs:782-800` | The new workflow's runs are released the same way; no new approval path |
| PRs run on GitHub-hosted runners on the public repo | decision 2156; `ci.yml:73` (`macos-26`) | `bump-gates.yml` runs on `macos-26`, never on the Mac Mini |
| Slice 206a stop rule: a failure on the new SDK that the old one passes stops; a failure both have is recorded and does not stop | `docs/slices/206-claude-sdk-0355.md` rule 6 | Same comparison rule here |

## Behaviour

1. New workflow `.github/workflows/bump-gates.yml`, `on: pull_request` (branches `[main]`), `permissions: contents: read`, no secrets, no token in any step.
   Job `bump-probes`: `if: startsWith(github.head_ref, 'agents/claude-') && github.event.pull_request.head.repo.full_name == github.repository`,
   `runs-on: macos-26`, `timeout-minutes: 40`. Steps: checkout of the PR head, setup-node 24 (actions pinned by SHA like `ci.yml`), `npm ci`,
   then `node scripts/bump-probes.mjs run --base-ref origin/main --out "$RUNNER_TEMP/probes"`, then `node scripts/bump-probes.mjs compare "$RUNNER_TEMP/probes"`.
2. `scripts/bump-probes.mjs run`: reads the old SDK version from `git show <base-ref>:package.json`, installs it in `<out>/old` (scratch, `npm install --save-exact --no-audit --no-fund`),
   uses the repo's `node_modules` as `<out>/new`. For each side and each probe it bundles into that side's folder and runs it with a scratch `HOME`,
   `CLAUDE_CONFIG_DIR` and fixture under `<out>/<side>/scratch-<probe>`, the stub `security` first on `PATH` (decision 114), at most two probes at once,
   600 s per probe. `probe-local-compact` runs twice per side: `--check-formula` and `--check-formula --app-env`. Output: `<out>/<side>/<probe>.txt` and `.exit`.
3. Result of a probe (`scripts/lib/bumpProbes.mjs`, `resultOf(text, exit)`): the exit code plus every line matching `^(PASS|FAIL|RESULT) ` reduced to its verdict
   and id (the first token after the verdict), after `normalise()` drops versions (`\d+\.\d+\.\d+`), absolute paths, `127.0.0.1:<port>` and durations.
   For `probe-models` only the exit code and the set of `RESULT` keys count (a new model name is not a difference).
4. `compare`: for each probe, `new` must equal `old`. A FAIL present on both sides is recorded and does not fail. Exit 0 when equal, 1 with one line per
   difference: `bump-probes: <probe>: old <verdict id> new <verdict id>`, 2 when a probe did not run. The table goes to `$GITHUB_STEP_SUMMARY`.
5. Scratch paths must not overlap `~/.claude`, `~/.dozer`, `~/.claunes`, `~/.clauth` (the probes refuse it themselves; `run` refuses too, exit 2).
6. One line appended to `docs/SDK-FACTS.md` under the bump section: the check `bump-probes` and its comparison rule.

## Interfaces

```
node scripts/bump-probes.mjs run --base-ref <ref> --out <dir>     # exit 0 all ran, 2 a probe could not run
node scripts/bump-probes.mjs compare <dir>                          # exit 0 equal, 1 different, 2 missing
```
```ts
// scripts/lib/bumpProbes.mjs
export function normalise(line: string): string
export function resultOf(probe: string, text: string, exit: number): { exit: number; lines: string[] }
export function compareResults(old: Record<string, Result>, neu: Record<string, Result>): { equal: boolean; diffs: string[]; recorded: string[] }
```

## Decisions

Followed: 80, 114, 969, 2156, 2602, 2603. waldo's answers of 2026-12-23 (decisions 2622-2623):
- P1 (decision 2622) `probe-models` compares exit code and `RESULT` keys only, because a new SDK legitimately lists new models.
- P2 (decision 2623) The job runs on GitHub's hosted `macos-26`, never on the Mac Mini (no secret, PR code).

## Tests (Red first)

- `tests/bumpProbes.test.ts`: `normalise('PASS A-1 0.3.355 /tmp/x 127.0.0.1:5123 12ms')` equals `PASS A-1`.
- `compareResults` with an extra FAIL on new: `equal` false, diff `old PASS X new FAIL X`.
- `compareResults` with the same FAIL on both: `equal` true, `recorded` holds it.
- `resultOf('probe-models', ...)` with different model rows but the same RESULT keys: equal.
- `run` with a scratch path under a fake `HOME/.claude`: exit 2 (spawned with a temp `HOME`).
- `tests/bumpGatesWorkflow.test.ts`: `bump-gates.yml` has `pull_request`, job `bump-probes` with the `agents/claude-` and same-repo condition, `runs-on: macos-26`, no `secrets.` anywhere.
- **Mutation:** in `compareResults` treat a FAIL only on new as recorded: the second test fails. Restore.

## Smoke

`node scripts/bump-probes.mjs run --base-ref origin/main --out $(mktemp -d)` on a branch where `package.json` pins the same SDK: `compare` exits 0.
Scratch folders under the temp dir only, no login, the model mock on 127.0.0.1.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter. Edits: one line of `docs/SDK-FACTS.md`.

## Done when

README rules, `STATUS.md` row, the review by `dozer-reviewer`, then land. M1 by waldo: the next Claude bump PR shows `bump-probes` (released by the watch).

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
