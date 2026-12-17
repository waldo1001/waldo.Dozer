---
slice: 182
title: Agent bump: x64 twins
parts: 182
owns.182: scripts/bump-agents.mjs, tests/bumpAgentsScript.test.ts, tests/fakes/fakeNpm.mjs
edits.182: docs/SDK-FACTS.md, docs/CODEX-FACTS.md, docs/COPILOT-FACTS.md
---

# Slice 182: Agent bump: x64 twins

`queued`. Depends on: nothing (slices 86 and 53 are done). Decisions: 85, 623, 705, 980, 1404, 1405. Owns: see the frontmatter.
Tooling only: no app code, no release needed.

## Goal

The Agents bump workflow opens Codex and Copilot PRs that move the arm64 package and its x64 twin to the same version, as decision
1404 requires, instead of leaving the x64 twin behind and failing `tests/codexBinary.test.ts` and the Intel build. Out of scope: the
Claude bump (one package, no twin), the workflow file `.github/workflows/agents-bump.yml`, `scripts/agents-pr.mjs`, the probes.

## Verified against the code (2026-12-16, commit 532d712)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Codex bump installs only `@openai/codex-darwin-arm64@npm:@openai/codex@<v>-darwin-arm64` | `scripts/bump-agents.mjs:173-176` (`installs = [['--save-optional', `${CODEX_ALIAS}@...-darwin-arm64`]]`) | Add the x64 alias install |
| The Copilot bump installs `@github/copilot-sdk` and `@github/copilot-sdk-darwin-arm64` only | `bump-agents.mjs:178-187` | Add `@github/copilot-sdk-darwin-x64` |
| The Codex pin is read from the arm64 alias only; the Copilot pins compare the SDK with the arm64 platform package only | `bump-agents.mjs:31-44` (`pinned`), `:49-56` (`copilot pins differ`) | Add the x64 twin to both reads (P3) |
| `package.json` pins `@openai/codex-darwin-arm64` and `-x64` as `npm:@openai/codex@0.170.0-darwin-<arch>` and `@github/copilot-sdk-darwin-arm64` and `-x64` as `1.0.34`, all in `optionalDependencies` | `package.json:34-37`; decision 1404 | The twins' names and spec forms |
| `tests/codexBinary.test.ts` requires both Codex aliases to equal `npm:@openai/codex@${PINNED_CODEX_VERSION}-darwin-<arch>` | `tests/codexBinary.test.ts:43-49` | A one-arch bump fails CI: what broke PRs #5, #10, #51 and #74 |
| npm has both twins of a stable Codex version and dist-tags `darwin-arm64` and `darwin-x64` | `npm view @openai/codex@0.177.4-darwin-x64 version` → `0.177.4-darwin-x64`; `npm view @openai/codex dist-tags --json` → `"darwin-x64": "0.178.0-darwin-x64"` | The x64 twin of the arm64 tag's version can be checked with `npm view` |
| `@github/copilot-sdk-darwin-x64` exists at the pinned 1.0.34 | `npm view @github/copilot-sdk-darwin-x64 dist-tags.latest` → `1.0.34` | Same check for Copilot |
| The bump job runs on the arm64 Mac mini | `.github/workflows/agents-bump.yml:60` (`runs-on: [self-hosted, claunes]`) | Whether npm accepts a `cpu: x64` optional package there is not recorded: probe P-1 |
| npm installs run one call per spec, stop at the first failure, then rewrite the constants | `bump-agents.mjs:192-201` | The x64 install is one more call in the same list |
| The fake npm writes `--save-optional` specs into `optionalDependencies` and logs every call | `tests/fakes/fakeNpm.mjs:6-8,42-50` | Tests assert the new call list; the fake needs no platform logic |
| Open PR #74 bumps Codex arm64 only | `gh pr view 74` (title `Agents: Codex 0.170.0 -> 0.177.4`) | Closed on landing (P4) |

## Behaviour

**Step 1, probe P-1 (before any code).** In a scratch folder on the arm64 Mac (never the repo): `npm init -y`, then
`npm install --save-exact --save-optional '@openai/codex-darwin-x64@npm:@openai/codex@0.177.4-darwin-x64'`. Record in
`docs/CODEX-FACTS.md` (section "Observed in slice 182"): the exit code, whether `package.json` and `package-lock.json` got the entry
(name, `version`, `resolved`, `integrity`, `cpu`, `os`, `optional: true`), and whether a folder appeared in `node_modules`. When npm
refuses (non-zero exit) or leaves no lock entry, repeat with `--cpu=x64 --os=darwin` added and record that too (P5). Do the same for
`@github/copilot-sdk-darwin-x64@1.0.34` in `docs/COPILOT-FACTS.md`. The flags the probe shows to work are the flags rule 3 uses; if
neither form writes a correct lock entry, stop the slice as `blocked (P-1: npm cannot record the x64 twin on arm64)`.

1. **Pins** (`PROVIDERS`, `bump-agents.mjs`): Codex reads both `@openai/codex-darwin-arm64` and `@openai/codex-darwin-x64`, each must
   match `^npm:@openai/codex@(\d+\.\d+\.\d+)-darwin-<arch>$`; versions that differ refuse with exactly
   `refusing: codex pins differ: arm64 <a>, x64 <b>` (P3). Copilot requires `@github/copilot-sdk`, `-darwin-arm64` and `-darwin-x64`
   to be equal, else `refusing: copilot pins differ: @github/copilot-sdk <a>, @github/copilot-sdk-darwin-arm64 <b>, @github/copilot-sdk-darwin-x64 <c>`.
   Both rules apply to `check` and `bump` (they run in `readState`).
2. **Published twin** (before the first write): Codex `npm view @openai/codex@<latest>-darwin-x64 version` must print
   `<latest>-darwin-x64`, else `refusing: @openai/codex@<latest>-darwin-x64 is not published`. Copilot
   `npm view @github/copilot-sdk-darwin-x64@<latest> version` must print `<latest>`, else
   `refusing: @github/copilot-sdk-darwin-x64@<latest> is not published` (P2). Exit 1, nothing written, as every refusal.
3. **Installs**, in this order, one npm call each, stopping at the first failure as today:
   - Codex: `install --save-exact --save-optional @openai/codex-darwin-arm64@npm:@openai/codex@<v>-darwin-arm64`, then
     `install --save-exact --save-optional <P-1 flags> @openai/codex-darwin-x64@npm:@openai/codex@<v>-darwin-x64`.
   - Copilot: `install --save-exact @github/copilot-sdk@<v>`, `install --save-exact --save-optional @github/copilot-sdk-darwin-arm64@<v>`,
     then `install --save-exact --save-optional <P-1 flags> @github/copilot-sdk-darwin-x64@<v>`.
   `<P-1 flags>` is empty when P-1 showed the plain install works, else `--cpu=x64 --os=darwin`.
4. **JSON result**: `packages` lists every package moved, in install order: Codex
   `[{ name: '@openai/codex-darwin-arm64', from, to }, { name: '@openai/codex-darwin-x64', from, to }]`; Copilot the three names.
   `branch` stays `agents/<provider>-<version>`. The text output is unchanged (`bumped codex <from> -> <to>`).
5. **PR #74**: after this slice lands, the coder closes it with
   `gh pr close 74 --comment "Superseded: slice 182 makes the bump move both arches (decision 1404); the next Agents bump run opens a correct PR."`
   (P4). That is a card in an interactive session; it is the coder's last step.

## Interfaces

```
node scripts/bump-agents.mjs check [--json] [--root <dir>]          (unchanged usage)
node scripts/bump-agents.mjs bump <claude|codex|copilot> [--json] [--root <dir>]
```

No new exports; `PROVIDERS` entries for Codex and Copilot gain the x64 twin. Constants added in `bump-agents.mjs`:
`const CODEX_X64 = '@openai/codex-darwin-x64'`, `const COPILOT_X64 = '@github/copilot-sdk-darwin-x64'`.

## Decisions

Followed: 85 (the script writes nothing to git), 623 and 705 (pinned agents), 980 (the tripwire stays untouched), 1404 (both arches
on one version), 1405 (the lock is only what npm writes for these packages).

Asked of waldo on 2026-12-16; P<n> is decision 2052 + n (2053-2059):

- P1 Scope: Codex and Copilot both get their x64 twin in the bump.
- P2 An x64 twin that is not published for the new version: the bump refuses before any write.
- P3 Pins that differ between the arches: `check` and `bump` refuse, as they already do for the Copilot packages.
- P4 PR #74: the coder closes it with a comment once this slice lands; the next workflow run opens a correct PR.
- P5 If npm refuses the x64 twin on the arm64 runner (probe P-1): install it with `--cpu=x64 --os=darwin` in its own call.
- P6 One part.
- P7 User guide and changelog: none (tooling only).

## Tests (Red first)

`tests/bumpAgentsScript.test.ts` (scratch git repo, the fake npm as today):

- codex bump: `installs(s)` equals the two calls of rule 3 in order (arm64 first, x64 second, with the P-1 flags); both aliases in
  `optionalDependencies` read `npm:@openai/codex@0.170.0-darwin-<arch>`; `PINNED_CODEX_VERSION` is `0.170.0`; `out.packages` has the two
  entries of rule 4.
- codex: the x64 twin not published (fake npm has no `0.170.0-darwin-x64`) → exit 1, stderr
  `refusing: @openai/codex@0.170.0-darwin-x64 is not published`, no install call, `binary.ts` unchanged.
- codex: a failed x64 install (fake fails the second call) → exit 1, `npm install failed`, `binary.ts` unchanged.
- codex check: arm64 `0.169.0`, x64 `0.168.0` in the fixture → exit 1, `refusing: codex pins differ: arm64 0.169.0, x64 0.168.0`;
  the same fixture with `bump codex` refuses before any install.
- copilot bump: three install calls in rule 3's order; `out.packages` has three entries.
- copilot: the x64 platform package not published → exit 1 `refusing: @github/copilot-sdk-darwin-x64@1.0.35 is not published`, no install.
- copilot check: x64 twin `1.0.33` while the others are `1.0.34` → exit 1 with the three-name `copilot pins differ` text.
- The existing tests for claude, the dirty-tree refusal, `ahead`, `current` and `never edits tests/argvSecrets.test.ts or VERSION`
  still pass unchanged.

`tests/fakes/fakeNpm.mjs` gains only what the tests need: a per-test list of published versions for the x64 twins and an optional
"fail the Nth install" switch next to `FAKE_NPM_INSTALL_EXIT`.

**Mutation:** drop the x64 entry from the Codex `installs` list. The test "codex bump: installs(s) equals the two calls" fails.

## Smoke

No app launch. In a scratch clone of the repo (`git clone -q . "$t/r"` of the working tree, `npm ci` skipped), with the real npm and
network: `node scripts/bump-agents.mjs check --json --root "$t/r"` lists Codex behind; `node scripts/bump-agents.mjs bump codex --json --root "$t/r"`
exits 0, and `git -C "$t/r" diff package.json` shows both Codex aliases on the new version. Remove `$t` by its exact path afterwards.
The workflow itself is checked by its next run (Manual step).

Manual steps for waldo: after landing, run the Agents bump workflow once (`gh workflow run agents-bump.yml`) or wait for its schedule,
and check the new Codex PR moves both aliases and passes `CI`.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: `scripts/bump-agents.mjs`, `tests/bumpAgentsScript.test.ts`, `tests/fakes/fakeNpm.mjs`. One-section edits: `docs/CODEX-FACTS.md`
and `docs/COPILOT-FACTS.md` (the P-1 results), `docs/SDK-FACTS.md` only if P-1 shows something about npm in general worth a line.

## Done when

P-1 recorded, the tests green, `npm test` and `npm run typecheck` green, the mutation shown, the smoke run, review LAND, landed through
a PR (claunes-slice step 7), then PR #74 closed (rule 5).

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
