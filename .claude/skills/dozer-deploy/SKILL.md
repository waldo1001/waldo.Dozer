---
name: dozer-deploy
description: Install or update Dozer on this Mac from the signed GitHub release (or a local build) and verify it. Use for "deploy", "install", "update my Mac", "put the latest version on", "roll back to X.Y.Z", or "try my local build".
---

# Deploy Dozer on this Mac

`scripts/deploy.sh` does the work (decisions 81 and 82). It downloads the release with `gh`, verifies it,
stages it under `builds/release-<version>/`, moves the previous `/Applications/Dozer.app` to the Trash, installs the new
one and opens it. It never kills a process and never overwrites a running bundle: when a copy runs from `/Applications` it stops
with exit 3 and the instruction to quit and rerun.

## Pick the source
| Request | Command |
|---|---|
| latest release (default) | `scripts/deploy.sh` |
| specific version / rollback | `scripts/deploy.sh --version X.Y.Z` (uses the staged `builds/release-X.Y.Z` when it exists) |
| unreleased local changes | `scripts/deploy.sh --local` (Developer ID signed from source, not notarized; it removes **every** `builds/release-*` stage afterwards, the rollback one included: one holding only our own signed `Dozer.app` is deleted, the rest go to the Trash) |
| a downloaded zip | `scripts/deploy.sh --zip <file>` (checks the sibling `.sha256`) |

Add `--no-launch` to skip opening the app, `--dry-run` to see the plan (`would trash`, `would delete`, `would quit`, `would install`, `would launch`),
`--prune-only` to trim old `builds/release-*` folders.

On an Intel Mac (`uname -m` = `x86_64`) `deploy.sh` downloads the `-intel` zip and stages under `mac/`. `--zip` installs whatever zip it is given, and a Rosetta shell on Apple Silicon also reports `x86_64`.

The release path refuses to install unless the SHA-256 matches, the signature is from team 92A2K3Q7NH, Gatekeeper accepts it as
notarized and (when `--version` was given) the bundle's version matches. Never bypass a failed check; report it.

## Inside a Dozer session (`DOZER_SESSION=1`, until waldo has switched to Dozer (M5) also `CLAUNES_AGENTS_SESSION=1`)
**Never pass `--quit`**: quitting the app ends this very session. Run the script without it. When a copy runs from the target, the
script stages the verified bundle and exits 3 with the quit-and-rerun line, not an open line:
`Dozer is running from <target>. Quit it (Cmd+Q; ...), then run: scripts/deploy.sh --version X.Y.Z`. Relay that to waldo.
The install happens only on that rerun, and when this session runs inside the `/Applications` copy itself the rerun has to come
from Terminal after quitting (the session ends with the app). After the install the script prints the `open` command
(`open "/Applications/Dozer.app"`) when it did not launch; the session resumes in the new copy. Never `kill`, `pkill` or
`osascript ... quit` the app yourself.

## Outside a session
`--quit` is allowed: the script asks the app politely once and waits up to 60 s (the app may show its quit guard, decision 22).
Tell the user beforehand that Dozer restarts. If it is still running after 60 s the script exits 3; do not force it.

## Run
Network (`gh` logged in) and the keychain are needed: run it outside the sandbox. Never run it with `--dest` pointing anywhere but
`/Applications` for a real install; tests and slices use a scratch `--dest` and `--builds-dir`.

## Verify and report
```sh
defaults read "/Applications/Dozer.app/Contents/Info.plist" CFBundleShortVersionString
codesign -dv "/Applications/Dozer.app" 2>&1 | grep TeamIdentifier
spctl -a -vv -t exec "/Applications/Dozer.app"   # release installs: source=Notarized Developer ID
```
Report the installed version, whether the app was launched or the open command was printed, and that the previous version is in the
Trash. Do not run `pgrep -l` or `ps` into the report.
