---
name: dozer-slice
description: Complete one development slice of waldo.Dozer autonomously (Sonnet) - read the slice spec, decisions and SDK facts, test first, implement, smoke-test the built app with Test-* profiles, update STATUS and docs/DEVELOPMENT.md, land through a PR. Use when asked to "do slice NN", "take the next slice", "continue the slices" or "implement <slice name>".
---

# Dozer slice workflow

You are completing exactly one slice from `docs/slices/`. Nothing else. Another session may be doing another slice
at the same time in its own worktree; stay inside the files your slice owns.

## 1. Load context (always, in this order)

1. `DECISIONS.md`: every rule. A choice not covered there is not yours to make (step 6).
2. `docs/SDK-FACTS.md`: verified SDK and CLI facts, with line numbers in `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts`.
   Build only on facts listed there or verified by you in this session.
3. `docs/slices/README.md`: waves, file ownership, shared-file rules, foundations.
4. Your slice file `docs/slices/NN-*.md`, and `docs/slices/STATUS.md`.
5. `CLAUDE.md` of the repo.

Pick the slice: the argument names it; otherwise run `node scripts/slice-queue.mjs next` (the first part of its `start:` line:
the first runnable row in slice order whose dependencies are `done`; it reads the frontmatter of the specs, decision 108).

**Claim it before Red** (decisions 1532-1538), unless the prompt says the part was claimed for you (the `/dev-loop` does that):
`node scripts/slice-queue.mjs claim <id> --branch <branch>`. It fetches `origin`, writes one line
`in progress (since <YYYY-MM-DD>, <who>, branch <branch>)` for the part to `claims.md` on the branch `slice-claims` (slice 181) and pushes it there; the push is the lock.
Nothing is written to main: its ruleset takes only pull requests.
`<who>` is `git config user.name` + `@` + the short host name. Exit codes: `0` claimed (stdout `claimed <id>: <line>`); `3` taken (stdout
`taken <id>: <state cell>`, someone else holds it and it is not 2 days old): stop, take another part, never code it; `1` an error on stderr
(`unknown part <id>`, `git user.name is not set`, `push rejected 3 times`, `claims: origin/slice-claims not found`, fetch failed): stop and report; `64` bad usage. A claim older than
2 days is free again. After exit `0`, `git fetch origin` and create (or rebase) your branch from `origin/main`. The command pushes to the `origin` of the repo it runs in.

## 2. Red

Write the tests listed in the spec under `tests/` before any implementation. Run `npm test`; they must fail for the
right reason (missing module or wrong behaviour, not a syntax error). Tests use only temp dirs via `DOZER_HOME`,
fixture folders you create, and `tests/fakes/fakeSdk.ts`. No test reads `~/.claude` or starts a real `claude`.

A test that relies on POSIX file modes, mkfifo, /bin/sh, a unix socket or a '/'-literal path passes on Windows or carries it.skipIf/describe.skipIf(process.platform === 'win32') with a comment saying why. Never add a line to tests/windows-known-failures.txt (decision 1302).

## 3. Green

Implement the files the spec names, with the interfaces it gives. Reuse the foundations table in docs/slices/README.md. Keep
contracts add-only. Replace your comment line in `src/main/ipc/index.ts` when the spec says to register a group.
Run `npm test`, `npm run typecheck`, `npm run build` until all pass.

## 4. Mutate

Break one rule in your implementation on purpose (invert a condition, drop a field) and confirm a test fails; restore
it. Do this at least once per slice; name the mutation in the commit message body.

## 5. Smoke

Run the spec's smoke section against the built app with `DOZER_HOME` pointing at a scratch folder:
`DOZER_HOME=$(mktemp -d) SMOKE_KEEP=1 scripts/smoke.sh <port>` (use the port you were assigned, or 9333). Then drive it through the DevTools protocol
(`scripts/read-window.mjs` reads text; for calls, connect to the page's WebSocket and `Runtime.evaluate` an
`await window.dozer.<group>.<method>(...)` expression, with `awaitPromise: true`). Use only `Test-*` profile names.
The real `~/.claude` may be read through the default profile; never log in, log out, sync MCP servers into it, or
change its settings during a smoke test. Kill the app afterwards and delete the scratch folder. Steps that need
waldo's browser login go in the final message under "Manual steps for waldo". Set `DOZER_HOME` on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with `SMOKE_RESTART=<pid>`.

On Windows (`node -p process.platform` is `win32`, slice 117) `scripts/smoke.sh` and `scripts/build-app-copy.sh` do not run. Build with
`node scripts/build-windows.mjs` (`builds\<stamp>\win-unpacked`) and smoke with `DOZER_HOME=$(mktemp -d) node scripts/smoke-windows.mjs latest <port>`:
it launches a minimised TEST COPY with a scratch `--user-data-dir`, prints the window text and stops its own child. It has no `SMOKE_KEEP`:
for steps driven through the DevTools protocol, launch `builds\<stamp>\win-unpacked\Dozer.exe` yourself with
`--remote-debugging-port=<port> --user-data-dir=<scratch>\electron-user-data` and `DOZER_HOME=<scratch> DOZER_TEST_COPY=1 DOZER_FAKE_SDK=1 DOZER_FAKE_LOGIN=1`
on the same command (the env `smoke-windows.mjs` sets), and stop only that pid. A spec smoke step that is Mac-only (keychain, `/Applications`,
a unix socket) is not run on Windows: list it in the report as "not run on Windows" for the Mac CI or waldo.

## 6. Stop conditions

Stop and report, with the question, the options and your recommendation, when:
- a decision is needed that `DECISIONS.md` does not cover;
- an SDK or CLI behaviour differs from `docs/SDK-FACTS.md` (record what you found there first, marked "observed");
- a file outside your ownership needs more than the one-line changes the README allows;
- the smoke step needs a login.
A stopped slice is marked `blocked (<reason>)` on the branch `slice-claims` with `node scripts/slice-queue.mjs release <id> --blocked "<why>"` (exit `0`
released; `3` stdout `claimed by <who>` (the claim is someone else's, only the owner releases, `--force` overrides) or `not claimed <id>: <cell>` (`claims.md` holds no claim line for it); `1` an error on stderr), never as a commit of
`STATUS.md` on your branch. A blocked line never expires; `node scripts/slice-queue.mjs unblock <id>` (anyone may) frees it.

## 7. Review, then land through a pull request (decisions 43, 86, 1535-1539)

A slice reaches `main` only after `dozer-reviewer` (Opus) returned `LAND` on the branch, and only through a pull request. As
`dozer-coder` you stop after step 6 with the branch pushed and **no `STATUS.md` edit** (the line on `slice-claims` stays the claim), and do the
landing below only when relaunched or messaged with "land"; that message carries the reviewer's verdict and findings. `FIX` findings come
back to you as a relaunch; fix, commit, push the branch, stop again.

1. Set your row in `docs/slices/STATUS.md` to `done (see git log: Slice NN)`, update `docs/DEVELOPMENT.md` (what the app does now and what to try), carry out the spec's `## User guide and
   changelog` section: edit the named `docs/user` page and add the named line under `## Unreleased` in `CHANGELOG.md` (on a rebase
   conflict there keep both sides' lines). A spec written before slice 152 has no such section: add one line when the slice changes
   something the user sees, and edit the page that covers it. Append any decision the spec told you to record. Commit with title `Slice NN: <name>` and a body listing the tests, the mutation and the
   smoke result. `git fetch origin && git rebase origin/main`. Other slices land at the same time, so conflicts on the shared files are
   normal: keep both sides' lines, in order (`STATUS.md` rows, `src/main/ipc/index.ts`, `src/main/index.ts`, `docs/DEVELOPMENT.md`, `package.json`).
   A conflict on your own STATUS row resolves to your `done` line alone, never two rows.
   For `package-lock.json`, take main's version and run `npm install`. Then `npm test && npm run typecheck && npm run build` on the rebased tree.
2. Push the branch: `git push origin HEAD:feat/loop-<id>` (your branch is `feat/loop-<id>` in the loop; use your own branch name by hand).
   After a rebase of a branch you already pushed, `git push --force-with-lease origin HEAD:feat/loop-<id>`: only your own branch, never any other ref.
3. `gh pr create --base main --head <branch> --title "Slice NN: <name>" --body-file <file>`. The body has `## Review` (the verdict and findings
   exactly as given in the "land" message), `## Tests`, `## Mutation`, `## Smoke`, and ends with
   `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
4. Wait for the check of the workflow named `CI` (the Mac mini; `CI x64` and `CI Windows` are not waited for, and never select by the job name
   `build`, all three have one): `gh pr checks <n> --json workflow,bucket` until the entry whose `workflow` is `CI` has `bucket` `pass`.
   No `CI` entry yet (`gh pr checks` exits non-zero or prints nothing) or `bucket` `pending`: wait and poll again. Only `bucket` `fail` or `cancel` is a failure: report `landing failed: CI on PR <url>` and stop.
   A PR that changes `src/main/codex/`, `src/main/sessions/codex/`, `src/main/archive/codexReplay.ts`, `docs/codex-protocol/` or
   `scripts/lib/codexProtocol.mjs` (decision 2655) also needs the entry named `codex-protocol` of `gh pr checks <n> --json name,bucket`
   to be `pass` (no such entry yet or `pending`: wait and poll again). `fail`: read the job's log. `codex-protocol: the protocol changed`:
   run `node scripts/codex-protocol.mjs pin` in the worktree, commit only `docs/codex-protocol/` as `Codex protocol pin for <slice>`,
   push the branch and stop for review of that diff. When the log lists `unknown files:`, `pin` does not remove them: remove a file your own slice
   added and push; for any other file report `landing failed: codex-protocol on PR <url>` and stop. Any other failure, or `cancel`: report
   `landing failed: codex-protocol on PR <url>` and stop.
5. Check your role: `gh repo view --json viewerPermission --jq .viewerPermission`.
   - `ADMIN` (waldo; he bypasses the ruleset on main, decision 2030): do not merge yourself (the auto-mode check denies an agent
     `gh pr merge --admin`). Report `ready to merge` with the PR URL and stop; the parent session (waldo's, or the `/dev-loop` session)
     runs `gh pr merge <n> --rebase --delete-branch --admin` (decision 2038: without `--admin` a ruleset that wants a code-owner review
     refuses his own PR; `--admin` also skips a red `CI`, so step 4 is the only CI gate and is never skipped). Not mergeable (main moved,
     a conflict): the parent sends "land" again, back to 1, at most 3 rounds, then report and stop.
   - Anything else (a collaborator; main needs waldo's approval, decisions 2030 and 2031): `gh pr merge <n> --auto --rebase --delete-branch`,
     never a plain merge and never `--admin`. Then read `gh pr view <n> --json state --jq .state`:
     `MERGED` (nothing was required yet, so GitHub merged at once) goes on to 6 as `landed`; `OPEN` reports `awaiting approval` with
     the PR URL and stops: GitHub merges it once waldo approves and `CI` passes. When the `--auto` call itself fails (auto-merge is
     not enabled on the repo), report `landing failed: gh pr merge --auto was refused on PR <url>` with its message and stop.
     When GitHub later reports a conflict on the PR, a new "land" message sends you back to 1.
   Never push to `main` directly and never force-push it. Do not check out main: in a worktree it is checked out elsewhere.
   After the merge `gh` may print a worktree cleanup hint (`git worktree remove`, `git branch -D`) or a local-branch warning: do not run it. The merge stands.
   Once the PR is `MERGED`, the session that merged it or saw it merged removes the worktree: the parent session after `ready to merge`, the `/dev-loop` session in the loop,
   otherwise you. In the main checkout: `node <worktree>/scripts/worktree-done.mjs <worktree>` (decision 2745). With `awaiting approval`, put that command in the report, to run after the merge. It checks that nothing is lost and takes the build output along. `stays: <reason>` (exit 1): leave the
   worktree and put the reason in the report; never `git worktree remove --force`.
6. Report `landed`, the PR URL and the merged sha (or `ready to merge` or `awaiting approval` and the PR URL, see 5).

## 8. Final message

Lead with the slice state (done or blocked), then: tests added, smoke result, manual steps for waldo, and the next
slices now unblocked according to the README waves.
