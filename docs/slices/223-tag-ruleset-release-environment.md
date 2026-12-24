---
slice: 223
title: Tag ruleset and protected release environment
parts: 223
depends: 191
owns.223: tests/releaseEnvironment.test.ts
edits.223: .github/workflows/release.yml, .claude/skills/dozer-release/SKILL.md, docs/ci-runner.md
---

# Slice 223: Tag ruleset and protected release environment

`queued`. Depends on: 191 (done). Decisions: 444, 1416, 2030, 2247, 2600-2613 (2610, 2611, 2613). Owns: see the frontmatter.
First slice of the autonomous bump path (2612): nothing else of 224-230 relies on the App or a release by the operator before this has landed
and waldo has applied M1-M3.

## Goal

Only waldo (Repository admin) and, later, the Dozer GitHub App (2601) can create, move or delete a `v*` tag, and the signing and notary secrets
are readable only by the jobs of `release.yml` that sign, through a protected environment `release`. Today anyone with write access can push a
`v*` tag, which starts `release.yml` with the signing secrets, and every workflow of the repo can read those secrets.
Out of scope: the App itself (228), pre-release and promote (229), anything in the app.

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The repo has two rulesets, both on branches: 29719454 `main needs waldo (decision 2030)` and 29719455 `slice-claims` | `gh api repos/waldo1001/waldo.Dozer/rulesets` | No tag ruleset exists: M2 adds it |
| 29719454 bypass: only `RepositoryRole` 5 (admin), mode `always`; rules deletion, non_fast_forward, pull_request (1 approval, code owners), required check `ci-mac` (integration 15368) | `gh api repos/waldo1001/waldo.Dozer/rulesets/29719454` | 228 asks waldo to add the App in `pull_request` mode; this slice does not touch it |
| No environment exists | `gh api repos/waldo1001/waldo.Dozer/environments` (empty) | M1 creates `release` |
| Repo secrets: `MACOS_CERT_P12`, `MACOS_CERT_PASSWORD`, `NOTARY_ISSUER`, `NOTARY_KEY_ID`, `NOTARY_KEY_P8`, `RUNNER_STATUS_TOKEN` | `gh secret list` | The five signing and notary ones move to `release`; `RUNNER_STATUS_TOKEN` stays (used by `ci.yml:52`, `ci-x64.yml:52`, `ci-windows.yml:50`) |
| `release.yml` reads the signing secrets only in jobs `publish` and `sign-intel`; `intel` and `windows` use no secret | `.github/workflows/release.yml` steps `Import signing certificate`, `Build, sign and notarize`, `Sign and notarize` | Only those two jobs get `environment: release` |
| `release.yml` runs on `push` of `v*` tags and on `workflow_dispatch` with input `tag` | `release.yml` `on:` | The environment's deployment policy must allow tags `v*` and the branch `main` (a dispatch runs with the ref it was started on) |
| `NOTARY_APPLE_ID`, `NOTARY_TEAM_ID`, `NOTARY_PASSWORD` are referenced but not set | `release.yml` step `Build, sign and notarize`; `gh secret list` | Nothing to move for them; the references stay |
| `tests/ciWorkflow.test.ts` reads `release.yml` as text and is owned by slice 191 | `tests/ciWorkflow.test.ts` | New assertions go in a new file `tests/releaseEnvironment.test.ts` |

## Behaviour

1. `.github/workflows/release.yml`: jobs `publish` and `sign-intel` get `environment: release` (one line each, directly under `runs-on`). Jobs
   `intel` and `windows` get no environment. Nothing else in the jobs changes.
2. The header comment of `release.yml` gets two lines: `# Slice 223 (decision 2611): publish and sign-intel run in the protected environment release, which holds the`
   and `# signing and notary secrets; only the admin role and the Dozer GitHub App may create, move or delete a v* tag (tag ruleset).`
3. `.claude/skills/dozer-release/SKILL.md` gets a section `## Tag and environment protection (slice 223)` with: the tag ruleset name
   `v* tags: admin and the Dozer App only (decision 2611)`, the environment name `release`, the five secrets it holds, and the failure
   `publish fails at Import signing certificate with "MACOS_CERT_P12 is not set"` -> the job did not get the environment or the secret was not moved.
4. `docs/ci-runner.md`: one line under the release section naming the environment `release` and that the Mac Mini runner reads the
   signing secrets only through it.
5. Before coding, the coder checks M1 and M2 with `gh api repos/waldo1001/waldo.Dozer/environments/release` (exit 0) and
   `gh api repos/waldo1001/waldo.Dozer/rulesets --jq '.[] | select(.target=="tag") | .name'` (prints the ruleset name). If either is missing,
   the part ends `blocked (223: waldo's M1/M2 not applied)`.

## Interfaces

```yaml
  publish:
    runs-on: [self-hosted, claunes]
    environment: release
```

## Decisions

Followed: 2610, 2611, 2613. waldo's answers of 2026-12-23 (decisions 2620-2621):
- P1 (decision 2620) No required reviewers on `release` (a reviewer gate would stop the autonomous release of 2608); protection comes from the tag ruleset and the deployment policy.
- P2 (decision 2621) The deployment policy allows the branch `main` and the tags `v*` (so `workflow_dispatch -f tag=...` from main keeps working).

## Tests (Red first)

- `tests/releaseEnvironment.test.ts`: read `release.yml` as text, cut it into jobs by the two-space job keys; assert `publish` and `sign-intel` contain `environment: release`.
- same file: assert `intel` and `windows` contain no `environment:` line.
- same file: assert every `secrets.MACOS_` and `secrets.NOTARY_` reference sits in a job that has `environment: release`.
- **Mutation:** remove `environment: release` from `sign-intel`: the third test fails ("secrets.MACOS_CERT_P12 in job sign-intel without environment release"). Restore.

## Smoke

No app change: `npm test`, `npm run typecheck`. The real check is the next release (M3).

## Manual steps for waldo

- M1 Environment: Settings > Environments > New environment `release`. Deployment branches and tags: `Selected branches and tags`, add branch `main` and tag `v*`.
  No required reviewers, no wait timer. Add environment secrets `MACOS_CERT_P12`, `MACOS_CERT_PASSWORD`, `NOTARY_KEY_P8`, `NOTARY_KEY_ID`, `NOTARY_ISSUER`
  with the same values (`scripts/setup-release-secrets.sh` writes them; run it with the environment flag or paste them). Then delete the five repo-level copies.
- M2 Tag ruleset: the JSON in the PR description of this slice, `gh api -X POST repos/waldo1001/waldo.Dozer/rulesets --input tag-ruleset.json`
  (or Settings > Rules > Rulesets > New tag ruleset). The App bypass entry is added in 228 once the App exists.
- M3 The next release (by hand, `dozer-release`) shows `publish` and `sign-intel` with `environment: release` and succeeds.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: `tests/releaseEnvironment.test.ts`. Edits: `release.yml` (two `environment` lines, two comment lines), the release skill section, one line of `docs/ci-runner.md`.

## Done when

README rules, `STATUS.md` row, M1 and M2 checked, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
