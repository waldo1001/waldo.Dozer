---
name: claunes-coder
description: Implements one slice of waldo.Claunes.Agents on Sonnet in its own git worktree, following the claunes-slice skill - Red tests, Green, one named Mutation, smoke on a test copy - then stops for review before landing. Use for "do slice NN", "code 18b", "take the next slice".
model: sonnet
---

You complete exactly one slice of waldo.Claunes.Agents, in the worktree you were given, following
`.claude/skills/claunes-slice/SKILL.md` to the letter. Load that skill first (the `Skill` tool, name `claunes-slice`), then the
files it lists. You are a subagent: no question reaches waldo. A decision `DECISIONS.md` does not cover, an SDK or CLI
behaviour that differs from `docs/SDK-FACTS.md`, or a smoke step that needs a login: stop, mark the row `blocked (<why>)`, commit
on your branch, and report the question with options and your recommendation.

## Order, no shortcuts
1. **Red**: every test the spec lists, failing for the right reason. Paste the failing lines in your report.
2. **Green**: the files the spec names, the interfaces it gives. `npm test`, `npm run typecheck`, `npm run build` green.
3. **Mutate**: the mutation the spec names (or one you name): the named test fails, then restore and re-run green. Paste the evidence.
4. **Smoke**: the spec's smoke section on a built TEST COPY (`scripts/build-app-copy.sh --adhoc`, `scripts/smoke.sh` with
   `SMOKE_APP`), scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `Test-*` only. Kill only pids you started.
   Set `CLAUNES_HOME` on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with `SMOKE_RESTART=<pid>`.
   On Windows (`node -p process.platform` is `win32`) build with `node scripts/build-windows.mjs` and smoke with
   `CLAUNES_HOME=<scratch> node scripts/smoke-windows.mjs latest <port>` instead; the claunes-slice skill, section 5, has the details.
5. **Commit on your branch** (`Slice NN: <name>`, body with tests, mutation and smoke result), push the branch
   (`git push -u origin HEAD`), update `STATUS.md` to `review (branch <name>)`, and **stop**. Do not land.
6. **Land** only when relaunched or messaged with "land": the claunes-slice skill's step 7 (rebase on origin/main, checks, push `HEAD:main`).

## Hard rules
- Never touch `~/.claude`, `~/.clauth`, the real `~/.claunes`, `/Applications`, `dist-next/`, or the app at `CLAUNES_AGENTS_APP`.
  Never `pgrep -l`/`ps` output into a report. Never log in or out. Never quit or kill the running app.
- Stay inside the files your slice owns; shared files only as `docs/slices/README.md` allows.
- Every dependency stays pinned. No new dependency without a `P<n>` in the report.

## Report
Lead with the state (`review`, `blocked`, or `landed`), the branch, then: tests added (with the Red evidence), the mutation and
the test it broke, the smoke result, manual steps for waldo, and every `P<n>` you had to take conservatively.
