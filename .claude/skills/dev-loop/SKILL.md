---
name: dev-loop
description: Work through every approved slice part of waldo.Claunes.Agents whose dependencies are done - a Sonnet coder per part in its own worktree, an Opus review on each result, FIX rounds, serialised landings, refill as parts land. Use for "dev loop", "loop the specs", "code all approved slices", "run the queue", "/dev-loop", "/dev-loop parallel 3", "/dev-loop dry".
---

# Dev loop

You are the **session**, not an agent: you start `claunes-coder` and `claunes-reviewer` agents, react to their reports and decide.
Agents never spawn agents (decision 86). The queue is `node scripts/slice-queue.mjs` (decisions 108-111); the state is `docs/slices/STATUS.md`
on `origin/main`. Nothing is remembered across app restarts: a new `/dev-loop` recomputes everything.

## Arguments

- `/dev-loop` runs 1 part at a time (parallel 1).
- `/dev-loop parallel N` runs N parts at a time; N is clamped to 1..4, and you say so when it was clamped ("parallel clamped to 4").
- `/dev-loop dry` or `/dev-loop parallel N dry` prints the plan (the `next` output) and stops.
- Anything else: print the usage (`/dev-loop [parallel N] [dry]`) and stop.

## Before the first part

1. When `CLAUNES_AGENTS_SESSION=1` is set you run inside Claunes: the rules of CLAUDE.md "Working on Claunes from inside Claunes" apply to every
   agent prompt you write.
2. `git fetch origin`. All work bases on `origin/main`, never on a local `main` that has diverged.
3. Recreate a fresh detached worktree of `origin/main` at `../waldo.Claunes.Agents-wt/loop-base` (remove the old one first) and run
   `node scripts/slice-queue.mjs validate` in it. Errors: stop and report them.
4. `node scripts/slice-queue.mjs next --parallel N --json` in `loop-base` is the plan. With `dry`, print it and stop. Nothing to start: say why
   (the `waiting` reasons) and stop.
5. Tell waldo the plan and the cost in one line, for example "starts 17a, 19a: each a Sonnet coder plus an Opus review".
6. Tell waldo in one line that a slice another session is coding must have its STATUS row set to `in progress` on main, otherwise the loop may start it too.

## Starting a part

For part `<id>`: first `git fetch origin`, then run `git branch -a --no-merged origin/main` (branches already merged into `origin/main` have
landed and do not count) and `git worktree list --porcelain` (only worktrees whose branch is in that list count). If any such branch or worktree
that this loop did not create (not `loop-<id>` or `feat/loop-<id>`, not in your own part list) has a name containing the part id or `slice-<NN>`
(NN = the part's slice number), park the part as `blocked (branch <name> may be coding <id>)` and do not create anything. Otherwise create the worktree `../waldo.Claunes.Agents-wt/loop-<id>` on a new branch `feat/loop-<id>` from `origin/main`. An existing
folder or branch of that name: park the part as `blocked (worktree loop-<id> exists)`. Then copy `node_modules` into the worktree by platform (`node -p process.platform`):
on `darwin` `cp -c -R <repo>/node_modules <worktree>/node_modules` (APFS clone); on `win32` `cp -R <repo>/node_modules <worktree>/node_modules`
from Git Bash (`-c` is macOS-only; Git Bash's `cp` refuses it). Never `npm ci` instead: the copy keeps the native modules rebuilt for Electron.
Smoke ports are `9400 + 10*k` and `+1`, where `k` is the slot (0..3). Launch the `claunes-coder` agent in the background with exactly the prompt
below, filled in. Keep, per part: worktree, branch, slot, agent id, FIX round count (0), state `coding`.

Coder prompt template:

```
You are claunes-coder for part {id} of slice {slice} ("{title}"). Worktree {worktree}, branch {branch}, smoke ports {p1} and {p2}.
Spec: docs/slices/{file}, part {id} only. Follow .claude/agents/claunes-coder.md and the claunes-slice skill exactly: Red, Green,
the named mutation, smoke, commit, push your branch, STATUS row {id} = review (branch {branch}), then STOP. Do not land until told "land".
Owned: {owns}. Edits allowed: {edits} plus the shared one-line files. Running beside you: {others} — never touch their files or worktrees.
Never touch /Applications, ~/.claude, ~/.clauth, the real ~/.claunes, dist-next/ or the running app; never quit or kill it.
Set `CLAUNES_HOME` on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with `SMOKE_RESTART=<pid>`.
Do not run or touch the real keychain or the security command (decision 114).
Report: state (review|blocked), branch, sha, tests with Red evidence, mutation, smoke, manual steps for waldo, every P<n> you took.
```

## Events

React to agent reports one at a time:

| Report | Action |
|---|---|
| coder `review` | Launch `claunes-reviewer` (background) on the branch with: worktree, branch, sha, spec file and part, the coder's report quoted as unverified, and "Verdict first: LAND, FIX (list) or BLOCK". State `reviewing`. |
| coder `blocked` | Park: the question is the coder's question with its options. State `parked`. |
| reviewer `LAND` | No other part `landing`: message the coder "land" (the claunes-slice step 7 protocol: rebase on origin/main, checks, plain push to main, STATUS `done`), state `landing`. Otherwise state `land-queued`. |
| reviewer `FIX` | rounds < 2: message the coder the findings, rounds += 1, state `coding`. rounds = 2: park with "third FIX: <findings summary>". |
| reviewer `BLOCK` | Park with the reviewer's reason. |
| coder `landed` | Verify: `git fetch`, the part's commit is on `origin/main`, its STATUS row there is `done`, and the `CI` run on that sha (the Mac mini, Apple Silicon) passes: wait until it is `completed`, then read its `conclusion` (decisions 1442, 1501). Do not wait for `CI x64` (the Intel Mac) or `CI Windows`: note their run ids per part and watch them in the background. `CI` red: **stop starting new parts**, report it to waldo, let running parts finish to `review`. `CI` green: state `done`, start the landing of the next `land-queued` part, then refill. A red `CI x64` or `CI Windows` never stops the loop; both go into the End report. |
| coder fails to land (a rebase conflict it cannot resolve, a push rejected 3 times) | Park with its report. |

## Refill

Keep a `parked` set in the session. A parked part's `blocked (...)` row exists only on its own branch, so on `origin/main` it is still `todo`
and `next` would offer it again. After any part leaves the running set (done or parked): fetch, refresh `loop-base` to `origin/main`, run
`node scripts/slice-queue.mjs next --parallel N --running <ids in state coding|reviewing|landing|land-queued|parked> --json`
(parked ids included, so their files and `notWith` stay reserved), and start what it returns. Never start a parked id, even when `next` lists it.
A parked part's dependants stay waiting by construction (its row is not `done`).

## Parking

A parked part holds a slot until waldo answers. A parked part's coder commits STATUS `blocked (<why>)` on its branch and pushes the branch (never main). You keep the question. When every running id is parked
(nothing else is coding, reviewing or landing, whether or not `next` returns exit 2): ask all parked questions in one AskUserQuestion round (max 4 questions; more than 4:
list them all in prose and ask the 3 most blocking). With answers: relaunch those coders with the answer and continue the loop. Without answers
(waldo says stop): end. A part parked before its coder started has no branch; with waldo's go-ahead start it per Starting a part, otherwise drop it from the parked set.

## End

Report: parts landed (id, sha, `CI`), the `CI x64` and `CI Windows` results of every landed part (green, red with the first red sha, or still running, each with its run link), parts parked (id, question), parts still waiting and why, the agents used (the count of Sonnet and Opus runs),
and the manual steps the coders listed for waldo. Remove the `loop-base` worktree. Leave every part worktree in place and list them with one
`git worktree remove <path>` command each for waldo; the loop never removes a part worktree.

## Never

- Run a part whose row is not `todo` or `ready`; approve a spec.
- Push to main yourself (only a coder lands, after `LAND`); never force-push main; never run two landings at once.
- Exceed 4 parallel parts.
- Touch the running app, `/Applications`, `~/.claude` or `~/.clauth`.
- Spawn agents from inside an agent: agents report back, the session decides.
