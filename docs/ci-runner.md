# CI runner: waldo's Mac Mini (decisions 444-446)

`ci.yml` and `release.yml` run on a self-hosted GitHub Actions runner on the Mac Mini (`waldomacmini1`), not on GitHub-hosted
`macos-15`: self-hosted jobs use no billed Actions minutes. Modelled on waldo.Jarvis (`docs/ci-runner-runbook.md` there).

| What | Value |
|---|---|
| Runner name / labels | `macmini-claunes` / `self-hosted,macOS,ARM64,claunes`; the workflows ask for `[self-hosted, claunes]` |
| Directory on the Mac Mini | `~/actions-runner-claunes` (runner v2.338.2, auto-updates itself) |
| Process | pm2 `claunes-ci-runner` as `waldo`, beside the Jarvis services; `pm2 save` keeps it across reboots |
| Registered to | this repo only (a personal account's runner serves one repository; the Jarvis runner cannot take these jobs) |

It runs as `waldo` in his GUI session because the CI smoke launches the Electron test copy (decision 445); see "The GUI
session after a reboot" below.

## Operate (on the Mac Mini)

```bash
pm2 status                       # claunes-ci-runner online?
pm2 restart claunes-ci-runner    # runner shows offline in Settings → Actions → Runners
pm2 logs claunes-ci-runner
```

From anywhere: `gh api repos/waldo1001/waldo.Claunes.Agents/actions/runners --jq '.runners[]|"\(.name) \(.status) \(.busy)"'`.

## The GUI session after a reboot

The runner only works when the pm2 daemon runs in waldo's GUI session (`Aqua`). Outside it, the runner is still online and
takes jobs, but the smoke step fails: "could not hide the window of pid ..." and then `read-window.mjs` crashes on
`Cannot read properties of undefined (reading 'webSocketDebuggerUrl')`, because the test copy never opens a window. Seen on
2026-11-13 after a reboot (three red runs on main, fixed by the restart below).

How it is set up to start in the GUI session:

- pm2 starts from the LaunchAgent `~/Library/LaunchAgents/com.waldo.jarvis.pm2.plist` (`pm2 resurrect`, `RunAtLoad`). A
  LaunchAgent loads at the GUI login, never at boot, so it must stay a LaunchAgent and never move to `/Library/LaunchDaemons`.
- Automatic login is on for `waldo` (System Settings > Users & Groups > Automatically log in as), so after a reboot the GUI
  login and the LaunchAgent come without anyone at the Mini. This needs FileVault off (`fdesetup status`).
- After a reboot, run no `pm2` command over SSH before the Mini has logged in: when the daemon is not running, any `pm2`
  command starts it in the session it runs in, and an SSH session is not the GUI session.

Fix, in Terminal.app on the Mini (Screen Sharing, not SSH; `launchctl managername` there prints `Aqua`). It stops the Jarvis
services for a few seconds:

```bash
pm2 kill
pm2 resurrect
pm2 status    # every process online
```

Then rerun the failed job: `gh run rerun <run id> --failed`.

## Register again (new Mac Mini, or after `config.sh remove`)

1. Download `actions-runner-osx-arm64-<V>.tar.gz` from github.com/actions/runner releases, check its SHA-256 against the release
   notes, unpack it into `~/actions-runner-claunes`.
2. Token (valid one hour): `gh api -X POST repos/waldo1001/waldo.Claunes.Agents/actions/runners/registration-token --jq .token`.
3. `./config.sh --url https://github.com/waldo1001/waldo.Claunes.Agents --token <token> --name macmini-claunes --labels claunes --work _work --unattended`
4. `pm2 start ~/actions-runner-claunes/run.sh --name claunes-ci-runner --interpreter bash --cwd ~/actions-runner-claunes --restart-delay 5000 --max-restarts 20 && pm2 save`

Remove: `./config.sh remove --token <token>`, then `pm2 delete claunes-ci-runner && pm2 save`.

## Intel runner: Gunter's Mac (slice 53c)

The x64 legs (`ci-x64.yml`, and `build-x64`/`sign-x64`/`publish-x64` in `release.yml`) run on a second self-hosted runner on Gunter's Intel Mac (Electron is packaged for the
build host's arch, so x64 needs an Intel Mac).

| What | Value |
|---|---|
| Runner name / labels | `gunter-intel-claunes` / `self-hosted,macOS,X64,claunes-x64`; it must not carry `claunes` |
| Directory | `~/actions-runner-claunes-x64` |
| Process | as `gunterpeeters` in his GUI session through the runner's own `./svc.sh install && ./svc.sh start` (a LaunchAgent) |
| Download | `actions-runner-osx-x64-<V>.tar.gz` from github.com/actions/runner releases |

Register (on Gunter's Mac):

1. Download `actions-runner-osx-x64-<V>.tar.gz` from github.com/actions/runner releases, check its SHA-256 against the release notes
   (`shasum -a 256 <file>`), unpack it into `~/actions-runner-claunes-x64`.
2. waldo creates the token (valid one hour; needs repo admin):
   `gh api -X POST repos/waldo1001/waldo.Claunes.Agents/actions/runners/registration-token --jq .token`.
3. `./config.sh --url https://github.com/waldo1001/waldo.Claunes.Agents --token <token> --name gunter-intel-claunes --labels claunes-x64 --work _work --unattended`
   Never `--labels claunes` (the Mac Mini's command above): that label would let this Mac take `sign-x64`, the job with the signing secrets.
4. `./svc.sh install && ./svc.sh start` (LaunchAgent as `gunterpeeters`; runs while he is logged in).

Jobs there can read Gunter's home folder (accepted). The x64 jobs get no secret: `build-x64` builds an unsigned app and uploads it,
the Mac Mini signs, notarizes and adds it to the release.

Offline (decision 549, amends 464): x64 is optional. `CI x64 (optional)` is its own workflow: its check stays pending and blocks nothing
(never make it a required check). A release is published with the arm64 assets; `publish-x64` adds the intel zip once this runner has
built it. GitHub cancels a run queued 24 hours; then re-run `gh workflow run release.yml -f tag=vX.Y.Z` (assets are replaced) when the runner is back.

Safety: the x64 jobs get no secret; the smoke uses a scratch `CLAUNES_HOME` and stops only its own pid.

## Agent bumps (slice 86)

`.github/workflows/agents-bump.yml` runs on this runner every Monday at 05:00 UTC (06:00 Brussels in winter, 07:00 in summer) and on demand.
It finds newer stable versions of the three bundled agents (Claude Agent SDK, Codex, Copilot SDK), bumps one provider per branch
(`agents/<provider>-<version>`), runs the CI checks (the composite action `.github/actions/ci-checks`, shared with `ci.yml`) and that
provider's no-login probe, and opens one PR per provider with `gh` and `github.token`, as a draft when a check or the probe failed.
A PR opened with `github.token` does not start `ci.yml`; the PR body links the run instead. Nothing reaches the app until waldo merges
and releases (decision 6). Needs `gh` on the runner (`command -v gh`).
The tripwire result (`tests/argvSecrets.test.ts`, a Claude bump only) is in the PR body and as one line in the job summary; a failed tripwire shows no red annotation or Vitest report on the run page (slice 87).

First time (M1, by waldo):

1. Settings > Actions > General > Workflow permissions: switch on "Allow GitHub Actions to create and approve pull requests"
   (the permission it needs is already in the workflow; today `can_approve_pull_request_reviews` is false).
2. On the Mac Mini: `command -v gh`.
3. Dry run (everything except push, PR and close; the log shows each PR body): `gh workflow run agents-bump.yml -f dry_run=true`
   and read it with `gh run view --log`.
4. Real run: `gh workflow run agents-bump.yml`.

Per bump PR: do the checklist in its body, merge, release with `claunes-release` when it suits.

Declining a version (decision 987): close the PR and keep its branch. `detect` sees the branch `agents/<provider>-<version>` and skips that
version (log line `already proposed: branch ... exists`), so it is not proposed again every Monday; a newer version opens a new PR. To
retry the same version, delete the branch first. A stale branch that `detect` did not see (it appeared after the check) makes the push
refuse: the job goes red and no PR opens.

The token (decision 984): the bump job checks out with `persist-credentials: false` and has no job-level `GH_TOKEN`; only the push step
(through `gh` as the git credential helper, nothing in argv or in a gitconfig) and the PR step get `github.token`. A claude bump runs
`tests/argvSecrets.test.ts` as its own step and row (the tripwire, decision 985); a failed tripwire makes the PR a draft.

## Mac Mini down for long

Jobs wait in the queue (decision 446). To use GitHub-hosted runners again (billed), set `runs-on: macos-15` in all three workflows (`ci.yml`, `release.yml`, `agents-bump.yml`).

## Safety

- CI: fake SDK, scratch `CLAUNES_HOME`, the test copy stops only its own pid (`scripts/smoke.sh`). It never touches a Claunes app running on
  the Mac Mini or its `~/.claude`.
- Release: the Developer ID certificate and notary key are written to `RUNNER_TEMP` and a temporary keychain, which the
  `Clean up keychain` step deletes even when a step fails. The login keychain is only on the search list, never written to.
