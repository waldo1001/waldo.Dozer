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

## Mac Mini down for long

Jobs wait in the queue (decision 446). To use GitHub-hosted runners again (billed), set `runs-on: macos-15` in both workflows.

## Safety

- CI: fake SDK, scratch `CLAUNES_HOME`, the test copy stops only its own pid (`scripts/smoke.sh`). It never touches a Claunes app running on
  the Mac Mini or its `~/.claude`.
- Release: the Developer ID certificate and notary key are written to `RUNNER_TEMP` and a temporary keychain, which the
  `Clean up keychain` step deletes even when a step fails. The login keychain is only on the search list, never written to.
