---
slice: NN
title: <name>
parts: NNa, NNb
depends: <part ids or slice ids, e.g. 14c, 20>
notWith: <part or slice ids that must never run beside this slice>
owns.NNa: <repo-relative paths or globs, comma separated>
edits.NNa: <files of other slices this part edits>
owns.NNb: <paths or globs>
edits.NNb: <paths or globs>
---

<!-- Frontmatter grammar (decision 108; read by scripts/slice-queue.mjs and the /dev-loop skill; the spec's own text stays the source of every value, copy never invent).
     The file starts with a line `---`, then `key: value` lines, then a line `---`. Nothing may precede it. State is NOT here: it lives in docs/slices/STATUS.md, one row per part.
     slice      required; the number in the file name, e.g. 17
     title      required; free text
     parts      optional comma list of part ids (`17a, 17b, 17c`); default is the slice id. Order is execution order: part k depends on part k-1
     depends    optional comma list of part ids (`14c`) or slice ids (`20`); applies to the FIRST part. A slice id is done when every STATUS row of that slice is `done`
     notWith    optional comma list of part or slice ids never run alongside this slice (symmetric)
     owns.<p>   required for every part: comma list of repo-relative paths or globs (`**`, `*`, `{a,b}` allowed)
     edits.<p>  optional: files of other slices this part edits
     Ids match ^\d{2,3}[a-z]?$ (three digits from slice 100; 99 stays the after-MVP placeholder). An unknown or duplicate key, a malformed id, a missing owns.<part> or an owns/edits key for a part not in `parts` is an error.
     Shared files (contracts.ts, ipc/index.ts, ipc.ts, STATUS.md, DECISIONS.md, SDK-FACTS.md, README.md, docs/DEVELOPMENT.md, CLAUDE.md, HANDOFF.md, slices/README.md) are exempt from the overlap check.
     Delete this comment in the spec. Run `node scripts/slice-queue.mjs validate` before handing over. -->

# Slice NN: <name>

<!-- Written by the claunes-spec skill (Opus, in waldo's session). A spec is done when a Sonnet session can code it without asking anything
     that DECISIONS.md does not answer. Every section below is required; delete this comment. -->

Wave or `queued` / `now`. Depends on: <slices>. Decisions: <numbers>. Owns: <files, exact paths or globs>.

## Goal

Two or three sentences: what the user can do afterwards that they cannot do now. What is out of scope, by name.

## Verified against the code (date, commit)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|

Every claim about the code, the SDK or a script was checked here, with its evidence. "Probably" is not allowed in this table.

## Behaviour

Numbered rules or tables, one concern each, with the exact strings the UI shows, the exact exit codes, limits (bytes, counts,
timeouts) and sort orders. Name the file and function that implements each rule.

## Interfaces

Code blocks with the exact TypeScript (contracts, function signatures, CLI usage lines). `src/shared/contracts.ts` is add-only.

## Decisions

Decisions already numbered in `DECISIONS.md` that this spec follows. A choice not covered there was asked of waldo and is listed
as `P<n>` with his answer; it gets its number when waldo releases the slice.

## Tests (Red first)

One line per test: the file, what it sets up (temp dir, fixture, fake), the call, the assertion. Then **one named mutation**
that must make a named test fail.

## Smoke

The exact commands and what to look for, with a scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `Test-*` profiles and the
fake SDK. Set `CLAUNES_HOME` on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with `SMOKE_RESTART=<pid>`. Steps that need waldo's login or his real Mac go under "Manual steps for waldo".

## User guide and changelog

The `docs/user/<page>.md` this slice changes and what changes in it, and the literal `## Unreleased` line or lines for
`CHANGELOG.md`. Or the one sentence `Nothing visible to the user.`

## Files

Owned files (no other slice edits them) and the allowed one-line edits to shared files.

## Done when

README rules, `STATUS.md` row, the review by `claunes-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [ ] Every file to create or edit is named with its path; every function with its signature.
- [ ] Every behaviour has the literal strings, numbers and exit codes it needs.
- [ ] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [ ] Every claim about existing code has a file:line or command in the verification table.
- [ ] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [ ] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [ ] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
