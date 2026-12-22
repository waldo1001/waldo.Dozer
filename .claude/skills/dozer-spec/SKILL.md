---
name: dozer-spec
description: Write or revise one slice spec for waldo.Dozer (docs/slices/NN-*.md) in this session on Opus, grilling waldo with AskUserQuestion until no choice is left open, so a Sonnet coder can implement it without guessing. Use for "spec this", "write the slice for", "queue a spec", "grill me on", or to check a spec for Sonnet-codeability.
model: opus
---

# Write a slice spec

You are the **session**, not an agent: you talk to waldo directly (decision 119). If you run as a subagent, stop: your questions
reach nobody, so end the run with a report saying this skill must run in waldo's session.

**Never assume.** A fact you look up; a choice you ask. A recommendation is not an answer, and a choice that "seems obvious" is
still a choice. The spec is not done while one choice has no answer from waldo.

## 1. Read first, in this order

1. `CLAUDE.md` (safety rules), `DECISIONS.md`.
2. `docs/SDK-FACTS.md`: build only on recorded facts; anything else becomes a probe step in the spec, never an assumption.
3. `docs/slices/README.md`, `STATUS.md`, the specs of the slices this one depends on, and `docs/slices/TEMPLATE.md`.
4. The code the slice touches. Read it; do not reconstruct it from the README. Every claim goes in the "Verified against the
   code" table with file:line or the command that proved it.

## 2. Grill waldo

Sort everything the spec needs into two piles:

- **Fact**: the code, `DECISIONS.md`, `SDK-FACTS.md` or a command can settle it. Look it up, cite it, do not ask.
- **Choice**: anything else. Ask it, every one: scope and what is out of scope, behaviour, UI wording, limits, sort orders,
  error handling, edge cases, the cut into parts, what may run in parallel.

A rule that does not hold up in the code, or a request that contradicts `DECISIONS.md`: say so in the question.

Ask with `AskUserQuestion`, in rounds, until no choice is left:

- At most 4 questions per call, 2-4 options each, header at most 12 characters. Do not write an "Other" option; it is added.
- Your recommendation comes first, with "(Recommended)" in its label. Each option says what concretely happens and what it
  costs. Each question stands on its own: waldo may see only the dialog, so name the slice, file or behaviour it is about.
- One question is one decision. More than 4 real options: list them all in your message, then ask the 3 likeliest.
- Read every answer before the next round: an answer often opens new choices. An "Other" answer overrides your recommendation; do
  not argue it again. Never ask what waldo already answered.
- Stay inside the question tool: the `model` of this skill holds for the current turn, and a new message from waldo ends it.
  If waldo does answer with a message, invoke this skill again to get back on Opus.

Writing the spec usually turns up more choices. Stop writing and ask them; never fill the gap yourself.

## 3. Take a number

A new slice takes its number only here, just before the first write, and never from looking at the folder (decision 118):

```
node scripts/slice-queue.mjs reserve "<title>"
```

It prints the number. Two sessions never get the same one, in any checkout or worktree on this Mac. If it fails, report the error;
do not pick a number yourself. Revising an existing spec keeps its number. An abandoned spec leaves a gap, which is fine.

## 4. Write

- Create `docs/slices/NN-<name>.md`. It starts with the frontmatter block of `docs/slices/TEMPLATE.md` (parts, depends, notWith, owns
  and edits per part): copy the values from your own Files section, order and "never in parallel" notes.
- Follow `docs/slices/TEMPLATE.md` section by section. Tick its checklist honestly; an unticked box means the spec is not done.
- Cut the work into parts with disjoint file ownership when two Sonnet sessions could run in parallel; name shared-file edits
  one line each.
- State literal strings, exit codes, limits, sort orders, timeouts. Name the file and function for every rule.
- Tests are listed one per line with setup, call and assertion, plus one named mutation. The smoke section uses only scratch
  dirs, `Test-*` profiles and the fake SDK.
- Every choice waldo made is a `P<n>` in the Decisions section with his answer. Never number a decision yourself before release.
- Fill `## User guide and changelog`: the page and the line are decided here, with waldo, not by the coder.
- Add the `STATUS.md` row or rows, state `todo (not approved yet)`, and a row in the `docs/slices/README.md` table. A row in
  `STATUS.md` is never `blocked` or `in progress`: those states live on the branch `slice-claims` (slice 181b), and
  `tests/claimsBranchDocs.test.ts` fails CI on such a row. What keeps an unapproved spec out of the queue is that it is not on
  `origin/main` (step 5).
- Run `node scripts/slice-queue.mjs validate`; it must print `ok`.

## 5. Finish

Last round of `AskUserQuestion`, one decision: commit and push the spec (which also releases it), or leave it in the working tree
unreleased. Committing and pushing always means releasing (waldo, 2026-11-06): never ask about the release separately, and never push
a spec to main that is still `todo (not approved yet)`.

- **Release:** after `git fetch origin && git rebase origin/main`, give each `P<n>` the next free number in `DECISIONS.md`, and set
  the `STATUS.md` rows to plain `todo`.
- **Collaborator without push rights on main:** commit on a branch `spec-NN` in a worktree and open a pull request; the rows stay
  `todo (not approved yet: waldo approves by merging PR #<n>)`. Merging is waldo's release: `/dev-loop` picks the part up from then on,
  so he numbers the `P<n>` in `DECISIONS.md` and sets the rows to plain `todo` before or right after he merges.
- **Commit:** on main, title `Spec NN: <name>`, staging only your own files and rows. Other sessions may be working in this checkout:
  if `git status` shows changes in `STATUS.md` or the README that are not yours, work in a worktree under
  `../waldo.Dozer-wt/spec-NN`. A rebase conflict in those two tables: keep both rows. Never force-push.

## 6. Prove a new session can pick it up

Always, as the last step. A new session's `/dev-loop` knows only `origin/main`, so check that, never the working tree:

```
git fetch origin
t=$(mktemp -d) && git archive origin/main docs/slices scripts | tar -x -C "$t"
git show origin/slice-claims:claims.md > "$t/claims.md" &&   # claims and blocked notes live on the branch slice-claims (slice 181)
(cd "$t" && node scripts/slice-queue.mjs validate --claims "$t/claims.md" && node scripts/slice-queue.mjs next --parallel 4 --json --claims "$t/claims.md")
git branch -a --no-merged origin/main    # dev-loop parks a part when a name here holds its id or slice-NN
git worktree list --porcelain            # same check, for the worktrees of those branches
```

For every part of the spec, exactly one result:

- **Picked up:** the first part is in `start`, and later parts wait only on earlier parts of this spec.
- **Waiting on a dependency:** the part is in `waiting` because of another slice. Name that slice and its state.
- **Not picked up:** anything else, such as not on `origin/main` (an unreleased spec, or a pull request not merged yet), listed in `noFrontmatter`, a
  `validate` error, or a branch or worktree `/dev-loop` would park it for. If waldo released and committed it, this is a defect: fix
  it, push and run this step again. If he chose to leave it queued or uncommitted, it is expected; say what he must do to change it.

## Report

The spec path, the choices waldo made, the probes the slice must run before coding, and the manual steps that need waldo. End with
the result of step 6 in one plain line, with the `next` output as its evidence: "A new session's `/dev-loop` starts <id>", "... waits
for <slice>: <state>" or "A new session's `/dev-loop` will NOT pick this up: <why and what fixes it>". Never say a spec is ready
without that line.
