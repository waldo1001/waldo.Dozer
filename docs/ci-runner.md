# CI runner: waldo's Mac Mini (decisions 444-446)

`ci.yml`, `release.yml` and `agents-bump.yml` run on a self-hosted GitHub Actions runner on the Mac Mini `waldomacmini2`, not on GitHub-hosted
runners: self-hosted jobs use no billed Actions minutes. `CI` can also run hosted (see "GitHub-hosted runners" below). Until the end of 2026
the runner was on `waldomacmini1`; that one stays online as a spare (see "The spare on waldomacmini1"). "The Mac Mini" below is `waldomacmini2`.

| What | Value |
|---|---|
| Runner name / labels | `macmini2-claunes` / `self-hosted,macOS,ARM64,claunes`; the workflows ask for `[self-hosted, claunes]` |
| Directory on the Mac Mini | `~/actions-runner-claunes` (auto-updates itself) |
| Process | LaunchAgent `actions.runner.waldo1001-waldo.Dozer.macmini2-claunes` as `waldo`, made by the runner's own `svc.sh`; no pm2 |
| Logs | `~/Library/Logs/actions.runner.waldo1001-waldo.Dozer.macmini2-claunes/` and `~/actions-runner-claunes/_diag/` |
| Registered to | this repo only (a personal account's runner serves one repository) |

It runs as `waldo` in his GUI session because the CI smoke launches the Electron test copy (decision 445); see "The GUI
session" below.

What the jobs need there: Homebrew `gh`, `git`, `jq` and `node` (`setup-node` brings Node 24), the Command Line Tools (`notarytool`, `stapler`,
`codesign`), and Rosetta for `sign-intel`. A LaunchAgent does not get the PATH of a login shell: `config.sh` writes the PATH it runs with to
`~/actions-runner-claunes/.path`, and the runner uses that. So run `config.sh` in a login shell (`zsh -l`), or edit `.path` and restart the runner.

## Operate (on the Mac Mini)

```bash
L=actions.runner.waldo1001-waldo.Dozer.macmini2-claunes
launchctl print gui/$(id -u)/$L | grep -E 'state|pid'                      # running?
launchctl kickstart -k gui/$(id -u)/$L                                     # restart (ends a running job)
launchctl bootout gui/$(id -u)/$L                                          # stop
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/$L.plist           # start
```

These work over SSH too, because they name the GUI session. Do not use `svc.sh start` over SSH: it loads the runner in the session it is run from.

From anywhere: `gh api repos/waldo1001/waldo.Dozer/actions/runners --jq '.runners[]|"\(.name) \(.status) \(.busy) \([.labels[].name]|join(","))"'`.

## The GUI session

The runner only works in waldo's GUI session (`launchctl print gui/$(id -u)` says `session = Aqua`). Outside it, the runner is still online and
takes jobs, but the smoke step fails: "could not hide the window of pid ..." and then `read-window.mjs` crashes on
`Cannot read properties of undefined (reading 'webSocketDebuggerUrl')`, because the test copy never opens a window.

A LaunchAgent loads at the GUI login, never at boot. Automatic login is on for `waldo` (System Settings > Users & Groups), so after a reboot the
runner comes back without anyone at the Mini. This needs FileVault off (`fdesetup status`). Never move the plist to `/Library/LaunchDaemons`.

`scripts/smoke.sh` hides its window through System Events. The first time, and possibly after a runner update, macOS asks on the Mini's screen whether
the runner's program may control System Events: click **Allow** (Screen Sharing). Until then the smoke says
`System Events did not answer within 10 s`; the window stays visible, the checks go on.

## The spare on waldomacmini1

`macmini-claunes` in `~/actions-runner-claunes` on `waldomacmini1`, pm2 process `claunes-ci-runner`, without the label `claunes`, so it gets no job. To
move the jobs back, when no job runs (ids from the runners list above; add first, so there is always a runner for the label):

```bash
R=repos/waldo1001/waldo.Dozer/actions/runners
OLD=$(gh api $R --jq '.runners[]|select(.name=="macmini-claunes").id'); NEW=$(gh api $R --jq '.runners[]|select(.name=="macmini2-claunes").id')
gh api -X POST $R/$OLD/labels -f 'labels[]=claunes' && gh api -X DELETE $R/$NEW/labels/claunes
```

Its pm2 daemon must also run in the GUI session of that Mac. That Mac runs the Jarvis services: change nothing in pm2 there outside a Jarvis session.

### Check that a Mac can sign

After a new Mac, a macOS update or a moved label, before the next release: `gh workflow run sign-check.yml -R waldo1001/waldo.Dozer`. It signs one
scratch file on the Mac that has the label, and publishes nothing.

On 2026-12-31 signing on waldomacmini2 (macOS 27.3) failed with `unable to build chain to self-signed root`: Apple's intermediate certificate in the
temporary keychain was not found. waldo installed `DeveloperIDG2CA.cer` in the System keychain there; the import step accepts a certificate that is
already installed.

### After an upgrade of node@22 on waldomacmini1

pm2 and everything it starts run from `/opt/homebrew/Cellar/node@22/<version>/bin/node`. `brew upgrade node@22`, also as part of another
`brew install`, deletes that file. What runs goes on, but macOS no longer knows the program and asks again whether it may control System Events.
Until someone answers, `scripts/smoke.sh` cannot hide its window and says `System Events did not answer within 10 s`. Seen on 2026-12-27.

In Terminal.app on `waldomacmini1`, when no job runs. It stops every pm2 service for about a minute:

```bash
grep -c 'Cellar/node' ~/.pm2/dump.pm2    # must print 0; if not, stop here and read below
pm2 kill
launchctl bootout gui/$(id -u)/com.waldo.jarvis.pm2
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.waldo.jarvis.pm2.plist
sleep 20
pm2 status    # every process online
```

- Not `launchctl kickstart`: macOS ties the loaded LaunchAgent to the old program and refuses the new one (`OS_REASON_CODESIGNING`).
- Not 0: a service names the deleted file as its program and will not start. After `pm2 kill`, replace that path in `~/.pm2/dump.pm2` by
  `/opt/homebrew/opt/node@22/bin/node`, which stays valid after an upgrade. That file can hold secrets: never print it.
- The next CI run makes macOS ask whether `node` may control System Events. Click **Allow** within two minutes.

## Register again (new Mac Mini, or after `config.sh remove`)

1. Download `actions-runner-osx-arm64-<V>.tar.gz` from github.com/actions/runner releases, check its SHA-256 against the release
   notes, unpack it into `~/actions-runner-claunes`.
2. Token (valid one hour): `gh api -X POST repos/waldo1001/waldo.Dozer/actions/runners/registration-token --jq .token`.
3. In a login shell: `./config.sh --url https://github.com/waldo1001/waldo.Dozer --token <token> --name macmini2-claunes --labels claunes --work _work --unattended`.
   Without the token in the process arguments: leave out `--token` and put it in the environment variable `ACTIONS_RUNNER_INPUT_TOKEN`.
4. `./svc.sh install && launchctl bootstrap gui/$(id -u) "$(cat .service)"`

Remove: `launchctl bootout gui/$(id -u)/$(basename "$(cat .service)" .plist)`, delete that plist, then `./config.sh remove --token <token>` with a token from
`gh api -X POST repos/waldo1001/waldo.Dozer/actions/runners/remove-token --jq .token`.

## Intel runner: Gunter's Mac (slice 53c)

Since decision 2247 nothing uses this runner by itself: `CI x64` runs on GitHub's `macos-26-intel`. It is only used by a manual start
with `-f runner=own` or `auto`.

It is a second self-hosted runner, on Gunter's Intel Mac (Electron is packaged for the build host's arch, so x64 needs an Intel Mac).

| What | Value |
|---|---|
| Runner name / labels | `gunter-mac-intel` / `self-hosted,macOS,X64,claunes-x64`; it must not carry `claunes` |
| Directory | `~/actions-runner-claunes-x64` |
| Process | as `gunterpeeters` in his GUI session through the runner's own `./svc.sh install && ./svc.sh start` (a LaunchAgent) |
| Download | `actions-runner-osx-x64-<V>.tar.gz` from github.com/actions/runner releases |

Register (on Gunter's Mac):

1. Download `actions-runner-osx-x64-<V>.tar.gz` from github.com/actions/runner releases, check its SHA-256 against the release notes
   (`shasum -a 256 <file>`), unpack it into `~/actions-runner-claunes-x64`.
2. waldo creates the token (valid one hour; needs repo admin):
   `gh api -X POST repos/waldo1001/waldo.Dozer/actions/runners/registration-token --jq .token`.
3. `./config.sh --url https://github.com/waldo1001/waldo.Dozer --token <token> --name gunter-mac-intel --labels claunes-x64 --work _work --unattended`
   Never `--labels claunes` (the Mac Mini's command above): that label would let this Mac take a job with the signing secrets.
4. `./svc.sh install && ./svc.sh start` (LaunchAgent as `gunterpeeters`; runs while he is logged in).

Jobs there can read Gunter's home folder (accepted). The x64 job gets no secret.

Offline: only a run started with `own` waits for it. `CI x64` is its own workflow and blocks nothing (never make it a required check), and
a release does not use this runner.

Safety: the x64 job gets no secret; the smoke uses a scratch `DOZER_HOME` and stops only its own pid.

## Agent bumps (slice 86)

`.github/workflows/agents-bump.yml` runs on this runner every weekday (Monday to Friday) at 05:00 UTC (06:00 Brussels in winter, 07:00 in summer) and on demand.
It finds newer stable versions of the three bundled agents (Claude Agent SDK, Codex, Copilot SDK), bumps one provider per branch
(`agents/<provider>-<version>`), runs the CI checks (the composite action `.github/actions/ci-checks`, shared with `ci.yml`) and that
provider's no-login probe, and opens one PR per provider with `gh` and `github.token`, as a draft when a check or the probe failed.
A PR opened with `github.token` does not start `ci.yml`; the PR body links the run instead. Nothing reaches the app before a merge (by
`bump-merge.yml` when every gate holds, else by waldo) and a release (decisions 6, 2600-2604). Needs `gh` on the runner (`command -v gh`).
The tripwire result (`tests/argvSecrets.test.ts`, a Claude bump only) is in the PR body and as one line in the job summary; a failed tripwire shows no red annotation or Vitest report on the run page (slice 87).

First time (M1, by waldo):

1. Settings > Actions > General > Workflow permissions: switch on "Allow GitHub Actions to create and approve pull requests"
   (the permission it needs is already in the workflow; today `can_approve_pull_request_reviews` is false).
2. On the Mac Mini: `command -v gh`.
3. Dry run (everything except push, PR and close; the log shows each PR body): `gh workflow run agents-bump.yml -f dry_run=true`
   and read it with `gh run view --log`.
4. Real run: `gh workflow run agents-bump.yml`.

Per bump PR: nothing by hand, unless it conflicts with main: nothing merges main into a Claude bump or a draft, so a person
does, or the PR of the next version replaces it (decision 2683). The bump autopilot starts the merge; a PR it leaves waits for waldo, with the reason.

Declining a version (decision 987): close the PR and keep its branch. `detect` sees the branch `agents/<provider>-<version>` and skips that
version (log line `already proposed: branch ... exists`), so it is not proposed again every day; a newer version opens a new PR. To
retry the same version, delete the branch first. A stale branch that `detect` did not see (it appeared after the check) makes the push
refuse: the job goes red and no PR opens.

The token (decision 984): the bump job checks out with `persist-credentials: false` and has no job-level `GH_TOKEN`; only the push step
(through `gh` as the git credential helper, nothing in argv or in a gitconfig) and the PR step get `github.token`. A claude bump runs
`tests/argvSecrets.test.ts` as its own step and row (the tripwire, decision 985); a failed tripwire makes the PR a draft.

## Mac Mini down for long

Jobs for `release.yml` and `agents-bump.yml` wait in the queue (decision 446): they stay on our own runners.
`CI` chooses by itself, see the next section: a public repo falls back to GitHub's runner when the Mac Mini is offline. A private
repo does not: start the run on GitHub's runner by hand (billed minutes):

```bash
gh workflow run ci.yml -f runner=hosted
```

## GitHub-hosted runners (slice 191)

Each of the three CI workflows starts with a job `pick` that chooses where the real job runs. The real job is `ci-mac` (`CI`), `build`
(`CI x64`) and `windows` (`CI Windows`); only `ci-mac` is a required check (decision 2071), `pick` is not.

`CI x64` and `CI Windows` always run hosted (decision 2247), also for a push or a pull request; only a manual start with `own` or `auto`
sends them to Gunter's machines. In `release.yml` the `intel` and `windows` jobs run hosted too; `publish` and `sign-intel` hold the
signing secrets and stay on the Mac Mini. The table is for `CI`:

| Started by | Private repo | Public repo |
|---|---|---|
| pull request from a fork | own | hosted |
| pull request from a branch of this repo | own | own when its runner is online, else hosted |
| push to main | own | own when its runner is online, else hosted |
| by hand, `auto` (the default) | own | own when its runner is online, else hosted |
| by hand, `own` | own | own |
| by hand, `hosted` | hosted (billed) | hosted |

"Own" is the self-hosted runner of that workflow; "hosted" is `macos-26` (`CI`), `macos-26-intel` (`CI x64`) and `windows-2025`
(`CI Windows`). "Online" is the runner's status, not whether it is busy: an online runner that is busy keeps the job in its queue.
`pick` runs on `ubuntu-latest`: free on a public repo; while the repo is private it costs at most a minute of billed Linux time per run.
The `pick` log says `runner: own` or `runner: hosted`.

A failed `pick` never passes CI (decision 2225): a skipped required check counts as passed, so the real job does not wait on `pick`
alone. It always runs after it (`if: ${{ !cancelled() }}`) and its first step fails at once, with the message "pick ended as
failure ...", when `pick` did not succeed. Only an explicit `own` from `pick` sends the job to our own runner; any other output,
also an empty one after a failed `pick`, gives the hosted label, so the red job starts on GitHub's runner (billed on a private
repo). To recover, fix the cause (GitHub status, billed Linux minutes) and run the workflow again.

By hand: `gh workflow run ci-x64.yml -f runner=hosted` (also `own`, or `auto`). A run started with `hosted` has its own concurrency
group, so it never cancels the run of the same branch on our runner. The signing jobs of `release.yml` and the agent bump stay on the Mac Mini.

On a public repo `pick` asks GitHub which runners are online (`GET /repos/{owner}/{repo}/actions/runners`). That needs the repository
permission Administration (read), which the workflow's own token cannot have. So there is a repository secret `RUNNER_STATUS_TOKEN`:

- A fine-grained personal access token of waldo, for the repository `waldo1001/waldo.Dozer` only, with the permission
  Administration: Read-only and nothing else. It can list the runners and cannot change anything. Only the `GH_TOKEN` line of `pick`
  uses it; the real job gets no secret, and GitHub does not pass secrets to pull requests from forks.
- Store it with `gh secret set RUNNER_STATUS_TOKEN -R waldo1001/waldo.Dozer`. Check it:
  `GH_TOKEN=<token> gh api repos/waldo1001/waldo.Dozer/actions/runners --jq '.runners[].name'` must print the three runner names.
- Renew it before it expires (the date is on github.com > Settings > Developer settings > Personal access tokens), and store the new
  one the same way. An expired or missing token does not break CI: `pick` then counts no online runner and a public repo runs hosted.

Before approving an outside pull request's run, read its changes under `.github/`, `scripts/`, `package.json` and `package-lock.json`,
and never approve a run whose diff names `self-hosted` or `RUNNER_STATUS_TOKEN`. A pull request can edit the workflow files, so the
approval setting, not the files, protects our machines.

### Go-live day (waldo does these by hand)

1. Before landing: create the token above and store it as `RUNNER_STATUS_TOKEN`. Before the proof run: agree to the billed minutes
   (the worst case, all three workflows at their timeout, is about $4.32 while the repo is private).
2. Wait until no job runs, then stop the three runners: Mac Mini `launchctl bootout` (see Operate); Gunter's Intel Mac `./svc.sh stop`;
   the runner service on Gunter's Windows PC. Settings > Actions > Runners must show all three offline.
3. Make the repo public. Then Settings > Actions > General: choose "Require approval for all external contributors", save, reload the
   page and check it is still selected.
4. Start the three runners again.
5. Check: open a small pull request from a branch. With the Mac Mini online the `pick` log of `CI` says `runner: own`; `CI x64` and `CI Windows` say
   `runner: hosted` (decision 2247). Stop the Mac Mini's runner (see Operate) and push to the pull request again: `CI`
   now says `runner: hosted` too and runs on its hosted image; start the runner again. Then have an account that is not a collaborator open a pull request from a fork:
   its runs wait for approval, and once approved every `pick` says `runner: hosted`. If any of this fails, stop the three runners
   again (step 2) and leave them off.

## Safety

- CI: fake SDK, scratch `DOZER_HOME`, the test copy stops only its own pid (`scripts/smoke.sh`). It never touches a Dozer app running on
  the Mac Mini or its `~/.claude`.
- Release: the Mac Mini runner reads the signing and notary secrets only through the environment `release` (jobs `publish` and `sign-intel`, slice 223; the manual `Sign check` reads only the certificate).
- Release: the Developer ID certificate and notary key are written to `RUNNER_TEMP` and a temporary keychain, which the
  `Clean up keychain` step deletes even when a step fails. The login keychain is only on the search list, never written to.
