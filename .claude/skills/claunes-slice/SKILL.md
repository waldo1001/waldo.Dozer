---
name: claunes-slice
description: Complete one development slice of waldo.Claunes.Agents autonomously (Sonnet) - read the slice spec, decisions and SDK facts, test first, implement, smoke-test the built app with Test-* profiles, update STATUS and README, commit on main. Use when asked to "do slice NN", "take the next slice", "continue the slices" or "implement <slice name>".
---

# Claunes slice workflow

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
the first runnable row in slice order whose dependencies are `done`; it reads the frontmatter of the specs, decision 108). If you picked it yourself, set your row to `in progress (<your session name>)` and push that one-line change
first, so parallel sessions do not take the same slice. If you were assigned a slice, skip this.

## 2. Red

Write the tests listed in the spec under `tests/` before any implementation. Run `npm test`; they must fail for the
right reason (missing module or wrong behaviour, not a syntax error). Tests use only temp dirs via `CLAUNES_HOME`,
fixture folders you create, and `tests/fakes/fakeSdk.ts`. No test reads `~/.claude` or starts a real `claude`.

A test that relies on POSIX file modes, mkfifo, /bin/sh, a unix socket or a '/'-literal path passes on Windows or carries it.skipIf/describe.skipIf(process.platform === 'win32') with a comment saying why. Never add a line to tests/windows-known-failures.txt (decision 1302).

## 3. Green

Implement the files the spec names, with the interfaces it gives. Reuse the foundations table in the README. Keep
contracts add-only. Replace your comment line in `src/main/ipc/index.ts` when the spec says to register a group.
Run `npm test`, `npm run typecheck`, `npm run build` until all pass.

## 4. Mutate

Break one rule in your implementation on purpose (invert a condition, drop a field) and confirm a test fails; restore
it. Do this at least once per slice; name the mutation in the commit message body.

## 5. Smoke

Run the spec's smoke section against the built app with `CLAUNES_HOME` pointing at a scratch folder:
`CLAUNES_HOME=$(mktemp -d) SMOKE_KEEP=1 scripts/smoke.sh <port>` (use the port you were assigned, or 9333). Then drive it through the DevTools protocol
(`scripts/read-window.mjs` reads text; for calls, connect to the page's WebSocket and `Runtime.evaluate` an
`await window.claunes.<group>.<method>(...)` expression, with `awaitPromise: true`). Use only `Test-*` profile names.
The real `~/.claude` may be read through the default profile; never log in, log out, sync MCP servers into it, or
change its settings during a smoke test. Kill the app afterwards and delete the scratch folder. Steps that need
waldo's browser login go in the final message under "Manual steps for waldo". Set `CLAUNES_HOME` on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with `SMOKE_RESTART=<pid>`.

On Windows (`node -p process.platform` is `win32`, slice 117) `scripts/smoke.sh` and `scripts/build-app-copy.sh` do not run. Build with
`node scripts/build-windows.mjs` (`builds\<stamp>\win-unpacked`) and smoke with `CLAUNES_HOME=$(mktemp -d) node scripts/smoke-windows.mjs latest <port>`:
it launches a minimised TEST COPY with a scratch `--user-data-dir`, prints the window text and stops its own child. It has no `SMOKE_KEEP`:
for steps driven through the DevTools protocol, launch `builds\<stamp>\win-unpacked\Claunes Agents.exe` yourself with
`--remote-debugging-port=<port> --user-data-dir=<scratch>\electron-user-data` and `CLAUNES_HOME=<scratch> CLAUNES_TEST_COPY=1 CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1`
on the same command (the env `smoke-windows.mjs` sets), and stop only that pid. A spec smoke step that is Mac-only (keychain, `/Applications`,
a unix socket) is not run on Windows: list it in the report as "not run on Windows" for the Mac CI or waldo.

## 6. Stop conditions

Stop and report, with the question, the options and your recommendation, when:
- a decision is needed that `DECISIONS.md` does not cover;
- an SDK or CLI behaviour differs from `docs/SDK-FACTS.md` (record what you found there first, marked "observed");
- a file outside your ownership needs more than the one-line changes the README allows;
- the smoke step needs a login.
A stopped slice is marked `blocked (<reason>)` in `STATUS.md` and committed.

## 7. Review, then land (decisions 43 and 86)

A slice lands only after `claunes-reviewer` (Opus) returned `LAND` on the branch. As `claunes-coder` you stop after step 6 with
the branch pushed and `STATUS.md` at `review (branch <name>)`, and do the landing below only when relaunched or messaged
with "land". `FIX` findings come back to you as a relaunch; fix, commit, push the branch, stop again.


1. Update `docs/slices/STATUS.md` (your row: `done`), `README.md` (what the app does now and what to try), and append
   any decision the spec told you to record. Commit with title `Slice NN: <name>` and a body listing the tests, the
   mutation and the smoke result.
2. `git fetch origin && git rebase origin/main`. Other slices land at the same time, so conflicts on the shared files
   are normal: keep both sides' lines, in order (`STATUS.md` rows, `src/main/ipc/index.ts`, `src/main/index.ts`,
   `README.md`, `package.json`). For `package-lock.json`, take main's version and run `npm install`.
3. `npm test && npm run typecheck && npm run build` on the rebased tree.
4. `git push origin HEAD:main`. If it is rejected because main moved, repeat from step 2. Never force-push.
   Do not check out main: in a worktree it is checked out elsewhere.

## 8. Final message

Lead with the slice state (done or blocked), then: tests added, smoke result, manual steps for waldo, and the next
slices now unblocked according to the README waves.
