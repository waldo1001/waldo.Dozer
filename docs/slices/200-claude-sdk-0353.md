---
slice: 200
title: Claude Agent SDK 0.3.353
parts: 200a, 200b
depends: 184, 186, 188
owns.200a: scripts/probe-local-compact.ts
edits.200a: docs/SDK-FACTS.md
owns.200b: src/main/setups/argv.ts, tests/argvSecrets.test.ts
edits.200b: package.json, package-lock.json, docs/SDK-FACTS.md, CHANGELOG.md
---

# Slice 200: Claude Agent SDK 0.3.353

`queued`. Depends on: 184, 186, 188 (all done). Decisions: 80, 114, 980, 2060-2065, 2072, 2112, 2122, 2227-2234. Owns: see the frontmatter.

## Goal

Dozer moves from Claude Agent SDK 0.3.349 to 0.3.353 (bundled Claude Code 2.1.353; draft bump PR #141). A person re-reads the SDK's command-line
mapping, which decision 980 asks for before a bump lands, and the compaction formula of Local model accounts is measured again. Out of scope:
versions after 0.3.353, new SDK features, sending `x-api-key` to a local server, a guide line about Auto mode and deletes, the Codex bump (#142).

## Verified against the code (2026-12-21, commit 2204c10)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Dozer pins SDK 0.3.349; npm `latest` and `next` are 0.3.353 | `package.json:20`; `npm view @anthropic-ai/claude-agent-sdk version dist-tags` | 200b moves to exactly 0.3.353 (P2) |
| The tripwire pins the version and seven strings of `sdk.mjs`; on 0.3.353 it stops at the version line, so the strings are unchecked there | `tests/argvSecrets.test.ts:253-272`; bump run 50733559702, job 156552857264: `expected '0.3.353' to be '0.3.349'` | 200a re-reads, 200b updates the test |
| `ci.yml` does not leave this test out; only the bump workflow does | `.github/workflows/agents-bump.yml:103` | Merging #141 as it is turns main's CI red |
| Everything else passed on 0.3.353: 8447 tests, typecheck, build, package, bundle check, smoke, the argv-secrets probe | the same run; the table in #141 | No app code change is expected |
| `argv.ts` still says it was read for 0.3.346 | `src/main/setups/argv.ts:4` | 200b corrects the comment |
| The compaction formula `T = min(W - 33000, pct / 100 * (W - 20000))`, W = max(window, 100000), was measured on CLI 2.1.349 | `docs/SDK-FACTS.md:1312-1342`; used by `src/main/local/env.ts:12-37` | 200a measures it again |
| CLI 2.1.353: "Improved auto-compact on Bedrock, Vertex and Foundry, and with telemetry off: it no longer starts too late with code or non-English text" | claude-code CHANGELOG.md, 2.1.353 | It may reach Local model accounts |
| The probe's child has `DISABLE_TELEMETRY=1` and `DISABLE_ERROR_REPORTING=1`; Dozer sets only `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` | `scripts/probe-local-compact.ts:79-88`; `src/main/local/env.ts:55-65` | The probe gets a mode with Dozer's own env (rule 3) |
| The probe prints its measurements but does not compare them with the formula, and records no request headers | `scripts/probe-local-compact.ts:285-330` | Rules 3 and 4 add both |
| CLI 2.1.353: `x-api-key` on requests with `ANTHROPIC_AUTH_TOKEN` and a custom `ANTHROPIC_BASE_URL` is set only by `ANTHROPIC_API_KEY`, `apiKeyHelper` or a custom header | claude-code CHANGELOG.md, 2.1.353 | 200a records what is sent (P4) |
| Dozer sends the token as `Authorization: Bearer` and never sets `ANTHROPIC_API_KEY` | `src/main/local/env.ts:7,56`; `src/main/local/ollamaApi.ts:7,37` | No code change (P4) |
| CLI 2.1.352: Auto blocks a recursive delete that its safety check flags, even if an ask rule covers it | claude-code CHANGELOG.md, 2.1.352 | One SDK-FACTS line (P7) |
| main's lock names `@openai/codex-darwin-x64` in the root `dependencies` as well as in `optionalDependencies`; `package.json` has it only as optional | `package-lock.json:15,46`; `package.json:38` | `npm install` drops the stray line, as in #141: expected |

## Behaviour

**200a: read and probe (no app code)**

1. Install `@anthropic-ai/claude-agent-sdk@0.3.353` with `npm install --save-exact` in a scratch folder under the temp dir, never in the repo. Compare its
   `sdk.d.ts` and `sdk.mjs` with 0.3.349 (the repo's `node_modules`), and read the changelogs of the SDK (0.3.350 to 0.3.353) and of Claude Code (2.1.350 to 2.1.353).
2. Write `## Re-read for SDK 0.3.353 (bundled CLI 2.1.353; slice 200a, <date>)` in `docs/SDK-FACTS.md`, directly after the section
   "Re-read for SDK 0.3.349", in its form: every Added, Changed, Removed and Deprecated line of the SDK changelog, and every CLI line that can reach a
   session Dozer starts, each with the grep of `src/main` and `src/shared` that shows whether it touches Dozer. It must hold:
   - for every option in `ARGV_KEYS` of `argv.ts`, whether its command-line mapping changed, and the defaults of the delivery options;
   - the 0.3.353 form of the seven strings of `tests/argvSecrets.test.ts`, each checked with `String.includes` on the 0.3.353 `sdk.mjs`;
   - the Auto and recursive delete line (P7), marked `[changelog, not observed]`: the safety check does not run on a local mock (slice 188);
   - the results of rules 3 to 5.
3. `scripts/probe-local-compact.ts` gets two flags; without them it behaves as today:
   - `--app-env`: the child's env leaves out `DISABLE_TELEMETRY` and `DISABLE_ERROR_REPORTING`, as Dozer's does. `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`,
     `DISABLE_AUTOUPDATER` and both proxies on the closed port stay, so nothing leaves the Mac.
   - `--check-formula` (implies `--matrix`; defaults `--growth 2000 --turns 90`): runs the points `65536:-`, `100000:4`, `100000:69`, `150000:98` and `200000:94`,
     and prints per point `PASS` or `FAIL`, `WINDOW=<w> PCT=<p>: formula <T>, measured (<lo>, <hi>]`. It passes when `lo < T <= hi`, with T from
     `expectedThreshold(window: number, pct: number | null): number` in the probe. A point that never compacted fails. Any FAIL: exit code 1.
     Expected T: 67000, 3200, 55200, 117000, 167000.
4. The probe's mock records for `POST /v1/messages` only whether the headers `authorization` and `x-api-key` were present, never a value, and every run ends with
   `auth headers sent: authorization=<yes|no> x-api-key=<yes|no>`.
5. Run `--check-formula` four times: on 0.3.349 and on 0.3.353, each with and without `--app-env`. Each run has its own scratch folder, so they may run at the
   same time, at most two at once. For 0.3.353 the bundle is written into the scratch install, so that the import resolves there (the header of
   `scripts/probe-sdk-delivery.ts` shows how). Then run on 0.3.353, unchanged: `probe-argv-secrets.ts`, `probe-sdk-delivery.ts`, `probe-auto-unchecked.ts` and `probe-bash-permissions.ts`.
6. **Stop rule.** 200a ends as `blocked (200a: <what>)` with the evidence in its PR when:
   - a `--check-formula` run on 0.3.353 has a FAIL (P3: waldo decides on the new values; `env.ts` is not touched);
   - `authorization` is `no` on 0.3.353 (a local server would get no token). `x-api-key=no` is expected and does not stop the slice (P4);
   - one of the four other probes fails a check on 0.3.353 that it passes on 0.3.349;
   - rule 1 or 2 finds a change that needs Dozer code and that this spec does not name.
   A failure that 0.3.349 has too is recorded and does not stop the slice.

**200b: the bump** (after 200a)

7. `npm install --save-exact @anthropic-ai/claude-agent-sdk@0.3.353`. The lock diff holds the SDK, its eight platform packages and the removed stray
   `@openai/codex-darwin-x64` line in the root `dependencies`, nothing else. Its line under `optionalDependencies` and its package entry stay.
   If the Codex bump (#142) landed first, rebase and run the command again; never merge the lock by hand.
8. `tests/argvSecrets.test.ts`: the version becomes `0.3.353`, and the seven strings and their comment follow the 200a section.
9. `src/main/setups/argv.ts`, comment only: "pinned to 0.3.353; re-read in slice 200a". The code does not change.
10. `CHANGELOG.md` under `## Unreleased`, three lines, literally (P8):
    `- Claude sessions run on Agent SDK 0.3.353 (bundled Claude Code 2.1.353).`
    `- Fixed in Claude Code: a resumed session could lose its earlier conversation.`
    `- Fixed in Claude Code: you could be signed out when a session stopped while your login was being renewed.`
11. One line at the end of the 200a section in `docs/SDK-FACTS.md`: the bump is in, the lock diff, the tripwire green.
12. After landing: `gh pr close 141 --comment "Superseded by slice 200 (SDK 0.3.353, re-read in 200a)."`

## Interfaces

```
node <bundle>/local-compact.mjs <scratch> --check-formula [--app-env]     # HOME and CLAUDE_CONFIG_DIR on the command, see the file header
```

`function expectedThreshold(window: number, pct: number | null): number` in `scripts/probe-local-compact.ts`:
`Math.min(w - 33000, ((pct ?? 100) / 100) * (w - 20000))` with `w = Math.max(window, 100000)`.

## Decisions

Followed: 80 (no secret in arguments), 114 (stub `security`), 980 (a person updates the tripwire), 2062 and 2063 (delivery options), 2112 and 2122 (bump verdicts).

Asked of waldo on 2026-12-21; P<n> is decision 2226 + n (2227-2234):

- P1 Number: this spec is slice 200. 199 belongs to the Windows helper spec (#139, #143); the stub PR #144 is closed when this spec is on main.
- P2 Target: exactly 0.3.353. A newer version waits for the next bump.
- P3 Compaction: when the formula does not hold on 2.1.353, the slice stops as blocked and waldo decides on the new values.
- P4 `x-api-key`: record what the CLI sends and change nothing. A local server must accept the token in the `Authorization` header.
- P5 Parts: 200a reads and probes, 200b bumps and starts by itself once 200a has landed.
- P6 Live check: by waldo on a test copy, after landing and before the next release.
- P7 Auto and recursive deletes: recorded in SDK-FACTS only, no guide line.
- P8 Changelog: the version line and the two Claude Code fixes of rule 10.

## Tests (Red first)

200a, the probe is the test:
- `--check-formula` on 0.3.349, with and without `--app-env`: five PASS lines, exit code 0. This is the baseline.
- `--check-formula` on 0.3.353, with and without `--app-env`: five PASS lines, exit code 0, or the stop rule.
- **Mutation (200a):** `expectedThreshold` with 23000 in place of 33000: the points `65536:-`, `150000:98` and `200000:94` print FAIL, exit code 1. Restore.

200b:
- Red: after rule 7 alone, `tests/argvSecrets.test.ts` > "is the version that was read (a bump must re-check docs/SDK-FACTS.md and src/main/setups/argv.ts)" fails on the version.
- Green: after rule 8 the whole file passes; `tests/sdkDelivery.test.ts`, `tests/sessionsSdk0349.test.ts` and `tests/localEnv.test.ts` pass unchanged.
- **Mutation (200b):** `SDK_DELIVERY.mcpServersDelivery` to `'argv'` in `argv.ts`: `tests/sdkDelivery.test.ts` > "SDK_DELIVERY is settingsDelivery argv and mcpServersDelivery initialize" fails. Restore.

## Smoke

200a: probes in scratch folders under the temp dir only, the model mock on 127.0.0.1, a fake token, no login, the stub `security` first on PATH.

200b: `npm test`, `npm run typecheck`, `npm run build`; `probe-argv-secrets.ts` and `probe-sdk-delivery.ts` from the repo, all PASS; then a test copy
(`scripts/build-app-copy.sh --adhoc`, and `scripts/smoke.sh` with a scratch `DOZER_HOME` set on the command and `DOZER_FAKE_SDK=1`): the output has
the test copy banner and `Fake SDK`. The bundled `claude --version` in the copy prints 2.1.353.

Manual step for waldo (M1, after 200b lands and before the next release, not blocking the landing): on a test copy with a `Test-*` profile, one real
turn, an approval card, Stop, a resume after a restart, the / menu and the usage meter.

## User guide and changelog

No guide page changes. `CHANGELOG.md`: the three lines of rule 10.

## Files

200a owns `scripts/probe-local-compact.ts`; adds one section to `docs/SDK-FACTS.md`.
200b owns `src/main/setups/argv.ts` (comment only) and `tests/argvSecrets.test.ts`; edits `package.json` and `package-lock.json` (rule 7), one line in
`docs/SDK-FACTS.md` and three in `CHANGELOG.md`. Both parts edit their own `STATUS.md` row and their line in `docs/DEVELOPMENT.md`.

## Done when

200a: the SDK-FACTS section and the probe flags landed, or the part is blocked with the reason named. 200b: tests, typecheck and build green, the mutation shown,
the smoke run, review by `dozer-reviewer` LAND, landed through a PR; then #141 closed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
