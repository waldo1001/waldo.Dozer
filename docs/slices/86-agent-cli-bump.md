---
slice: 86
title: Agent CLI bump pipeline
parts: 86a, 86b
owns.86a: scripts/bump-agents.mjs, tests/bumpAgentsScript.test.ts, tests/fakes/fakeNpm.mjs
edits.86a: tests/codexBinary.test.ts, tests/copilotRuntime.test.ts, tests/copilotFake.test.ts, tests/fakes/fakeCopilot.ts, src/main/codex/binary.ts, src/main/copilot/runtime.ts
owns.86b: .github/actions/ci-checks/action.yml, .github/workflows/agents-bump.yml, scripts/agents-pr.mjs, tests/agentsPrScript.test.ts, tests/agentsBumpWorkflow.test.ts, tests/fakes/fakeGh.mjs
edits.86b: .github/workflows/ci.yml, tests/ciWorkflow.test.ts, docs/ci-runner.md
---

# Slice 86: Agent CLI bump pipeline

`queued`, released by waldo 2026-11-18. Depends on: nothing open (18a, 65, 69 are done). Decisions: 6, 80, 83, 85, 89, 98, 444, 445, 446, 494, 623, 648, 650, 705;
964-983 (P1-P20 below; P<n> is decision 963 + n). Owns: see the frontmatter.

## Goal

The three bundled agents (Claude Agent SDK with its `claude` CLI, the Codex binary, the Copilot SDK with its runtime) are pinned
(decisions 6, 623, 705) and have not moved since they were added: `@anthropic-ai/claude-agent-sdk` is 0.3.318 while npm has 0.3.327.
After this slice a weekly workflow on the Mac Mini runner finds newer stable versions, bumps one provider per branch, runs the full
CI checks and the no-login probe of that provider, and opens one PR per provider (draft when anything failed). waldo runs the live
checks on a test copy and merges; nothing reaches the app without his merge and a release, so decision 6 holds. `scripts/bump-agents.mjs`
also works by hand.

Out of scope: anything in the app (P8: no version display, no npm check from the app, no new network call); `release.yml` (P18);
an automatic release after a merge (P12); live probes in CI (no login or token on the runner, safety rules); `electron` and every other
dependency; Codex or Copilot alpha/preview/next tags (P9).

## Verified against the code (2026-11-18, f5159e1)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Pins: `@anthropic-ai/claude-agent-sdk` `0.3.318`, `@github/copilot-sdk` and `@github/copilot-sdk-darwin-arm64` `1.0.34`, `@openai/codex-darwin-arm64` `npm:@openai/codex@0.169.0-darwin-arm64` | `package.json:19-22` | the three providers and their package names |
| The Codex pin is an npm alias with a `-darwin-arm64` suffix; the lock holds it as `node_modules/@openai/codex-darwin-arm64` version `0.169.0-darwin-arm64` | `package-lock.json:15`, `node -e` over `package-lock.json` packages | the bump installs the alias form; pinned version = alias minus suffix |
| Claude SDK platform packages (`-darwin-arm64` and 7 more) are `optionalDependencies` of the SDK at the same version | `node_modules/@anthropic-ai/claude-agent-sdk/package.json:63-71` | `npm install` of the SDK moves them; no separate pin |
| `PINNED_CODEX_VERSION = '0.169.0'` | `src/main/codex/binary.ts:8` | rewritten by the codex bump (P7) |
| `PINNED_COPILOT_SDK_VERSION = '1.0.34'`, `PINNED_COPILOT_RUNTIME_VERSION = '1.0.112'` | `src/main/copilot/runtime.ts:8,10` | rewritten by the copilot bump (P7) |
| The runtime version is the SDK's `copilotCliVersion`; a test already asserts the constants equal the installed SDK | `tests/copilotRuntime.test.ts:27-36`; `npm view @github/copilot-sdk@latest copilotCliVersion` printed `1.0.112` | the bump reads `copilotCliVersion` of the new version |
| Literal pins in tests: `tests/codexBinary.test.ts:36`, `tests/copilotRuntime.test.ts:29-30`, `tests/copilotFake.test.ts:23` and `tests/fakes/fakeCopilot.ts:51` (`'1.0.112'`) | `grep -rn` for the version strings | 86a makes them read the constants |
| `tests/argvSecrets.test.ts:229-242` asserts SDK version `'0.3.318'` and five minified strings of `sdk.mjs` ("a bump must re-check docs/SDK-FACTS.md and src/main/setups/argv.ts") | file | kept as a tripwire (P17); every Claude bump PR is a draft until a person updates it |
| `2.1.318` in `tests/loginUrl.test.ts:5`, `tests/sessionsTranslate.test.ts:12`, `src/renderer/src/chat/fixtures.ts:49` and in comments are recorded samples of observed output, not pins | files | untouched |
| npm dist-tags today: claude-agent-sdk `latest` 0.3.327 (`next` 0.3.327); codex `darwin-arm64` = `0.170.0-darwin-arm64`, `latest` = `0.170.0`, plus `alpha*` and `release-*-alpha*` tags; copilot-sdk `latest` 1.0.34, `prerelease` `1.0.34-preview.0`, `unstable` `1.0.29-unstable...` | `npm view <pkg> dist-tags --json` | P9: `latest` for claude and copilot, `darwin-arm64` for codex, stable `X.Y.Z` only |
| `npm view @anthropic-ai/claude-agent-sdk@0.3.327 claudeCodeVersion` prints `2.1.327`; the CI bundle check already compares the bundled CLI with `claudeCodeVersion` | command; `.github/workflows/ci.yml:49-54` | the PR body shows the CLI version; no new bundle check needed |
| Repos: claude-agent-sdk `anthropics/claude-agent-sdk-typescript`, codex `openai/codex`, copilot-sdk `github/copilot-agent-runtime` | `npm view <pkg> repository.url` | changelog links (B4.4) use npm version pages plus these repos |
| Repo Actions settings: `default_workflow_permissions: read`, `can_approve_pull_request_reviews: false` (the "Allow GitHub Actions to create and approve pull requests" switch is off) | `gh api repos/waldo1001/waldo.Claunes.Agents/actions/permissions/workflow` | GITHUB_TOKEN cannot open a PR today; waldo flips it in M1 (P5) |
| ci.yml: `on: push main, pull_request, workflow_dispatch`, `concurrency ci-${{ github.ref }}`, `permissions: contents: read`, one job on `[self-hosted, claunes]`, steps npm ci, typecheck, test, build, package, bundle check, smoke | `.github/workflows/ci.yml:9-85` | these steps move into the composite action unchanged (P13) |
| Every `uses:` must be `@<40-hex sha> # v...`; `tests/ciWorkflow.test.ts` reads `ci.yml`, `release.yml`, `release.sh` text and asserts strings such as `build-app-copy.sh --adhoc`, `SMOKE_APP=`, `CLAUNES_FAKE_SDK=1`, `plutil -lint`, the banner and `Fake SDK` | `tests/ciWorkflow.test.ts:8-60`, decision 98 | the string checks must read ci.yml plus the action file; the new workflow is in the SHA check |
| Pins in use: `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`, `actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0` | `.github/workflows/ci.yml:27-28` | the new workflow uses the same two lines |
| Runner `macmini-claunes`, label `claunes`, runs as `waldo` in his GUI session under pm2; jobs queue while it is offline | `docs/ci-runner.md:8-10`, decisions 444-446 | one runner: the provider matrix runs one at a time |
| `probe-argv-secrets.ts` runs the real SDK and bundled `claude` on fixtures, no login; build `node_modules/.bin/rolldown scripts/probe-argv-secrets.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/argv-secrets.mjs`, run `node out/probe/argv-secrets.mjs <S>/fixture` from the repo root (corrected in 86b review, F1: a build under `/tmp` cannot resolve the external SDK); exits 1 on a failed check | `scripts/probe-argv-secrets.ts:2-22,33-36,212` | the claude probe step (P6) |
| `probe-codex.ts` default mode: no login, scratch HOME and CODEX_HOME; build `node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format cjs --file out/probe/codex.cjs`, run `node out/probe/codex.cjs "$S"`; exit 0 pass, 1 fail, 2 usage | `scripts/probe-codex.ts:5-7,67-70,858` | the codex probe step |
| `probe-copilot.ts` default mode: no login, no `security`; build adds `--no-codeSplitting`, file `out/probe/copilot.cjs`; exit via `exitCode()` | `scripts/probe-copilot.ts:6-8,950` | the copilot probe step |
| Probe scratch roots must be strictly inside `os.tmpdir()` or `/tmp`; `mktemp -d` satisfies it | `scripts/probe-panel-common.ts:58-78` | `S=$(mktemp -d)` |
| `refuseInSession()` refuses only in live modes and only when `CLAUNES_AGENTS_SESSION=1` or `CLAUDECODE` is set | `scripts/probe-panel-common.ts:108-113`, `scripts/probe-codex.ts:73-81` | default modes run on the runner |
| Live modes: codex `--live`, `--live-sessions`, `--live-setup`; copilot `--live`, `--live-sessions`, `--live-setup`, `--live-handover`, `--live-image` | `grep -o "'--live[a-z-]*'" scripts/probe-{codex,copilot}.ts` | the PR checklists (P19) |
| `scripts/bump-version.sh` refuses dirty version files, takes `--root` for tests, writes nothing to git; tested by spawning it on a scratch repo | `scripts/bump-version.sh:1-40`, `tests/bumpVersionScript.test.ts:1-45` | the model for `bump-agents.mjs` and its test |
| `gh` is installed and logged in on the Mac Mini runner | NOT verified | 86b step 1 checks `command -v gh` in the workflow; M1 confirms |

## Behaviour

### B1. `scripts/bump-agents.mjs` (86a)

1. Usage, printed to stderr with exit 2 on any other argument list:
   `usage: node scripts/bump-agents.mjs check [--json] [--root <dir>] | bump <claude|codex|copilot> [--json] [--root <dir>]`.
   `--root` defaults to the repo root (the script's folder's parent). The npm binary is `process.env.AGENTS_BUMP_NPM || 'npm'`, run with
   `execFileSync(npm, args, { cwd: root, encoding: 'utf8' })`.
2. Providers (one table in the script, `PROVIDERS`):

   | id | label | pinned version read from | latest read from (`npm view <pkg> dist-tags.<tag>`) |
   |---|---|---|---|
   | `claude` | `Claude` | `dependencies['@anthropic-ai/claude-agent-sdk']` | `@anthropic-ai/claude-agent-sdk`, tag `latest` |
   | `codex` | `Codex` | `dependencies['@openai/codex-darwin-arm64']`, must match `^npm:@openai/codex@(\d+\.\d+\.\d+)-darwin-arm64$`, group 1 | `@openai/codex`, tag `darwin-arm64`, must match `^(\d+\.\d+\.\d+)-darwin-arm64$`, group 1 |
   | `copilot` | `Copilot` | `dependencies['@github/copilot-sdk']`; must equal `dependencies['@github/copilot-sdk-darwin-arm64']` | `@github/copilot-sdk`, tag `latest` |

3. Stable means `^\d+\.\d+\.\d+$`. A latest value that is not stable (or does not match the codex pattern): exit 1,
   `refusing: <package> <tag> is '<value>', not a stable X.Y.Z`. A pinned value that does not parse: exit 1, `refusing: cannot read the pinned <label> version from package.json ('<value>')`.
   Copilot pins that differ: exit 1, `refusing: copilot pins differ: @github/copilot-sdk <a>, @github/copilot-sdk-darwin-arm64 <b>`.
4. Status by numeric compare of the three parts: latest > pinned `behind`, equal `current`, lower `ahead`.
5. `check` text output, one line per provider in the order claude, codex, copilot, columns padded with `padEnd(8)`:
   `claude  0.3.318 -> 0.3.327  behind`, `copilot 1.0.34  current` (current and ahead show only the pinned version and the status).
   `check --json` prints `{"providers":[{"provider":"claude","pinned":"0.3.318","latest":"0.3.327","status":"behind"},...]}` on one line.
   Exit 0. Any refusal in one provider fails the whole command (exit 1, nothing printed to stdout).
6. `bump <id>`:
   1. `--root` must be a git work tree, else exit 1 `refusing: <root> is not a git work tree`.
   2. `git -C <root> status --porcelain -- package.json package-lock.json src/main/codex/binary.ts src/main/copilot/runtime.ts` must be empty,
      else exit 1 `refusing: uncommitted changes to the pin files:` followed by the porcelain lines.
   3. Read pinned and latest as in `check`. Status `current` or `ahead`: print `<id> is <status> (<pinned>); nothing to do`
      (JSON: `{"provider":"<id>","changed":false,"pinned":"<pinned>","latest":"<latest>"}`), exit 0, change nothing.
   4. Validate everything before the first write:
      - codex: `src/main/codex/binary.ts` has exactly one line matching `/^export const PINNED_CODEX_VERSION = '[^']*'$/m`.
      - copilot: `npm view @github/copilot-sdk-darwin-arm64@<V> version` prints `<V>`, else exit 1
        `refusing: @github/copilot-sdk-darwin-arm64@<V> is not published`; `npm view @github/copilot-sdk@<V> copilotCliVersion` prints a
        stable version `R`, else exit 1 `refusing: @github/copilot-sdk@<V> has no stable copilotCliVersion ('<value>')`;
        `src/main/copilot/runtime.ts` has exactly one line each for `PINNED_COPILOT_SDK_VERSION` and `PINNED_COPILOT_RUNTIME_VERSION` (same pattern).
      - claude: `npm view @anthropic-ai/claude-agent-sdk@<V> claudeCodeVersion` gives the new CLI version (stable, else exit 1 with the
        same wording as copilot, field `claudeCodeVersion`); the old one is `claudeCodeVersion` of `<root>/node_modules/@anthropic-ai/claude-agent-sdk/package.json`
        (missing file: `unknown`).
      A constant line found zero or more than once: exit 1, `refusing: <NAME> is not exactly once in <file>`.
   5. Install with `npm install --save-exact <specs...>`:
      claude `@anthropic-ai/claude-agent-sdk@<V>`; codex `@openai/codex-darwin-arm64@npm:@openai/codex@<V>-darwin-arm64`;
      copilot `@github/copilot-sdk@<V> @github/copilot-sdk-darwin-arm64@<V>`. A non-zero exit: exit 1, `npm install failed (exit <n>)`.
   6. Rewrite the constants (codex: `PINNED_CODEX_VERSION` to `<V>`; copilot: SDK to `<V>`, runtime to `R`), keeping the rest of the file byte-exact.
   7. Output, text: `bumped <id> <from> -> <to>` and for claude `bundled CLI <old> -> <new>`, for copilot `runtime <old> -> <new>`.
      JSON: `{"provider":"claude","changed":true,"from":"0.3.318","to":"0.3.327","branch":"agents/claude-0.3.327","packages":[{"name":"@anthropic-ai/claude-agent-sdk","from":"0.3.318","to":"0.3.327"}],"extra":{"label":"bundled CLI","from":"2.1.318","to":"2.1.327"}}`.
      codex: one package `@openai/codex`, no `extra`. copilot: two packages, `extra` label `runtime`. Exit 0.
   8. The script never runs git commands other than the two in 6.1 and 6.2, never touches `tests/argvSecrets.test.ts` (P17) and never
      edits `VERSION`.
7. Branch name: `agents/<id>-<to>` (P11).

### B2. Composite action `.github/actions/ci-checks/action.yml` (86b)

1. `name: CI checks`, `runs: using: composite`, no inputs. Steps, in order, each `shell: bash`, the bodies taken over unchanged from
   `ci.yml` (steps `npm ci` through `Smoke`): `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, `Package (ad-hoc signed)`,
   `Bundle check`, `Smoke (launch on the fake SDK)`.
2. Each step ends with `echo "<key>" >> "$RUNNER_TEMP/ci-checks.done"`, keys in order: `npm ci`, `typecheck`, `test`, `build`, `package`,
   `bundle check`, `smoke`. A failed step stops the action, so the file lists exactly the steps that passed.
3. `ci.yml` keeps its trigger, concurrency, permissions, runner, timeout and the checkout and setup-node steps; its remaining steps
   become one step `- uses: ./.github/actions/ci-checks`. Its behaviour on push and PR is unchanged.

### B3. Workflow `.github/workflows/agents-bump.yml` (86b)

1. Header comment naming slice 86, decisions 6, 444 and P1-P20, and that it never signs, never touches a secret other than `github.token`,
   and never runs a live probe.
2. Triggers: `schedule: - cron: '0 5 * * 1'` (Monday 05:00 UTC, 06:00 Brussels winter time, 07:00 summer time; P4) and
   `workflow_dispatch` with input `dry_run` (`type: boolean`, `default: false`, description `Run everything except push, PR and close`; P16).
3. Top level: `permissions: contents: read`; `concurrency: { group: agents-bump, cancel-in-progress: false }`.
4. Job `detect`: `runs-on: [self-hosted, claunes]`, `timeout-minutes: 10`, checkout and setup-node (node 24, no cache, as ci.yml), `npm ci`
   is NOT needed. Step `command -v gh >/dev/null || { echo "::error::gh is not installed on the runner"; exit 1; }`. Step `id: check`:
   runs `node scripts/bump-agents.mjs check --json > "$RUNNER_TEMP/check.json"`, then `node scripts/agents-pr.mjs pending --check "$RUNNER_TEMP/check.json"` (B4.2), and writes
   `providers=<json array of ids>` to `$GITHUB_OUTPUT`. Env `GH_TOKEN: ${{ github.token }}`.
5. Job `bump`: `needs: detect`, `if: needs.detect.outputs.providers != '[]'`, `runs-on: [self-hosted, claunes]`, `timeout-minutes: 60`,
   `strategy: { matrix: { provider: ${{ fromJSON(needs.detect.outputs.providers) }} }, max-parallel: 1, fail-fast: false }`,
   `permissions: contents: write, pull-requests: write`, env `GH_TOKEN: ${{ github.token }}`. Steps:
   1. checkout (same pin, `fetch-depth: 0`, `persist-credentials: false`; the job has no job-level `GH_TOKEN`, only the push and open-PR steps get `github.token`, and the push goes through `git -c core.hooksPath=/dev/null -c credential.helper= -c 'credential.helper=!gh auth git-credential' push`; decision 984), setup-node (same pin, node 24).
   2. `rm -f "$RUNNER_TEMP/ci-checks.done"`.
   3. `id: bump`: `node scripts/bump-agents.mjs bump ${{ matrix.provider }} --json > "$RUNNER_TEMP/bump.json"`; reads `branch` with node into
      `$GITHUB_OUTPUT`; `git config user.name "github-actions[bot]"`, `git config user.email "41898282+github-actions[bot]@users.noreply.github.com"`,
      `git checkout -b "$BRANCH"`, `git commit -am "Agents: <provider> <from> -> <to>"` (message built by node from `bump.json`).
   4. `id: ci`, `continue-on-error: true`: `uses: ./.github/actions/ci-checks`; for claude with `test-exclude: tests/argvSecrets.test.ts` (an optional input of the action, `npm test -- --exclude`), followed by `id: tripwire`, `continue-on-error: true`, claude only: `npm test -- tests/argvSecrets.test.ts` (decision 985).
   5. `id: probe`, `continue-on-error: true`, `if: always() && steps.bump.outcome == 'success'`: the probe of the provider (P6), on `S=$(mktemp -d)`:
      claude: the two `probe-argv-secrets.ts` commands of the facts table with `<S>`; codex: the `probe-codex.ts` rolldown build then
      `node out/probe/codex.cjs "$S"`; copilot: the `probe-copilot.ts` build then `node out/probe/copilot.cjs "$S"`. Always `rm -rf "$S"` at the end
      (a trap), keeping the probe's exit code.
   6. `if: ${{ !cancelled() && steps.bump.outcome == 'success' && !inputs.dry_run }}` (decision 986: every `always()` of this file is `!cancelled()`, wrapped in `${{ }}` because a bare `!` starts a YAML tag): `git push origin "$BRANCH"`.
   7. `if: ${{ !cancelled() && steps.bump.outcome == 'success' && (inputs.dry_run || steps.push.outcome == 'success') }}` (86b review F2: the push step has `id: push`; a refused push opens no PR): `node scripts/agents-pr.mjs open --bump "$RUNNER_TEMP/bump.json" --done "$RUNNER_TEMP/ci-checks.done" --ci ${{ steps.ci.outcome }} --probe ${{ steps.probe.outcome }} --tripwire ${{ steps.tripwire.outcome }} --run-url "${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}"`
      plus `--dry-run` when `inputs.dry_run` is true.
   A failure in `bump` (refusal, npm install) fails the job for that provider; the others still run (`fail-fast: false`).
6. No `secrets.` reference anywhere in the file; no `upload-artifact` (decision 494).

### B4. `scripts/agents-pr.mjs` (86b)

1. Usage, exit 2 otherwise: `usage: node scripts/agents-pr.mjs pending --check <check.json> | open --bump <bump.json> --done <file> --ci <outcome> --probe <outcome> --run-url <url> [--tripwire <outcome>] [--dry-run]` (`--tripwire` required for claude, ignored for the others, decision 985).
   The gh binary is `process.env.AGENTS_BUMP_GH || 'gh'`. Open PRs are read with `gh pr list --state open --limit 100 --json number,headRefName`.
2. `pending`: from the check JSON, the providers with status `behind`; drop a provider when an open PR has `headRefName` exactly
   `agents/<id>-<latest>` and print `<id>: already proposed: #<n>` to stderr (P20); a remote branch `agents/<id>-<latest>` (`gh api repos/{owner}/{repo}/branches --paginate --jq '.[].name'`) counts too: `<id>: already proposed: branch agents/<id>-<latest> exists` (decision 987). Prints the remaining ids as a JSON array on stdout.
   Exit 0.
3. `open`: draft when `--ci` or `--probe` is not `success` (P10), or, for claude, `--tripwire` is not `success` (decision 985). Title `Agents: <label> <from> -> <to>`.
   Not dry run: `gh pr create --base main --head <branch> --title <title> --body-file <tmp file> [--draft]`, take the PR number from the
   URL it prints, then for every other open PR whose `headRefName` starts with `agents/<id>-`: `gh pr close <n> --comment "Superseded by #<new>." --delete-branch` (P11).
   Dry run: print `DRY RUN`, the title, `draft: yes|no`, the body, and `would close: #<n>, ...` (or `would close: none`); call no gh write
   command (only `pr list`). Exit 0 after a successful create (also when it is a draft); a gh failure exits 1 with gh's stderr.
4. Body (P15), exact layout:
   ```
   ## <label> <from> -> <to>

   | Package | From | To |
   |---|---|---|
   | `<name>` | <from> | <to> |            (one row per package)

   <extra.label>: <extra.from> -> <extra.to>   (only when extra is present)

   Changelog: <links>

   ## Checks ([run](<run-url>))

   | Step | Result |
   |---|---|
   | npm ci | pass |                         (the seven keys of B2.2: pass when in the done file; the first missing one is
   ...                                         `fail` when --ci is `failure`, every later one `not run`)
   | tripwire argvSecrets | pass / fail / not run |   (claude only, right after `test`, decision 985)
   | probe <probe name> | pass / fail / not run |   (success / failure / skipped or cancelled)

   <tripwire note, claude only>

   ## Before you merge (test copy, Test-* profile, normal Terminal)

   - [ ] <checklist item>                   (P19)

   Decision 6: nothing here reaches the app until this is merged and released.
   ```
   Links: claude `https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk/v/<to>` and `https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md`;
   codex `https://www.npmjs.com/package/@openai/codex/v/<to>` and `https://github.com/openai/codex/releases`; copilot
   `https://www.npmjs.com/package/@github/copilot-sdk/v/<to>`. Joined with ` · `.
   Probe names: claude `argv-secrets`, codex `codex (default mode)`, copilot `copilot (default mode)`.
   Tripwire note (claude): `**Tripwire (P17):** tests/argvSecrets.test.ts "the SDK mapping this model mirrors" fails on every Claude bump by design (decision 80). Re-read sdk.mjs, re-check src/main/setups/argv.ts and docs/SDK-FACTS.md, then update the version and the five strings in that test.`
   Checklists (P19): claude: `On a test copy (scripts/build-app-copy.sh, scratch CLAUNES_HOME, Test-* profile): one turn, an approval card, Stop, a resume after a restart, the / menu, the usage meter.`;
   codex: three items `node out/probe/codex.cjs --live "$S"`, `... --live-sessions "$S"`, `... --live-setup "$S"`; copilot: five items
   `node out/probe/copilot.cjs --live "$S"`, `--live-sessions`, `--live-setup`, `--live-handover`, `--live-image`. Every probe item ends with
   ` (from a normal Terminal, scratch $S under /tmp)`.

## Interfaces

```
node scripts/bump-agents.mjs check [--json] [--root <dir>]
node scripts/bump-agents.mjs bump <claude|codex|copilot> [--json] [--root <dir>]
  env AGENTS_BUMP_NPM   npm binary (tests: tests/fakes/fakeNpm.mjs)
  exit 0 ok / nothing to do, 1 refusal or npm failure, 2 usage

node scripts/agents-pr.mjs pending --check <check.json>
node scripts/agents-pr.mjs open --bump <bump.json> --done <file> --ci <outcome> --probe <outcome> --run-url <url> [--dry-run]
  env AGENTS_BUMP_GH    gh binary (tests: tests/fakes/fakeGh.mjs)
  exit 0 ok, 1 gh failure, 2 usage
```

Fakes (both plain Node scripts with a `#!/usr/bin/env node` line, made executable by the test):
- `tests/fakes/fakeNpm.mjs`: answers `view <pkg> dist-tags.<tag>` and `view <pkg>@<v> <field>` from the JSON file in env
  `FAKE_NPM_DATA` (`{"<pkg>":{"dist-tags":{...},"versions":{"<v>":{"version":"<v>","claudeCodeVersion":"...","copilotCliVersion":"..."}}}}`),
  printing nothing and exiting 1 for an unknown version; for `install --save-exact <specs>` it appends the argv as one JSON line to
  `FAKE_NPM_LOG` and writes each spec into `package.json` `dependencies` (exact text after the last `@` that follows the name, alias
  specs keep their `npm:` value); exit code from env `FAKE_NPM_INSTALL_EXIT` (default 0).
- `tests/fakes/fakeGh.mjs`: `pr list` prints env `FAKE_GH_PRS` (default `[]`); `pr create` prints `https://github.com/x/y/pull/<FAKE_GH_NEW or 99>`;
  `pr close` exits 0; every call is appended as one JSON line to `FAKE_GH_LOG`.

## Decisions

Followed: 6, 623, 705 (pinned bundled agents), 80 (no secrets in argv; the tripwire), 83 and 494 (CI steps, no artifact), 85 (bump
scripts write nothing to git), 89 (spec on Opus), 98 (Actions pinned to SHAs), 444-446 (runner), 648 (a Codex bump reruns its probe).

Asked of waldo on 2026-11-18 (P<n> is decision 963 + n):

- P1 Model: this spec is written on Opus; decision 89 stays (waldo asked for Fable, then chose Opus when shown 89).
- P2 Output: the workflow opens a PR; waldo merges. No auto-merge, no notification-only mode.
- P3 One PR per provider (claude, codex, copilot pair).
- P4 Cadence: weekly, Monday 06:00 Brussels (cron `0 5 * * 1` UTC), plus `workflow_dispatch`.
- P5 PR identity: `GITHUB_TOKEN`; waldo switches on "Allow GitHub Actions to create and approve pull requests" once (M1). The CI checks
  run inside the bump workflow; the PR links the run (a GITHUB_TOKEN PR does not trigger ci.yml).
- P6 Probes in CI: per provider, only its no-login probe: claude `probe-argv-secrets.ts`, codex `probe-codex.ts` default mode, copilot
  `probe-copilot.ts` default mode.
- P7 The bump script rewrites `PINNED_CODEX_VERSION`, `PINNED_COPILOT_SDK_VERSION`, `PINNED_COPILOT_RUNTIME_VERSION`; the tests with
  literal pins read the constants instead. Recorded samples and comments stay.
- P8 Nothing in the app: no version display, no npm check.
- P9 Stable dist-tags only (`latest`; `darwin-arm64` for codex), straight to the newest; never alpha, preview, next or unstable.
- P10 A failed check or probe still opens the PR, as a draft, with the failed step in the body.
- P11 One branch per version (`agents/<id>-<version>`); a newer version opens a new PR and closes the older one with
  `Superseded by #N.` and deletes its branch. No force-push.
- P12 No automatic release after a merge; waldo releases with `claunes-release`.
- P13 Reuse through a composite action `.github/actions/ci-checks`, called by ci.yml and by the bump job.
- P14 Two parts: 86a script, 86b workflow.
- P15 PR body: versions, changelog links, every check with its result and the run link, the checklist.
- P16 `dry_run` input; first run is M1: the setting, a dry run, then a real run.
- P17 `tests/argvSecrets.test.ts` stays a tripwire: the bump never touches it; Claude PRs are drafts until a person re-verifies.
- P18 `release.yml` is not changed.
- P19 Checklists: claude the manual session check on a test copy; codex and copilot every live probe mode.
- P20 A provider whose newest version already has an open PR is skipped in `detect` (no CI run, a log line).

## Tests (Red first)

86a, `tests/bumpAgentsScript.test.ts` (spawns `node scripts/bump-agents.mjs` on a scratch git repo with a `package.json`, an empty lock
`{}`, `src/main/codex/binary.ts` and `src/main/copilot/runtime.ts` copied from the repo, committed; `AGENTS_BUMP_NPM` = fakeNpm, data:
claude latest 0.3.327 cli 2.1.327, codex `darwin-arm64` `0.170.0-darwin-arm64`, copilot latest 1.0.35 runtime 1.0.113):
- `check --json` prints claude behind 0.3.318 -> 0.3.327, codex behind 0.169.0 -> 0.170.0, copilot behind 1.0.34 -> 1.0.35; exit 0.
- `check` text has the line `claude  0.3.318 -> 0.3.327  behind`.
- codex tag `0.171.0-alpha.13-darwin-arm64` -> `check` exits 1 with `not a stable X.Y.Z`.
- copilot latest `1.0.35-preview.0` -> exit 1 `not a stable X.Y.Z`.
- copilot pins 1.0.34 / 1.0.33 -> exit 1 `copilot pins differ`.
- `bump claude --json`: fake npm log has exactly `["install","--save-exact","@anthropic-ai/claude-agent-sdk@0.3.327"]`; JSON `branch` `agents/claude-0.3.327`, `extra.to` `2.1.327`.
- `bump codex`: npm install spec `@openai/codex-darwin-arm64@npm:@openai/codex@0.170.0-darwin-arm64`; `binary.ts` now has `PINNED_CODEX_VERSION = '0.170.0'` and is otherwise byte-equal.
- `bump copilot`: both specs in one install; `runtime.ts` constants `1.0.35` and `1.0.113`, rest byte-equal.
- `bump copilot` with `@github/copilot-sdk-darwin-arm64@1.0.35` missing from the data -> exit 1 `is not published`, npm log has no install, files unchanged.
- `bump codex` with the constant line duplicated -> exit 1 `is not exactly once`, no install.
- `bump claude` with an uncommitted change to `package.json` -> exit 1 `uncommitted changes to the pin files`.
- `bump copilot` when latest equals pinned -> exit 0 `copilot is current (1.0.34); nothing to do`, no install.
- `FAKE_NPM_INSTALL_EXIT=3` -> exit 1 `npm install failed (exit 3)`, constants unchanged.
- `bump gemini` -> exit 2 with the usage line.
- claude pinned `0.3.99`, latest `0.3.100` -> `check --json` status `behind` (numeric compare).
- `tests/codexBinary.test.ts`, `tests/copilotRuntime.test.ts`, `tests/copilotFake.test.ts`, `tests/fakes/fakeCopilot.ts`: the literals of the
  facts table replaced by the constants; the existing assertions otherwise unchanged and green.

86b, `tests/agentsPrScript.test.ts` (fakeGh, a bump.json fixture per provider, a done file):
- `pending` with claude behind (latest 0.3.327) and codex behind, open PR `agents/claude-0.3.327` #12 -> stdout `["codex"]`, stderr `claude: already proposed: #12`.
- `pending` with claude behind and no open PR -> stdout `["claude"]`; with every provider current -> `[]`.
- `open` claude, done file with all seven keys, `--ci success --probe success` -> gh log has `pr create` without `--draft`, title `Agents: Claude 0.3.318 -> 0.3.327`.
- `open` with `--ci failure`, done file up to `typecheck` -> `--draft`; body rows `test | fail`, `build | not run`.
- `open` claude body contains the tripwire note; codex body does not and lists three `--live` items; copilot lists five.
- `open` with open PRs `agents/codex-0.169.5` #7 and `agents/claude-0.3.320` #8, provider codex, new #99 -> exactly one `pr close 7 --comment Superseded by #99. --delete-branch`; #8 untouched.
- `open --dry-run` -> stdout starts with `DRY RUN`, has `draft: no` and `would close: #7`; gh log holds only `pr list`.
- `open` with `--probe skipped` -> body row `probe codex (default mode) | not run`, draft.

86b, `tests/agentsBumpWorkflow.test.ts` (reads the YAML text, like ciWorkflow): cron `0 5 * * 1`; `workflow_dispatch` with `dry_run`;
top-level `contents: read`; `max-parallel: 1` and `fail-fast: false`; `uses: ./.github/actions/ci-checks` with `continue-on-error: true`;
no `secrets.`; no `upload-artifact`; push and close guarded by `!inputs.dry_run`; every `uses:` with a SHA (the existing SHA test now
also loops over this file and the action file).

86b, `tests/ciWorkflow.test.ts`: the string checks that moved read `ci.yml` + `.github/actions/ci-checks/action.yml`; new test: ci.yml has
`uses: ./.github/actions/ci-checks` and the action has the seven `ci-checks.done` keys in order.

Mutation (86a): in `bump-agents.mjs`, compare versions as strings instead of numerically. `check` with pinned `0.169.0` and latest
`0.170.0` still works; the test `claude pinned 0.3.99, latest 0.3.100 -> behind` must fail (it reports `ahead`).
Mutation (86b): drop the `startsWith('agents/<id>-')` filter in the close loop; the close test must fail because #8 is closed.

## Smoke

No app launch is needed for this slice (no app code changes). The CI composite is proven by the normal `ci.yml` run on the 86b branch.
Local checks the coder runs:
- `node scripts/bump-agents.mjs check` from the repo root (read-only, real npm): prints three lines, exit 0.
- In a scratch clone (`git clone . "$(mktemp -d)/c"`): `node scripts/bump-agents.mjs bump codex`, then `git diff --stat` shows only
  `package.json`, `package-lock.json`, `src/main/codex/binary.ts`; the clone is then deleted. Never in the working checkout.
- `AGENTS_BUMP_GH=tests/fakes/fakeGh.mjs node scripts/agents-pr.mjs open --dry-run ...` on a fixture bump.json prints the body.

## Manual steps for waldo

- M1 (after 86b lands, blocks nothing else): switch on Settings > Actions > General > "Allow GitHub Actions to create and approve pull
  requests"; check `gh` on the Mac Mini (`command -v gh`); run `gh workflow run agents-bump.yml -f dry_run=true`, read the bodies in the
  log; then `gh workflow run agents-bump.yml`. Expected today: a claude PR 0.3.318 -> 0.3.327 (draft, tripwire) and a codex PR
  0.169.0 -> 0.170.0; copilot current.
- Per bump PR: the checklist in its body, then merge, then `claunes-release` when it suits.

## Files

86a owns `scripts/bump-agents.mjs`, `tests/bumpAgentsScript.test.ts`, `tests/fakes/fakeNpm.mjs`; edits the four test files of the
facts table (literal -> constant only) and, only through the script at runtime, `src/main/codex/binary.ts` and `src/main/copilot/runtime.ts`
(the coder does not edit them by hand).
86b owns `.github/actions/ci-checks/action.yml`, `.github/workflows/agents-bump.yml`, `scripts/agents-pr.mjs`, `tests/agentsPrScript.test.ts`,
`tests/agentsBumpWorkflow.test.ts`, `tests/fakes/fakeGh.mjs`; edits `.github/workflows/ci.yml` (steps into the action), `tests/ciWorkflow.test.ts`
(read the action file too, loop the SHA check over the new files), `docs/ci-runner.md` (one section "Agent bumps": the workflow, M1, dry run).
Shared: `STATUS.md` rows 86a and 86b; this spec's row in `docs/slices/README.md`.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the tests above are green and both mutations were seen red; README and `STATUS.md`
updated; `claunes-reviewer` returns LAND for each part; landed on main with `Slice 86a` / `Slice 86b` in the commit title.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (The one unverified fact, `gh` on the runner, is checked by the workflow and M1.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
