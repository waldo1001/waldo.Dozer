---
name: dev-loop
description: Work through every approved slice part of waldo.Dozer whose dependencies are done - a Sonnet coder per part in its own worktree, an Opus review on each result, FIX rounds, serialised landings, refill as parts land. Use for "dev loop", "loop the specs", "code all approved slices", "run the queue", "/dev-loop", "/dev-loop 252" (only that slice), "/dev-loop parallel 3", "/dev-loop dry".
---

# Dev loop

You are the **session**, not an agent: you start `dozer-coder` and `dozer-reviewer` agents, react to their reports and decide.
Agents never spawn agents (decision 86). The queue is `node scripts/slice-queue.mjs` (decisions 108-111); the state is `docs/slices/STATUS.md`
on `origin/main`. Claims and blocked notes are not in it: they live in `claims.md` on the branch `slice-claims` (slice 181), and `next` and
`validate` read them from `origin/slice-claims` and lay them over STATUS. Nothing is remembered across app restarts: a new `/dev-loop` recomputes everything.

## Arguments

- `/dev-loop` runs 1 part at a time (parallel 1).
- `/dev-loop <slice>` (for example `/dev-loop 252`) runs only that slice (decision 2752): its parts one after the other, then the loop ends.
  No part of another slice starts, also not when it is free. The slice is a number, not a part id; it takes no `parallel`, because the parts of one slice wait for each other.
- `/dev-loop parallel N` runs N parts at a time; N is clamped to 1..4, and you say so when it was clamped ("parallel clamped to 4").
- `/dev-loop dry`, `/dev-loop <slice> dry` or `/dev-loop parallel N dry` prints the plan (the `next` output) and stops.
- Anything else: print the usage (`/dev-loop [<slice> | parallel N] [dry]`) and stop.

## Before the first part

1. When `DOZER_SESSION=1` is set (until waldo has switched to Dozer, M5, also `CLAUNES_AGENTS_SESSION=1`) you run inside Dozer: the rules of CLAUDE.md "Working on Dozer from inside Dozer" apply to every
   agent prompt you write.
2. `git fetch origin` (it fetches `origin/slice-claims` too, which `next` and `validate` read). All work bases on `origin/main`, never on a local `main` that has diverged.
3. Recreate a fresh detached worktree of `origin/main` at `../waldo.Dozer-wt/loop-base` (remove the old one first) and run
   `node scripts/slice-queue.mjs validate` in it. Errors: stop and report them.
4. `node scripts/slice-queue.mjs next --parallel N --json` in `loop-base` is the plan. With `dry`, print it and stop. Nothing to start: say why
   (the `waiting` reasons) and stop. With a slice named: `node scripts/slice-queue.mjs next --slice <slice> --json`, here and in every refill. It exits 1 with
   `unknown slice: <slice>` when no spec has that number. When neither `start` nor `waiting` names a part, its parts are done, blocked, in review or claimed: say which.
5. Tell waldo the plan and the cost in one line, for example "starts 17a, 19a: each a Sonnet coder plus an Opus review".
6. Every part is claimed with `slice-queue.mjs claim`, which writes its line to `slice-claims`; a part claimed elsewhere is skipped. A claim older than 2 days
   is free again, and `next` lists it (`stale claim: <id> (<who>, since <date>)`): say so in the plan line. The commands `claim` and `release`
   are the same as before; only where they write changed, so a loop that was already running keeps working. `unblock` is new.

## Starting a part

For part `<id>`: first `git fetch origin`, then run `git branch -a --no-merged origin/main` (branches already merged into `origin/main` have
landed and do not count; a branch `fix/<digits>-<slug>` and its worktree do not count either, the number is that of an issue, decision 2736) and `git worktree list --porcelain` (only worktrees whose branch is in that list count). If any such branch or worktree
that this loop did not create (not `loop-<id>` or `feat/loop-<id>`, not in your own part list) has a name containing the part id or `slice-<NN>`
(NN = the part's slice number), park the part as `blocked (branch <name> may be coding <id>)` and do not create anything. An existing
folder or branch `loop-<id>` or `feat/loop-<id>`: park the part as `blocked (worktree loop-<id> exists)`. These two parks happen before any claim: they are kept in the
session's `parked` set only, and there is no row to release.

Then **claim it**: `node scripts/slice-queue.mjs claim <id> --branch feat/loop-<id>` (decisions 1532-1538). It writes
the line `in progress (since <YYYY-MM-DD>, <who>, branch feat/loop-<id>)` to `claims.md` on the branch `slice-claims`; the push is the lock.
  Nothing is pushed to main.
- Exit `3` (stdout `taken <id>: <state cell>`): another session or person holds the part. Do not park it, do not create anything; drop it from this round and refill.
- Exit `1` (stderr: `unknown part`, `git user.name is not set`, `push rejected 3 times`, `claims: origin/slice-claims not found`, a fetch error): stop starting parts and report the message to waldo.
- Exit `0`: `git fetch origin`, then create the worktree `../waldo.Dozer-wt/loop-<id>` on a new branch `feat/loop-<id>` from `origin/main`. Then copy `node_modules` into the worktree by platform (`node -p process.platform`):
on `darwin` `cp -c -R <repo>/node_modules <worktree>/node_modules` (APFS clone); on `win32` `cp -R <repo>/node_modules <worktree>/node_modules`
from Git Bash (`-c` is macOS-only; Git Bash's `cp` refuses it). Never `npm ci` instead: the copy keeps the native modules rebuilt for Electron.
Smoke ports are `9400 + 10*k` and `+1`, where `k` is the slot (0..3). Launch the `dozer-coder` agent in the background with exactly the prompt
below, filled in. Keep, per part: worktree, branch, slot, agent id, FIX round count (0), state `coding`.

Coder prompt template:

```
You are dozer-coder for part {id} of slice {slice} ("{title}"). Worktree {worktree}, branch {branch}, smoke ports {p1} and {p2}.
Spec: docs/slices/{file}, part {id} only. Follow .claude/agents/dozer-coder.md and the dozer-slice skill exactly: Red, Green,
the named mutation, smoke, commit, push your branch, then STOP. Do not touch STATUS.md until told "land". Do not land before then.
The part is already claimed for you (`slice-queue.mjs claim`, the line is on the branch `slice-claims`): do not claim it again.
Owned: {owns}. Edits allowed: {edits} plus the shared one-line files. Running beside you: {others} — never touch their files or worktrees.
Never touch /Applications, ~/.claude, ~/.clauth, the real ~/.dozer, dist-next/ or the running app; never quit or kill it.
Set `DOZER_HOME` on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with `SMOKE_RESTART=<pid>`.
Do not run or touch the real keychain or the security command (decision 114).
Report: state (review|blocked), branch, sha, tests with Red evidence, mutation, smoke, manual steps for waldo, every P<n> you took.
```

## Events

React to agent reports one at a time:

| Report | Action |
|---|---|
| coder `review` | Launch `dozer-reviewer` (background) on the branch with: worktree, branch, sha, spec file and part, the coder's report quoted as unverified, and "Verdict first: LAND, FIX (list) or BLOCK". State `reviewing`. |
| coder `blocked` | Park: the question is the coder's question with its options. State `parked`. The coder already ran `release <id> --blocked "<why>"`; verify after `git fetch origin` that `claims.md` on `origin/slice-claims` has a `blocked (...)` line for it (`git show origin/slice-claims:claims.md`) and run it yourself when it has not. |
| reviewer `LAND` | No other part `landing`: message the coder "land" with the reviewer's verdict and findings quoted (the dozer-slice step 7 protocol: row `done`, rebase on origin/main, checks, push the branch, `gh pr create` with `## Review`, wait for the check of workflow `CI` on the PR with `gh pr checks <n> --json workflow,bucket` until its `bucket` is `pass`, then for waldo the coder reports `ready to merge` and this session runs `gh pr merge <n> --rebase --delete-branch --admin` itself (agents are denied `--admin`), for a collaborator the coder runs `--auto` (dozer-slice step 7.5); `pending` or no `CI` entry yet: poll again, only `fail`/`cancel` fails; a `gh` hint to remove the worktree or delete the local branch is not run: the merge stands, `worktree-done.mjs` removes the worktree after `landed`), state `landing`. Otherwise state `land-queued`. A red `codex-protocol` (a PR that changes Codex code or the pin) is treated like a red `CI`: the coder pins (dozer-slice step 7.4), and `dozer-reviewer` reads the pin diff before the part lands. |
| reviewer `FIX` | rounds < 2: message the coder the findings, rounds += 1, state `coding`. rounds = 2: park with "third FIX: <findings summary>" (see Parking). |
| reviewer `BLOCK` | Park with the reviewer's reason (see Parking). |
| coder `ready to merge <url>` (waldo's loop: agents are denied `gh pr merge --admin`) | This session checks once more that the `CI` entry of `gh pr checks <n> --json workflow,bucket` is `pass`; when `gh pr diff <n> --name-only` names one of the paths of dozer-slice step 7.4, the entry named `codex-protocol` of `gh pr checks <n> --json name,bucket` must be `pass` too. Not `pass`: the coder gets "land" again. Then it runs `gh pr merge <n> --rebase --delete-branch --admin` itself (decision 2038) and goes on as coder `landed`; a `gh` hint to remove the worktree or delete the local branch is not run. Not mergeable (main moved, a conflict): message the coder "land" again (at most 3 rounds, then park it with the error). |
| coder `landed` | Verify: `git fetch`, the PR is merged (`gh pr view <n> --json state,mergeCommit`), the part's commit is on `origin/main` and its STATUS row there is `done` (the next write to `slice-claims` drops its line). Do NOT wait for the `CI` run on main (decision 1541): watch it in the background, together with `CI x64` and `CI Windows`, and note their run ids per part. `CI` on main red: **stop starting new parts**, report it to waldo, let running parts finish to `review`. State `done`, remove the part's worktree from the main checkout with `node <worktree>/scripts/worktree-done.mjs <worktree>` (decision 2745; `stays: <reason>`: leave it, the reason goes into the End report), start the landing of the next `land-queued` part (landings stay one at a time), then refill. A red `CI x64` or `CI Windows` never stops the loop; both go into the End report. Judge `CI Windows` by its job (decision 2753): `gh run view <run id> --json jobs --jq '.jobs[] | select(.name=="windows") | .conclusion'`, never by the run's own `conclusion`: the job has `continue-on-error: true`, so a run whose tests failed still ends `success`. |
| coder `awaiting approval <url>` (a collaborator's loop: main needs waldo's approval, decisions 2030-2032) | State `awaiting-approval`. It does not hold the landing slot: start the landing of the next `land-queued` part. On every refill, and once more before the End report, check `gh pr view <n> --json state,mergeCommit`: `MERGED` goes on as coder `landed`; `CLOSED` parks it with "PR closed without merge"; a conflict GitHub reports on the PR sends the coder "land" again (dozer-slice step 7 from 1). |
| coder fails to land (`landing failed: CI on PR <url>`, not mergeable after 3 rounds, a rebase conflict it cannot resolve) | Park with its report (see Parking). The PR stays open for waldo. |

## Refill

Keep a `parked` set in the session. A parked part's line on `slice-claims` is `blocked (...)` and never expires, so `next` does not offer it, but
the set keeps its files and `notWith` reserved. After any part leaves the running set (done or parked): fetch, refresh `loop-base` to `origin/main`, run
`node scripts/slice-queue.mjs next --parallel N --running <ids in state coding|reviewing|landing|land-queued|awaiting-approval|parked> --json`
(parked ids included, so their files and `notWith` stay reserved), and start what it returns. With a slice named, `next --slice <slice> --running <the same ids> --json`:
nothing outside that slice is started, whatever else is free. Parked questions (Parking) and End stay as they are. Never start a parked id, even when `next` lists it.
A parked part's dependants stay waiting by construction (its row is not `done`). A part another session claimed has an `in progress` line on `slice-claims` and `next` skips it.

## Parking

A parked part holds a slot until waldo answers. A part that stops is `blocked (<why>)` on `slice-claims`, never only on its branch: a coder that stops runs
`node scripts/slice-queue.mjs release <id> --blocked "<why>"` itself; for a reviewer `BLOCK`, a third `FIX` or a failed landing you run the same command
(the same git user and host as the claim, so you are the owner). A branch it pushed stays for waldo. You keep the question. When every running id is parked
(nothing else is coding, reviewing or landing, whether or not `next` returns exit 2): ask all parked questions in one AskUserQuestion round (max 4 questions; more than 4:
list them all in prose and ask the 3 most blocking). With answers: relaunch those coders with the answer and continue the loop. The line on `slice-claims` is still `blocked (...)` and `claim` refuses it (exit 3):
run `node scripts/slice-queue.mjs unblock <id>` (anyone may), then `slice-queue.mjs claim <id> --branch feat/loop-<id>` again before the relaunch.
Without answers (waldo says stop): end. A part parked before its coder started has no branch; with waldo's go-ahead start it per Starting a part, otherwise drop it from the parked set.

## End

Parts in `awaiting-approval` do not keep the loop alive: when nothing else is coding, reviewing, landing or queued and `next` offers nothing, check each of them one last time (see Events) and end.

Report: parts landed (id, sha, `CI`), parts awaiting waldo's approval (id, PR link), the `CI x64` and `CI Windows` results of every landed part (green, red with the first red sha, or still running, each with its run link; `CI Windows` by its job `windows`, see Events), parts parked (id, question), parts still waiting and why, the agents used (the count of Sonnet and Opus runs),
and the manual steps the coders listed for waldo. Remove the `loop-base` worktree. The worktree of a landed part is already gone (see Events); list every part worktree that is
still there with its reason: not landed, or what `worktree-done.mjs` said. For a part that awaits approval, give the
command `node <worktree>/scripts/worktree-done.mjs <worktree>` to run after the merge. Never `git worktree remove --force`.

## Never

- Run a part whose row is not `todo` or `ready`; approve a spec.
- Push to main yourself (only a coder lands, through a pull request, after `LAND`; claims go to `slice-claims`, never to main); never force-push main or `slice-claims`; never run two landings at once.
- Exceed 4 parallel parts.
- Touch the running app, `/Applications`, `~/.claude` or `~/.clauth`.
- Spawn agents from inside an agent: agents report back, the session decides.
