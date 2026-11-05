# Slice NN: <name>

<!-- Written by the claunes-spec agent (Fable). A spec is done when a Sonnet session can code it without asking anything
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

Decisions already numbered in `DECISIONS.md` that this spec follows. A choice the spec makes that is not covered there is listed
as `P<n>` with the reason, and gets its number when waldo releases the slice.

## Tests (Red first)

One line per test: the file, what it sets up (temp dir, fixture, fake), the call, the assertion. Then **one named mutation**
that must make a named test fail.

## Smoke

The exact commands and what to look for, with a scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `Test-*` profiles and the
fake SDK. Steps that need waldo's login or his real Mac go under "Manual steps for waldo".

## Files

Owned files (no other slice edits them) and the allowed one-line edits to shared files.

## Done when

README rules, `STATUS.md` row, the review by `claunes-reviewer`, then land.

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [ ] Every file to create or edit is named with its path; every function with its signature.
- [ ] Every behaviour has the literal strings, numbers and exit codes it needs.
- [ ] Every claim about existing code has a file:line or command in the verification table.
- [ ] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [ ] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [ ] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [ ] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
