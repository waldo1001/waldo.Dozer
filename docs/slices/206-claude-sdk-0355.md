---
slice: 206
title: Claude Agent SDK 0.3.355
parts: 206a, 206b
depends: 200
owns.206a: scripts/probe-models.ts
edits.206a: docs/SDK-FACTS.md
owns.206b: src/main/setups/argv.ts, tests/argvSecrets.test.ts
edits.206b: package.json, package-lock.json, docs/SDK-FACTS.md, CHANGELOG.md
---

# Slice 206: Claude Agent SDK 0.3.355

`queued`. Depends on: 200 (done). Decisions: 80, 114, 980, 2112, 2122, 2227-2234 (the shape of slice 200), 2299-2308. Owns: see the frontmatter.

## Goal

Dozer moves from Claude Agent SDK 0.3.353 to 0.3.355 (bundled Claude Code 2.1.355; draft bump PR #155). This is the version where `opus` and `sonnet` become
Claude Opus 5.6 and Sonnet 5.6. A person re-reads the SDK's command-line mapping, as decision 980 asks before a bump lands. A new no-login probe records the
model rows and what `opus` and `sonnet` resolve to, and the compaction formula of Local model accounts is measured again.
Out of scope: versions after 0.3.355, the model picker (no "latest" entries, and the fallback list in `src/shared/models.ts` stays as it is: P5; a later spec),
new SDK features (`copySubagentsForFork`, `loadRemoteControlHost`, `readUsageStats`, `sandbox.filesystem.ask`), the Codex bump (#142).

## Verified against the code (2026-12-22, commit 51eda55)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Dozer pins SDK 0.3.353; npm has 0.3.354 (2026-12-21) and 0.3.355 (2026-12-22) | `package.json:20`; `npm view @anthropic-ai/claude-agent-sdk time --json` | 206b moves to exactly 0.3.355 (P1) |
| The bump bot opened draft PR #155 (0.3.353 -> 0.3.355, CLI 2.1.353 -> 2.1.355): npm ci, typecheck, test, build, package, bundle check, smoke and the argv-secrets probe pass; only the tripwire fails | PR #155; run 51009996715 | No app code change is expected; 206b replaces #155 (P3) |
| The tripwire pins `0.3.353` and seven strings of `sdk.mjs`; on 0.3.355 none of the seven strings is present (minified names moved) | `tests/argvSecrets.test.ts:258-272`; `String.includes` of each string on the 0.3.355 `sdk.mjs` (npm pack into a temp dir) | 206a writes the 0.3.355 form of each string, 206b updates the test |
| `argv.ts` says it was read for 0.3.353 | `src/main/setups/argv.ts:4` | 206b corrects the comment |
| `sdk.d.ts` 0.3.353 -> 0.3.355 (386 diff lines): new alpha exports `copySubagentsForFork`, `copyTranscriptForFork`, `loadRemoteControlHost`, `readUsageStats` and their types; a sandbox `ask` list (`path`, `access`, `reason`, `yesLasts`, `yesCovers`) | `diff` of the two `sdk.d.ts` | 206a records them; nothing in Dozer uses them (grep in rule 2) |
| SDK 0.3.354 changelog: `persistSession: false` now removes a background task's `output_file` when the process exits normally | SDK CHANGELOG.md, 0.3.354 | Dozer uses `persistSession: false` in `src/main/sessions/manager.ts:1271`, `src/main/overview/titles.ts:102`, `src/main/usage/usageRun.ts:102`; 206a states whether any of them reads such a file |
| CLI 2.1.354: Opus 5.6 (`claude-opus-5-6`) and Sonnet 5.6 (`claude-sonnet-5-6`) are the default Opus and Sonnet on most plans; 5.5 picks saved to the account move to 5.6, "model IDs in settings stay" | Claude Code CHANGELOG.md, 2.1.354 | A Dozer default stored as `opus`, `sonnet` or none follows; one stored as `claude-opus-5-5` stays on 5.5 (changelog line, P7) |
| CLI 2.1.354: effort starts at medium on 5.6; the new default Opus requires data retention unless the org is zero-data-retention; on Enterprise an admin turns 5.6 on first | Claude Code CHANGELOG.md, 2.1.354 | SDK-FACTS only, `[changelog, not observed]` (P8); Dozer passes no effort for Claude (`setEffort` refuses a Claude session: `src/main/sessions/manager.ts:1103-1106`) |
| The bundled CLI 2.1.353 contains no `claude-opus-5-6`/`claude-sonnet-5-6`; 2.1.355 contains both | `grep -ao` on `@anthropic-ai/claude-agent-sdk-darwin-arm64/claude` of each version | The probe (rule 4) observes the resolution instead of reading the binary |
| The model list comes from `supportedModels()` of a live query and is cached per account; the fallback list names full 5.5 ids | `src/main/sessions/manager.ts:1133-1137,1310-1318`; `src/shared/models.ts:6-10` | Fallback list untouched (P5) |
| No probe reads `supportedModels()`; SDK-FACTS records the logged-out rows `default`, `opus`, `fable`, `sonnet`, `haiku` (`opus` -> `claude-opus-5-5`) without naming a script | `grep -ln supportedModels scripts/`: none; `docs/SDK-FACTS.md`, the `ModelInfo` bullet | 206a adds `scripts/probe-models.ts` (P4) |
| `probe-local-compact.ts --check-formula [--app-env]` exists from slice 200a, five points, exit 1 on a FAIL | `scripts/probe-local-compact.ts`; `docs/DEVELOPMENT.md:835` | 206a re-runs it on 0.3.355 (P6), no code change |
| `CHANGELOG.md` `## Unreleased` still holds the 0.3.353 line and its two Claude Code fixes | `CHANGELOG.md:3-9` | 206b replaces the version line, keeps the two fixes, adds the 5.6 line (P7) |

## Behaviour

**206a: read and probe (no app code)**

1. Install `@anthropic-ai/claude-agent-sdk@0.3.355` with `npm install --save-exact` in a scratch folder under the temp dir, never in the repo. Compare its
   `sdk.d.ts` and `sdk.mjs` with 0.3.353 (the repo's `node_modules`), and read the changelogs of the SDK (0.3.354, 0.3.355) and of Claude Code (2.1.354, 2.1.355).
2. Write `## Re-read for SDK 0.3.355 (bundled CLI 2.1.355; slice 206a, <date>)` in `docs/SDK-FACTS.md`, directly after the section
   "Re-read for SDK 0.3.353", in its form: every Added, Changed, Removed and Deprecated line of the SDK changelog, and every CLI line that can reach a
   session Dozer starts, each with the grep of `src/main` and `src/shared` that shows whether it touches Dozer. It must hold:
   - for every option in `ARGV_KEYS` of `argv.ts`, whether its command-line mapping changed, and the defaults of the delivery options;
   - the 0.3.355 form of the seven strings of `tests/argvSecrets.test.ts`, each checked with `String.includes` on the 0.3.355 `sdk.mjs`;
   - the `persistSession: false` line: for each of the three call sites in the table, whether it reads a background task's `output_file` (expected: none);
   - the 5.6 lines of 2.1.354 (default models, effort at medium, data retention, Enterprise admin), marked `[changelog, not observed]` (P8);
   - the results of rules 3 to 5.
3. Run `probe-local-compact.ts --check-formula` on 0.3.355, with and without `--app-env` (P6), each in its own scratch folder, at most two at once. The bundle is
   written into the scratch install so that the import resolves there (the header of `scripts/probe-sdk-delivery.ts` shows how). Record the five PASS/FAIL lines
   and the `auth headers sent:` line of each run.
4. New `scripts/probe-models.ts` (P4), in the form of `scripts/probe-argv-secrets.ts`: real SDK, bundled `claude`, a scratch `HOME` and `CLAUDE_CONFIG_DIR`, a STUB
   `security` first on the child's PATH (decision 114; the probe refuses to start without it and fails when the stub was never called), env from `buildSessionEnv()`,
   a prompt iterable that never yields, so no model is called and no login is needed. It refuses a scratch path that overlaps `~/.claude`, `~/.dozer`, `~/.claunes` or `~/.clauth`.
   It calls `supportedModels()` once, then `close()`, and prints:
   - one line per row: `model <value> resolved=<resolvedModel or -> name=<displayName>`;
   - then `opus -> <resolvedModel of the row with value opus, or missing>` and `sonnet -> <... sonnet ...>`;
   - last `RESULT opus5.6=<yes|no> sonnet5.6=<yes|no>`: `yes` when the resolved id is exactly `claude-opus-5-6` resp. `claude-sonnet-5-6`.
   Exit code 0 whenever `supportedModels()` answered with at least one row, 1 when it threw, timed out after 30 s or answered no rows.
   Build and run, in the file header:
   `node_modules/.bin/rolldown scripts/probe-models.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/models.mjs`
   `node out/probe/models.mjs <scratch>/fixture`
5. Run `probe-models.ts` on 0.3.353 (the repo) and on 0.3.355 (the scratch install). Then run on 0.3.355, unchanged: `probe-argv-secrets.ts`, `probe-sdk-delivery.ts`,
   `probe-auto-unchecked.ts` and `probe-bash-permissions.ts`. Record every result in the section.
6. **Stop rule.** 206a ends as `blocked (206a: <what>)` with the evidence in its PR when:
   - a `--check-formula` run on 0.3.355 has a FAIL (as slice 200, P3: waldo decides on the new values; `src/main/local/env.ts` is not touched);
   - `authorization` is `no` on 0.3.355;
   - one of the four other probes fails a check on 0.3.355 that it passes on 0.3.353;
   - `probe-models.ts` exits 1 on 0.3.355 while it exits 0 on 0.3.353;
   - rule 1 or 2 finds a change that needs Dozer code and that this spec does not name.
   `RESULT opus5.6=no` or `sonnet5.6=no` while logged out does NOT stop the slice (P9): it is recorded, and waldo's live check settles it. A failure that 0.3.353 has too is recorded and does not stop the slice.

**206b: the bump** (after 206a)

7. `npm install --save-exact @anthropic-ai/claude-agent-sdk@0.3.355`. The lock diff holds the SDK and its platform packages, nothing else; compare with the lock diff
   of PR #155. If the Codex bump (#142) landed first, rebase and run the command again; never merge the lock by hand.
8. `tests/argvSecrets.test.ts`: the version becomes `0.3.355`, and the seven strings and their comment follow the 206a section.
9. `src/main/setups/argv.ts`, comment only: "pinned to 0.3.355; re-read in slice 206a". The code does not change.
10. `CHANGELOG.md` under `## Unreleased` (P7): the line `- Claude sessions run on Agent SDK 0.3.353 (bundled Claude Code 2.1.353).` becomes
    `- Claude sessions run on Agent SDK 0.3.355 (bundled Claude Code 2.1.355).` and directly under it, literally:
    `- Claude Opus 5.6 and Sonnet 5.6: sessions on the Default model, Opus or Sonnet use them. A model you picked as Opus 5.5 or Sonnet 5.5 by its version stays on 5.5.`
    The two "Fixed in Claude Code" lines of 0.3.353 stay.
11. One line at the end of the 206a section in `docs/SDK-FACTS.md`: the bump is in, the lock diff, the tripwire green.
12. After landing: `gh pr close 155 --comment "Superseded by slice 206 (SDK 0.3.355, re-read in 206a)."` (P3)

## Interfaces

```
node out/probe/models.mjs <scratch>/fixture          # prints model rows, opus/sonnet resolution, RESULT line; exit 0 or 1
node <bundle>/local-compact.mjs <scratch> --check-formula [--app-env]     # unchanged from slice 200a
```

## Decisions

Followed: 80 (no secret in arguments), 114 (stub `security`), 980 (a person updates the tripwire), 2112 and 2122 (bump verdicts), 2227-2234 (slice 200's shape).

Asked of waldo on 2026-12-22; P<n> is decision 2298 + n (2299-2308):

- P1 Target: exactly 0.3.355. A newer version waits for the next bump.
- P2 Parts: 206a reads and probes, 206b bumps and starts by itself once 206a has landed.
- P3 PR #155: replaced by the slice's own branch, closed with a "superseded" comment after landing.
- P4 Model check: a new no-login probe `scripts/probe-models.ts` records `supportedModels()` and the resolution of `opus` and `sonnet` on 0.3.353 and 0.3.355.
- P5 Fallback list: `src/shared/models.ts` is not touched; the picker spec changes it.
- P6 Compaction: `--check-formula` is run again on 0.3.355, with and without `--app-env`; a FAIL stops 206a as blocked.
- P7 Changelog: the version line becomes 0.3.355, plus the 5.6 line of rule 10.
- P8 Data retention, Enterprise and effort lines of 2.1.354: SDK-FACTS only, no guide text.
- P9 A logged-out probe that does not show 5.6: recorded, does not stop the slice.
- P10 Live check: by waldo on a test copy, after 206b lands and before the next release, not blocking the landing.

## Tests (Red first)

206a, the probes are the test:
- `probe-models.ts` on 0.3.353: exit 0, at least one `model` line, `opus -> claude-opus-5-5` expected (SDK-FACTS records it); the actual line is recorded either way.
- `probe-models.ts` on 0.3.355: exit 0, `RESULT` line printed; the values are recorded (P9).
- `--check-formula` on 0.3.355, with and without `--app-env`: five PASS lines, exit code 0, or the stop rule.
- **Mutation (206a):** in `probe-models.ts`, compare with `claude-opus-5-5` in place of `claude-opus-5-6`: on 0.3.353 the line becomes `RESULT opus5.6=yes`, which proves the check reads the resolved id and is not hard-wired. Restore.

206b:
- Red: after rule 7 alone, `tests/argvSecrets.test.ts` > "is the version that was read (a bump must re-check docs/SDK-FACTS.md and src/main/setups/argv.ts)" fails on the version.
- Green: after rule 8 the whole file passes; `tests/sdkDelivery.test.ts`, `tests/localEnv.test.ts` and the whole suite pass unchanged.
- **Mutation (206b):** `SDK_DELIVERY.mcpServersDelivery` to `'argv'` in `argv.ts`: `tests/sdkDelivery.test.ts` > "SDK_DELIVERY is settingsDelivery argv and mcpServersDelivery initialize" fails. Restore.

## Smoke

206a: probes in scratch folders under the temp dir only, the model mock on 127.0.0.1 for the compaction probe, a fake token, no login, the stub `security` first on PATH.
`probe-models.ts` sends no prompt and needs no network beyond what the CLI does at start with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`.

206b: `npm test`, `npm run typecheck`, `npm run build`; `probe-argv-secrets.ts` and `probe-sdk-delivery.ts` from the repo, all PASS; then a test copy
(`scripts/build-app-copy.sh --adhoc`, and `scripts/smoke.sh` with a scratch `DOZER_HOME` set on the command and `DOZER_FAKE_SDK=1`): the output has
the test copy banner and `Fake SDK`. The bundled `claude --version` in the copy prints 2.1.355.

Manual step for waldo (M1, after 206b lands and before the next release, not blocking the landing): on a test copy with a `Test-*` profile, one real
turn, an approval card, Stop, a resume after a restart, the / menu, the usage meter, and the model picker showing Opus 5.6 and Sonnet 5.6.

## User guide and changelog

No guide page changes (P8). `CHANGELOG.md`: rule 10.

## Files

206a owns `scripts/probe-models.ts` (new); adds one section to `docs/SDK-FACTS.md`.
206b owns `src/main/setups/argv.ts` (comment only) and `tests/argvSecrets.test.ts`; edits `package.json` and `package-lock.json` (rule 7), one line in
`docs/SDK-FACTS.md` and two in `CHANGELOG.md`. Both parts edit their own `STATUS.md` row and their line in `docs/DEVELOPMENT.md`.

## Done when

206a: the SDK-FACTS section and `scripts/probe-models.ts` landed, or the part is blocked with the reason named. 206b: tests, typecheck and build green, the mutation shown,
the smoke run, review by `dozer-reviewer` LAND, landed through a PR; then #155 closed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
