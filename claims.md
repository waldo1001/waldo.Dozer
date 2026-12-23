# Slice claims

Written only by node scripts/slice-queue.mjs claim, release, unblock and claims-init (slice 181). A part's state is its row in docs/slices/STATUS.md on main, unless that row is todo or ready and a line here names the part.

| Part | State |
|---|---|
| 151b | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 151c | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 154c | blocked (Gunter's, on Windows: he unblocks and claims it from his PC (spec routing note)) |
| 158b | blocked (Mac half waits for probe M1 (waldo, Mac); Windows half landed in #121 (decision 2179)) |
| 225 | blocked (spec: no usage meter on a Local account (step meter); plain echo shows no approval card (step turn); waldo decides) |
| 226 | blocked (review BLOCK: rolldown/utils imported but not declared in package.json (pinning); FIX: check-push must refuse an upstream that is not origin/agents/claude-*; add a non-ASCII comment test) |
| 232a | blocked (seven test files outside the edit list pin the tool list or instruction text; needs approval to edit them (branch feat/loop-232a, 4b38970)) |
