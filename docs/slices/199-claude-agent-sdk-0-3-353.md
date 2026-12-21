# Slice 199: Claude Agent SDK 0.3.353

Source: bump PR https://github.com/waldo1001/waldo.Dozer/pull/141 (0.3.349 -> 0.3.353, bundled CLI 2.1.349 -> 2.1.353). Earlier slices of this kind: 183, 184.

## The fact

`tests/argvSecrets.test.ts` ("the SDK mapping this model mirrors") pins SDK 0.3.349 and fails on 0.3.353, by design (decision 980): a person must re-read the
SDK's command-line mapping before a bump lands, because decision 80 (no secret in process arguments) rests on it.

## Evidence

- Run https://github.com/waldo1001/waldo.Dozer/actions/runs/50733559702 , job `bump (claude)`: `expected '0.3.353' to be '0.3.349'`. The test stops there, so its seven `sdk.mjs` strings are unchecked on 0.3.353.
- The same run: 8447 other tests, typecheck, build, package, bundle check and smoke pass; the argv-secrets probe passes (no secret on the command line).
- `ci.yml` does not exclude this test, so merging #141 as it is turns main's CI red.
- The changelogs of 0.3.350 to 0.3.353 show no breaking change for Dozer.

## What must change

1. Re-read `sdk.mjs` and `sdk.d.ts` 0.3.353 against 0.3.349 in a scratch install; add the section to `docs/SDK-FACTS.md`.
2. Bump `package.json` and `package-lock.json` to exactly 0.3.353; update the version and the strings in `tests/argvSecrets.test.ts` and the comment in `src/main/setups/argv.ts`.
3. Rerun `scripts/probe-local-compact.ts` on 2.1.353: the CLI changed auto-compact "with telemetry off", and `src/main/local/env.ts` is built on a formula measured on 2.1.349 (`docs/SDK-FACTS.md`, "Context window on a custom endpoint").
4. Check a Local model account: with `ANTHROPIC_AUTH_TOKEN` and a custom base URL the CLI now sends `x-api-key` only from `ANTHROPIC_API_KEY`, `apiKeyHelper` or a custom header. Ollama expects the bearer header; a server that wants `x-api-key` would answer 401.
   Also read the CLI 2.1.352 change: auto mode blocks a recursive delete that its safety check flags, even when an ask rule covers it (Dozer offers auto mode).
5. `CHANGELOG.md`: the new version, and the fixes a user notices (resumed chats keeping their earlier conversation, fewer unexpected sign-outs).
6. waldo's live check on a test copy (the list in #141). Close #141 when the slice lands.

## Open for waldo

- The target: exactly 0.3.353, or a newer version if one is out when the slice starts.
