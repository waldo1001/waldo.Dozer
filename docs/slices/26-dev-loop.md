---
slice: 26
title: Dev loop
parts: 26a, 26b
depends: 18a, 18b
notWith:
owns.26a: scripts/slice-queue.mjs, scripts/lib/sliceQueue.mjs, scripts/lib/sliceQueue.d.mts, tests/sliceQueue.test.ts, tests/sliceQueueCli.test.ts, tests/fixtures/slices/**
edits.26a: CLAUDE.md, README.md, docs/slices/STATUS.md
owns.26b: .claude/skills/dev-loop/**, docs/slices/TEMPLATE.md, tests/devLoopSkill.test.ts, tests/sliceSpecs.test.ts
edits.26b: docs/slices/17-right-panel.md, docs/slices/19-account-extensions.md, docs/slices/21-session-tabs.md, docs/slices/24-terminal.md, docs/slices/25-spaces-sidebar-order-and-collapse.md, docs/slices/27-usage-meter.md, docs/slices/28-handover-followups.md, docs/slices/29-session-history.md, docs/slices/README.md, docs/slices/STATUS.md, .claude/skills/claunes-slice/SKILL.md, .claude/agents/claunes-spec.md, CLAUDE.md, DECISIONS.md, tests/workflowFiles.test.ts
---

# Slice 26: Dev loop

`now`, approved by waldo on 2026-11-05 (his request, D1–D4 below answered in the grill). Two parts, **in order**: **26a** the queue engine
(a dependency-free Node script with tests), **26b** the `dev-loop` skill, the spec frontmatter in the template, and the frontmatter backfill
of the open specs. Depends on 18a and 18b (the harness and the role agents of decision 86). Decisions: 43, 45, 86, and D1–D4 below.

## Goal

waldo types `/dev-loop` or `/dev-loop parallel 3` in a Claunes session on this repo. The session works through every **approved** slice part
whose dependencies are done, in slice order: a `claunes-coder` (Sonnet) per part in its own worktree, a `claunes-reviewer` (Opus) on each
result, FIX rounds, landing one at a time, and a refill as soon as a part lands. Parts that need waldo are parked; their questions come back
in one batch. The loop ends when nothing more can run.

**Out of scope:** writing or approving specs (the loop never starts a `blocked (not approved yet)` part), releasing (`claunes-release`),
deploying, cancelling running agents, and resuming a loop across app restarts (a new `/dev-loop` recomputes everything from `STATUS.md`).

## Verified against the code (2026-11-05, origin/main `9f5b598`)

| Fact | Where | Consequence |
|---|---|---|
| Dependencies are free text, inconsistent: "02, 03, 04 merged", "spaces (decisions 77, 78), decision 88", "after 21 if released first; waldo's release", "probe M1 by waldo" | spec headers, `docs/slices/README.md` table | The loop cannot parse them: D1 adds a strict frontmatter block |
| Sub-parts are not rows in `STATUS.md`: `17 Right panel` is one row for 17a/17b/17c, `19 Account extensions` one row for 19a/b/c | `docs/slices/STATUS.md` | 26b splits open slices into one row per part |
| STATUS states in use: `todo`, `ready (M1 done)`, `in progress (…)`, `review (branch …)`, `done`, `done (sha)`, `done (see git log: …)`, `blocked (not approved yet)`, `blocked (<why>)` | STATUS.md | The parser takes the first word of the state cell; `todo` and `ready` are runnable, `done` is done, anything else is neither |
| Open specs on main: 17 (ready), 19 (todo), 21 (not approved, no row), 25 (not approved, no row). `24-terminal.md` exists only uncommitted in another session's checkout | `git ls-tree origin/main docs/slices` | 26b backfills 17, 19, 21, 25. A spec without frontmatter is reported and skipped, never guessed |
| Done slices 01–23 have STATUS rows and no frontmatter | | A `depends` entry is satisfied by a STATUS row whose state is `done`; no frontmatter needed for done slices |
| Shared files every slice may touch under the README one-line rules: `src/shared/contracts.ts` (add-only), `src/main/ipc/index.ts`, `src/shared/ipc.ts`, `docs/slices/STATUS.md`, `DECISIONS.md`, `docs/SDK-FACTS.md`, `README.md`, `CLAUDE.md`, `docs/HANDOFF.md`, `docs/slices/README.md` | `docs/slices/README.md` "Shared files" | These are exempt from the parallel-overlap check; every other owned or edited path counts |
| Node 24.22 is installed; scripts use `#!/usr/bin/env node` ESM `.mjs` (`scripts/read-window.mjs`); no YAML parser is a dependency | `node --version`, `package.json` | The engine is plain `.mjs`, no new dependency; the frontmatter grammar is line-based, not YAML |
| Shell scripts are tested by spawning them on scratch dirs (`tests/buildAppCopyScript.test.ts`, `tests/deployScript.test.ts`) | | Same pattern for the CLI test |
| Claude Code skill names: lowercase letters, digits and hyphens only | Agent Skills naming rule | The command is `/dev-loop`, not `/dev_loop` |
| The role agents exist: `.claude/agents/claunes-coder.md` (sonnet), `claunes-reviewer.md` (opus), `claunes-spec.md`; agents never spawn agents (decision 86) | | The loop runs in the **session**: it is a skill, not an agent |
| `claunes-coder` stops after pushing its branch with STATUS `review (branch …)` and lands only when told "land" | `.claude/agents/claunes-coder.md`, `claunes-slice` step 7 | The loop drives exactly that protocol |

## Decisions (waldo, 2026-11-05; number them when 26b lands, after the highest number in `DECISIONS.md` of origin/main **and** of the main checkout `/Users/waldo/SourceCode/Community/waldo.Claunes.Agents` (another session numbers decisions there before pushing; never reuse a number))

| Id | Decision |
|---|---|
| D1 | Every open spec starts with a frontmatter block (grammar below): `parts`, `depends`, `notWith`, `owns.<part>`, `edits.<part>`. State stays in `STATUS.md`, one row per part. The template requires the block; a test validates every spec on `main`. |
| D2 | A part that stops (a coder question, a reviewer `BLOCK`, a smoke step needing waldo, a third FIX) is parked as `blocked (<why>)` on its branch; the loop keeps running parts that don't depend on it. Parked questions are asked in one batch when nothing else can run, or at the end. |
| D3 | At most **2 FIX rounds** per part; a third `FIX` parks it. |
| D4 | `/dev-loop` runs 1 part at a time; `/dev-loop parallel N` runs N, clamped to 1..4. Parallel parts never overlap in owned or edited files (shared files exempt) and never sit on each other's `notWith`. Landings are serialised: one coder lands at a time. |

## Frontmatter grammar (D1)

The file starts with a line `---`, then `key: value` lines, then a line `---`. Nothing else may precede it. Blank lines inside are allowed.

| Key | Value | Rule |
|---|---|---|
| `slice` | the slice number as written in the file name, e.g. `17` | required; must equal the file name's `NN` |
| `title` | free text | required |
| `parts` | comma list of part ids, e.g. `17a, 17b, 17c` | optional; default `[<slice>]`. Order is execution order: part *k* depends on part *k-1* |
| `depends` | comma list of part ids (`14c`) or slice ids (`20`) | optional, may be empty. Applies to the **first** part. A slice id is done when every STATUS row of that slice is `done` |
| `notWith` | comma list of part or slice ids | optional. Never run alongside these (symmetric) |
| `owns.<part>` | comma list of repo-relative paths or globs (`**`, `*`, `{a,b}` allowed) | required for every part |
| `edits.<part>` | same | optional. Files of others this part edits |

Ids match `^\d{2}[a-z]?$`. Whitespace around values is trimmed; an empty value is an empty list. An unknown key, a duplicate key, a malformed id, a
missing `owns.<part>` or an `owns`/`edits` key for a part not in `parts` is an error.

## 26a: the queue engine

### Files

`scripts/lib/sliceQueue.mjs` (pure functions, ESM, JSDoc types, no imports beyond `node:fs`/`node:path`), `scripts/slice-queue.mjs` (CLI,
`#!/usr/bin/env node`, executable), `tests/sliceQueue.test.ts`, `tests/sliceQueueCli.test.ts`, fixtures under `tests/fixtures/slices/`.

### Interfaces (`scripts/lib/sliceQueue.mjs`)

```js
/** @typedef {{ slice: string, title: string, parts: string[], depends: string[], notWith: string[],
 *              owns: Record<string,string[]>, edits: Record<string,string[]>, file: string }} SliceSpec */
/** @typedef {{ id: string, state: 'todo'|'ready'|'in_progress'|'review'|'done'|'blocked'|'other', raw: string }} StatusRow */

export function parseFrontmatter(text, fileName)        // → { spec: SliceSpec|null, errors: string[] }; null spec + no error when the file has no frontmatter
export function parseStatus(markdown)                    // → StatusRow[]; one per table row whose first cell starts with an id (`^\d{2}[a-z]?\b`)
export function loadRepo(slicesDir)                      // → { specs: SliceSpec[], status: StatusRow[], noFrontmatter: string[], errors: string[] }
                                                         //   reads every `NN-*.md` (not README/STATUS/TEMPLATE/99-*) and STATUS.md
export function validate(repo)                           // → string[] errors (see rules)
export function globsOverlap(a, b)                       // → boolean (see rule 6)
export function nextParts(repo, { running = [], limit = 1 }) // → { start: string[], waiting: { id: string, reason: string }[] }
```

### Rules

1. **Row id of a part:** the STATUS row whose id equals the part id; a single-part slice may use the slice id (`20` for `parts: 20`).
2. **State** is the first word of the state cell, lower-cased: `todo`, `ready` → runnable; `done` → done; `in` (progress) → `in_progress`;
   `review`, `blocked` as named; anything else `other`.
3. **validate** reports, one line each, prefixed with the file: every grammar error; a part with no STATUS row; a `depends`/`notWith` id that
   is neither a part of some spec nor a STATUS row id nor a slice id with rows; a dependency cycle (through `depends` and part order),
   naming the cycle `17a → 19b → 17a`; an open spec (any of its rows not `done`) without frontmatter — listed in `noFrontmatter`, which
   `validate` reports as an error **only** when that spec has a runnable row (a queued spec without frontmatter is fine).
4. **A part is eligible** when: its row is runnable; it is not in `running`; the previous part of its slice is `done`; for the first part,
   every `depends` entry is done (rule for slice ids in the grammar); no `notWith` entry (of either side) is in `running`; and its
   `owns ∪ edits`, minus the shared files list (exported const `SHARED_FILES`, exactly the list in the verified table), does not overlap
   any running part's `owns ∪ edits` minus shared files.
5. **Order:** eligible parts sorted by numeric slice, then part letter. `start` takes eligible parts one by one while `running.length +
   start.length < limit`, re-applying rule 4's overlap and `notWith` checks against the parts already put in `start`. Every runnable part not
   started is in `waiting` with the first failing reason, worded exactly: `depends on <id> (<state>)`, `after <prev part> (<state>)`,
   `not with <id> (running)`, `overlaps <id> on <glob>`, `limit reached`.
6. **globsOverlap(a, b):** true when either pattern matches the other's literal prefix, using the literal prefix of a glob = the path up to
   the first `*`, `?`, `{` or `[`. Concretely: let `pa`, `pb` be the literal prefixes; overlap iff `pa.startsWith(pb)` or `pb.startsWith(pa)`.
   Conservative on purpose (false positives only serialise work). Examples that must hold: `src/main/files/**` vs `src/main/files/git.ts` → true;
   `tests/files*.test.ts` vs `tests/filesX.test.ts` → true; `src/main/files/**` vs `src/main/filesystem.ts` → true (prefix `src/main/files`
   — accepted false positive); `src/renderer/src/panel/**` vs `src/main/files/**` → false.

### CLI (`scripts/slice-queue.mjs`)

```
node scripts/slice-queue.mjs validate [--dir <slicesDir>]
node scripts/slice-queue.mjs next [--parallel N] [--running id,id] [--dir <slicesDir>] [--json]
```

- `--dir` defaults to `<repo>/docs/slices` (resolved from the script's own location).
- `validate`: prints `ok: <n> specs, <m> parts` and exits 0, or prints each error and exits 1.
- `next`: runs `validate` first (errors → print, exit 1). `--parallel` defaults to 1, is clamped to 1..4 with a line `parallel clamped to <n>`
  on stderr when out of range. Prints, without `--json`: `start: 17a, 19a` (or `start: none`), then one `waiting: <id>: <reason>` line per
  waiting part, then `skipped (no frontmatter): <files>` when any. With `--json`: `{ "start": [...], "waiting": [...], "noFrontmatter": [...] }`.
  Exit 0 when something can start or something is running, 2 when nothing can start and nothing runs (the loop's end signal).
- Unknown command or option: usage on stderr, exit 64.

### Tests (Red first)

`tests/sliceQueue.test.ts` (pure, fixtures as strings):
- `parseFrontmatter`: a full valid block; default `parts`; empty `depends`; each error case of the grammar (unknown key, duplicate key, bad id,
  missing `owns.<part>`, `owns` for an unknown part, `slice` ≠ file name) with its message; a file without frontmatter → `{ spec: null, errors: [] }`.
- `parseStatus`: the real state wordings from the verified table, including `ready (M1 done)`, `done (see git log: Slice 22b)`, `blocked (not approved yet)`, and `14a`-style ids; non-table lines ignored.
- `globsOverlap`: the four examples of rule 6 plus `{a,b}` prefixes.
- `nextParts`: a dependency not done → waiting with `depends on 14c (todo)`; sequential parts (`17b` waits `after 17a (todo)`); slice-id
  dependency satisfied only when every row of that slice is done; `notWith` both directions; overlap against running and against parts already
  chosen in the same call; shared files exempt; ordering; `limit` 3 with four eligible → three started, one `limit reached`; a blocked/not-approved
  part is neither started nor waiting.
- `validate`: cycle message; unknown dependency; part without STATUS row; open spec without frontmatter with a runnable row → error, with only a
  blocked row → no error.
- **Mutation (named):** make `globsOverlap` return `false` always → the test "overlap against a running part keeps the second part waiting" fails.

`tests/sliceQueueCli.test.ts` (spawn `node scripts/slice-queue.mjs` on a fixture dir under `tests/fixtures/slices/basic/` with 3 specs and a
STATUS.md): `validate` exit 0 and its `ok:` line; a broken fixture copy → exit 1; `next` text output; `next --json` shape; `--parallel 9` clamps
with the stderr line; nothing runnable → exit 2; unknown command → 64.

### Smoke

Run on the fixture dir only: before 26b's backfill, specs 17 and 19 have runnable rows and no frontmatter, so `validate` on the real repo
correctly fails (paste that output too, as evidence of rule 3). The real-repo check belongs to 26b (`tests/sliceSpecs.test.ts`). Report the output of `node scripts/slice-queue.mjs next --parallel 3 --dir tests/fixtures/slices/basic` in the final report.

### Docs

`CLAUDE.md` "Build and test": add `node scripts/slice-queue.mjs validate|next`. `README.md`: one line under the scripts list. STATUS row `26a`.

## 26b: the skill, the template and the backfill

**Start condition:** 26a has landed, and origin/main contains every spec the main checkout has (`git -C <main checkout> log origin/main..main`
lists no spec or STATUS commit). The session checks this before launching 26b; if not met, 26b waits and the session tells waldo which
unpushed commits it waits for.

### Files

`.claude/skills/dev-loop/SKILL.md`; `docs/slices/TEMPLATE.md` (frontmatter block first, with the grammar table as a comment); frontmatter added
to **every spec on origin/main at the start of 26b that has a STATUS row not `done`** (on 2026-11-05 that was 17 and 19 on origin; the main
checkout additionally had 21, 24, 25, 27, 28 and 29 released but not yet pushed — 26b starts only after they are on origin/main, see
"Start condition") (taken from each spec's own
"Files"/ownership section and its stated order and dependencies — **copy, never invent**; anything the spec leaves unclear goes into the report
as a question and the part gets a `notWith` on everything it might touch); `STATUS.md` rows split per part, one row per part id, each with the state that part has today (read it from the old row's text, e.g.
`28 … | 28a done (local main), 28b blocked (M1: …)` becomes `28a` = `done`, `28b` = `blocked (M1: …)`; a single state for a multi-part row goes on
the first part not done, the later parts get `todo`; `17 Right panel` = `ready (M1 done)` becomes `17a` = `ready (M1 done)`, `17b`, `17c` = `todo`).
Keep the Notes text of the old row on the first part. A part with a branch in review keeps `review (branch …)`; `tests/sliceSpecs.test.ts`;
`tests/devLoopSkill.test.ts`; one line in `tests/workflowFiles.test.ts` (the skill exists); `claunes-slice` SKILL step 1 ("pick the slice:
… `node scripts/slice-queue.mjs next`"); `claunes-spec.md` ("the spec starts with the frontmatter block of TEMPLATE.md"); `CLAUDE.md` roles
bullet (add `/dev-loop`); `docs/slices/README.md` (a paragraph "Frontmatter and the dev loop"); `DECISIONS.md` D1–D4 numbered.

### The skill (`.claude/skills/dev-loop/SKILL.md`)

Frontmatter: `name: dev-loop`, a description that triggers on "dev loop", "loop the specs", "code all approved slices", "run the queue",
"/dev-loop parallel N". Body, in this order (the test pins the headings):

**`## Arguments`** — `/dev-loop` → parallel 1; `/dev-loop parallel N` → N clamped 1..4 (say so when clamped); `/dev-loop dry` or
`/dev-loop parallel N dry` → print the plan (`next` output) and stop. Anything else: say the usage and stop.

**`## Before the first part`** — 1. Running inside Claunes (`CLAUNES_AGENTS_SESSION=1`): the rules of CLAUDE.md "Working on Claunes from inside
Claunes" apply to every agent prompt. 2. `git fetch origin`; all work bases on `origin/main`, never on a local `main` that has diverged.
3. `node scripts/slice-queue.mjs validate` on a fresh detached worktree of `origin/main` (`../waldo.Claunes.Agents-wt/loop-base`, recreated
each loop) — errors: stop and report them. 4. `next --parallel N --json` → the plan; with `dry`, print it and stop. Nothing to start → say why
(the `waiting` reasons) and stop. 5. Tell waldo the plan and the cost in one line ("starts 17a, 19a: each a Sonnet coder plus an Opus review").

**`## Starting a part`** — For part `<id>`: worktree `../waldo.Claunes.Agents-wt/loop-<id>` on new branch `feat/loop-<id>` from `origin/main`
(an existing folder or branch of that name: park the part, `blocked (worktree loop-<id> exists)`); `cp -c -R <repo>/node_modules
<worktree>/node_modules`; smoke ports `9400 + 10*k` and `+1` where `k` is the slot (0..3). Launch the `claunes-coder` agent in the background
with exactly the prompt template below, filled in. Keep, per part: worktree, branch, slot, agent id, FIX round count (0), state `coding`.

Coder prompt template (the skill holds it verbatim with these placeholders):
```
You are claunes-coder for part {id} of slice {slice} ("{title}"). Worktree {worktree}, branch {branch}, smoke ports {p1} and {p2}.
Spec: docs/slices/{file}, part {id} only. Follow .claude/agents/claunes-coder.md and the claunes-slice skill exactly: Red, Green,
the named mutation, smoke, commit, push your branch, STATUS row {id} = review (branch {branch}), then STOP. Do not land until told "land".
Owned: {owns}. Edits allowed: {edits} plus the shared one-line files. Running beside you: {others} — never touch their files or worktrees.
Never touch /Applications, ~/.claude, ~/.clauth, the real ~/.claunes, dist-next/ or the running app; never quit or kill it.
Report: state (review|blocked), branch, sha, tests with Red evidence, mutation, smoke, manual steps for waldo, every P<n> you took.
```

**`## Events`** — The loop reacts to agent reports, one at a time:

| Report | Action |
|---|---|
| coder `review` | launch `claunes-reviewer` (background) on the branch with: worktree, branch, sha, spec file and part, the coder's report quoted as unverified, and "Verdict first: LAND, FIX (list) or BLOCK". State `reviewing`. |
| coder `blocked` | park: question = the coder's question with its options. State `parked`. |
| reviewer `LAND` | if no other part is `landing`: message the coder "land" (the claunes-slice step 7 protocol: rebase on origin/main, checks, plain push to main, STATUS `done`), state `landing`; else state `land-queued`. |
| reviewer `FIX` | rounds < 2: message the coder the findings, rounds += 1, state `coding`. Rounds = 2: park with "third FIX: <findings summary>". |
| reviewer `BLOCK` | park with the reviewer's reason. |
| coder `landed` | verify: `git fetch`, the part's commit is on `origin/main`, STATUS row on origin/main is `done`, and the CI run on that sha (`gh run watch --exit-status`). CI red: **stop starting new parts**, report it to waldo, let running parts finish to `review`. CI green: state `done`, start the next `land-queued` part's landing, then refill. |
| coder fails to land (rebase conflict it cannot resolve, rejected push 3×) | park with its report. |

**`## Refill`** — After any part leaves the running set (done or parked): `next --parallel N --running <ids of coding|reviewing|landing|land-queued> --json`
on a freshly fetched `loop-base`; start what it returns. A parked part's dependants stay waiting by construction (its row is not `done`).

**`## Parking`** — A parked part's coder commits STATUS `blocked (<why>)` on its branch and pushes the branch (never main). The session keeps the
question. When nothing is running and `next` returns exit 2 (or only parked parts remain): ask all parked questions in **one** `AskUserQuestion`
round (max 4 questions; more → list them all in prose and ask the 3 most blocking). With answers: relaunch those coders with the answer and continue
the loop. Without answers (waldo says stop): end.

**`## End`** — Report: parts landed (id, sha, CI), parts parked (id, question), parts still waiting and why, the agents used (count of Sonnet
and Opus runs), and the manual steps the coders listed for waldo. Remove the `loop-base` worktree. Leave every part worktree in place and list them in the report with a
`git worktree remove <path>` command each for waldo; the loop never removes a part worktree.

**`## Never`** — run a part whose row is not `todo`/`ready`; approve a spec; push to main yourself (only a coder lands, after `LAND`); force-push
main; run two landings at once; exceed 4 parallel parts; touch the running app, `/Applications`, `~/.claude`, `~/.clauth`; spawn agents from
inside an agent (agents report back, the session decides).

### Tests (Red first)

- `tests/sliceSpecs.test.ts`: runs `validate` (import `loadRepo`/`validate` from `scripts/lib/sliceQueue.mjs`) on the real `docs/slices` → no
  errors; every spec with a non-done row has frontmatter; `nextParts` on the real repo with `limit: 4` starts only parts whose rows are runnable
  (assert the started set is a subset of the rows whose state is `todo` or `ready`, and contains no part whose row is `blocked`).
- `tests/devLoopSkill.test.ts`: the skill's frontmatter `name: dev-loop`; the eight `##` headings in order; the coder prompt template contains
  `{id}`, `{worktree}`, `{branch}`, `STOP`, `Do not land`; the text contains `clamped`, `1..4`, `rounds = 2` (or `third FIX`), `one AskUserQuestion`,
  `never` + `force-push`.
- `tests/workflowFiles.test.ts`: `.claude/skills/dev-loop/SKILL.md` exists.
- **Mutation (named):** remove the frontmatter block from `19-account-extensions.md` → `sliceSpecs` fails with the "open spec without frontmatter"
  error; restore.

### Smoke

1. `node scripts/slice-queue.mjs validate` on the branch → `ok:`. 2. `node scripts/slice-queue.mjs next --parallel 3` → paste the output. 3. The
skill's dry path: the coder cannot invoke the skill as waldo would, so it runs steps 2–4 of "Before the first part" by hand in a scratch worktree
and pastes the plan. The first real `/dev-loop` run is waldo's, after landing.

## Files

See the frontmatter. Shared files only by the one-line rules of `docs/slices/README.md`.

## Done when

README rules; STATUS rows `26a` and `26b` `done`; each part reviewed `LAND` by `claunes-reviewer`. 26b's report lists the backfilled frontmatter
per spec with every value it could not copy literally, and D1–D4's numbers.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file or command in the verification table.
- [x] Every test is one line with setup, call and assertion; each mutation names the test it breaks.
- [x] Every open choice is decided (D1–D4, waldo) or left to the backfill report as a question.
- [x] Nothing needs SDK, CLI or Electron behaviour.
- [x] No smoke step touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
