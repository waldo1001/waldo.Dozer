---
slice: 87
title: Bump PR polish: old CLI version and a quiet tripwire
parts: 87
depends: 86
owns.87: tests/bumpAgentsScript.test.ts, tests/agentsBumpWorkflow.test.ts
edits.87: scripts/bump-agents.mjs, .github/workflows/agents-bump.yml, docs/ci-runner.md
---

# Slice 87: Bump PR polish: old CLI version and a quiet tripwire

`queued`, released by waldo 2026-11-18. Depends on: 86 (done). Decisions: 965-987 (slice 86); 988-992 (P1-P5 below; P<n> is decision 987 + n). Owns: see the frontmatter (the two test files are
slice 86's; this slice is their only open editor).

## Goal

Two cosmetic defects found in waldo's M1 of slice 86 (dry run 44282889376, real run 44283609741, PR #2). After this slice a Claude
bump PR shows the real old CLI version (`bundled CLI: 2.1.318 -> 2.1.327`, not `unknown -> ...`), and the expected tripwire failure
no longer shows as red annotations and a Vitest report on the run page; one summary line says what happened. Out of scope: PR #2's
existing body (fixed by hand, P4), the tripwire itself (decision 980 stays), the composite action and ci.yml.

## Verified against the code (2026-11-18, 5a99c45)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The old CLI is read from `<root>/node_modules/@anthropic-ai/claude-agent-sdk/package.json`, `unknown` when missing | `scripts/bump-agents.mjs:166-168` | replaced by an npm lookup (P1) |
| In the bump job, `Bump and commit` runs before the composite's `npm ci`, so `node_modules` does not exist yet | `.github/workflows/agents-bump.yml` step order; PR #2 body `bundled CLI: unknown -> 2.1.327` | why it says `unknown` |
| `npm view @anthropic-ai/claude-agent-sdk@0.3.327 claudeCodeVersion` prints `2.1.327`; the same field exists per version | command (slice 86 facts table) | the old version is `claudeCodeVersion` of the pinned version |
| `npmView(root, args)` returns `''` when npm fails and forwards npm's stderr; `stableField(root, spec, field)` refuses a non-stable value | `scripts/bump-agents.mjs:86`, `:133` | the old-CLI lookup uses `npmView`, never `stableField` (it must not refuse, P1) |
| The 86a test seeds an installed SDK `package.json` as the source of the old CLI | `tests/bumpAgentsScript.test.ts:77`, assertions `:208`, `:215` | the seed goes; the fake npm data gets `0.3.318` with `claudeCodeVersion` `2.1.318` |
| Vitest's default reporters are `[default, ...(GITHUB_ACTIONS === "true" ? ["github-actions"] : [])]` | `node_modules/vitest/dist/chunks/defaults.B1FCaFfh.js:67` | the `github-actions` reporter writes the annotations and the "Vitest Test Report" summary |
| `--reporter=default` on the CLI drops it: with `GITHUB_ACTIONS=true` and a scratch `GITHUB_STEP_SUMMARY`, `npm test -- tests/version.test.ts` wrote 128 bytes of summary, with `--reporter=default` 0 bytes | command run by the spec session | P2 |
| Tripwire step today: `id: tripwire`, `continue-on-error: true`, `if: ${{ !cancelled() && steps.bump.outcome == 'success' && matrix.provider == 'claude' }}`, `run: npm test -- tests/argvSecrets.test.ts`; the open step passes `TRIPWIRE_OUTCOME: ${{ steps.tripwire.outcome }}` to `--tripwire` | `.github/workflows/agents-bump.yml:105-109,153,157`; `tests/agentsBumpWorkflow.test.ts:108-113` | the step and its test change |
| `agents-pr.mjs` maps an outcome `success` to pass, `failure` to fail, anything else (`skipped`, `cancelled`, empty) to not run, and drafts a claude PR unless it is `success` | `scripts/agents-pr.mjs` (decision 985) | it needs no change: the new output uses the same words |
| A step that exits non-zero gets GitHub's "Process completed with exit code 1" annotation, also with `continue-on-error` | run 44282889376 annotations | the step must exit 0 (P2) |

## Behaviour

1. **Old CLI version** (`scripts/bump-agents.mjs`, the claude branch of `bump`): `oldCli = npmView(root, ['view', `${SDK_PACKAGE}@${pinned}`, 'claudeCodeVersion'])`,
   trimmed; when it is not `^\d+\.\d+\.\d+$` (empty included) it is `unknown`. It never refuses and never reads `node_modules`. The
   `existsSync`/`readFileSync` lines for it go (keep the imports only if something else uses them). `newCli` is unchanged.
2. **Tripwire step** (`.github/workflows/agents-bump.yml`): same `name`, `id: tripwire` and `if:`; no `continue-on-error`; `run:`
   ```
   if npm test -- tests/argvSecrets.test.ts --reporter=default; then
     echo "result=success" >> "$GITHUB_OUTPUT"
     echo "Tripwire argvSecrets passed." >> "$GITHUB_STEP_SUMMARY"
   else
     echo "result=failure" >> "$GITHUB_OUTPUT"
     echo "Tripwire argvSecrets failed as expected on a Claude bump: update tests/argvSecrets.test.ts (decision 980)." >> "$GITHUB_STEP_SUMMARY"
   fi
   ```
   The step always exits 0. The comment above it says why (slice 87, P2: an expected failure must not look like an alarm).
3. **Open step:** `TRIPWIRE_OUTCOME: ${{ steps.tripwire.outputs.result || 'skipped' }}`. Codex and copilot get `skipped` (the step does
   not run), which `agents-pr.mjs` ignores for them, as today.
4. `docs/ci-runner.md`, section "Agent bumps": one sentence that the tripwire result is in the PR body and as one line in the job
   summary, and that a failed tripwire shows no red on the run page.

## Interfaces

No new interface. `scripts/agents-pr.mjs` is unchanged.

## Decisions

Followed: 980 (tripwire stays), 985 (tripwire as its own row), 986 (`!cancelled()`), 965-987.

Asked of waldo on 2026-11-18 (P<n> is decision 987 + n):

- P1 Old CLI version: `npm view <sdk>@<pinned> claudeCodeVersion`; a failed or non-stable answer prints `unknown`, never a refusal.
- P2 Both annotations go: the tripwire step runs Vitest with `--reporter=default`, always exits 0 and reports its result as a step
  output that the open step passes to `agents-pr.mjs`.
- P3 Job summary: one line, pass or fail (the two texts of B2).
- P4 PR #2's existing body is corrected by hand (`gh pr edit`) by the session, outside this slice.
- P5 One part.

## Tests (Red first)

`tests/bumpAgentsScript.test.ts`:
- Remove the installed-SDK seed (`:77`); fake npm data gets `@anthropic-ai/claude-agent-sdk` version `0.3.318` with `claudeCodeVersion`
  `2.1.318`. The existing `bump claude --json` test (`extra` `2.1.318 -> 2.1.327`, `:208`) and the text test (`:215`) stay as they are
  and must be red before the fix (they get `unknown` without the seed).
- New: `bump claude --json` with no `0.3.318` entry in the fake npm data -> exit 0, `extra.from` `unknown`, the install still runs.
- New: `bump claude` with a seeded `node_modules/@anthropic-ai/claude-agent-sdk/package.json` saying `claudeCodeVersion` `9.9.9` and
  npm data `2.1.318` -> `extra.from` `2.1.318` (node_modules is not read).

`tests/agentsBumpWorkflow.test.ts`:
- Replace the tripwire regex of the D2 test (`:110`): `id: tripwire` followed directly by the unchanged `if:` line, no `continue-on-error`
  in the tripwire step.
- New: the tripwire `run` contains `--reporter=default`, `result=success`, `result=failure`, both summary texts of B2 and `$GITHUB_STEP_SUMMARY`.
- Change `:113`: `TRIPWIRE_OUTCOME: ${{ steps.tripwire.outputs.result || 'skipped' }}`.

Mutation: drop `--reporter=default` from the tripwire run; the new reporter test must fail.

## Smoke

No app launch (no app code). The coder runs locally, from the worktree root:
- `GITHUB_ACTIONS=true GITHUB_STEP_SUMMARY=$(mktemp) npm test -- tests/version.test.ts --reporter=default` writes 0 bytes to the summary
  file (repeat of the spec's fact).
- In a scratch clone (`git clone . "$(mktemp -d)/c"`, never the worktree, with no `node_modules`): `node scripts/bump-agents.mjs bump claude --json`
  prints `"from":"2.1.318"` in `extra`; then delete the clone.

## Manual steps for waldo

- M1 (after landing, optional): the next Claude bump PR shows `bundled CLI: 2.1.318 -> ...` style values and its run page has no red
  annotation; it can be checked with `gh workflow run agents-bump.yml -f dry_run=true` once a Claude version is behind again.

## Files

87 edits `scripts/bump-agents.mjs` (B1 only), `.github/workflows/agents-bump.yml` (B2, B3 only), `tests/bumpAgentsScript.test.ts`,
`tests/agentsBumpWorkflow.test.ts`, `docs/ci-runner.md` (one sentence). Shared: `STATUS.md` row 87, the README row.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the tests above are green and the mutation was seen red; `STATUS.md` updated;
`claunes-reviewer` returns LAND; landed on main with `Slice 87` in the commit title.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
