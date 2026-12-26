# Slice claims

Written only by node scripts/slice-queue.mjs claim, release, unblock and claims-init (slice 181). A part's state is its row in docs/slices/STATUS.md on main, unless that row is todo or ready and a line here names the part.

| Part | State |
|---|---|
| 151b | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 151c | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 154c | blocked (Gunter's, on Windows: he unblocks and claims it from his PC (spec routing note)) |
| 158b | blocked (Mac half waits for probe M1 (waldo, Mac); Windows half landed in #121 (decision 2179)) |
| 199a | blocked (Gunter's: he codes it on PR #143 (P22); he runs unblock and claim from his PC) |
| 234 | blocked (landing failed: CI on PR #230 (run 51934195726), one timeout in tests/githubWatchFix.test.ts (test 16), not a file of this part; reviewed LAND; waldo decides on a rerun) |
| 239a | in progress (since 2026-12-26, waldo@waldoMacMini1, branch feat/loop-239a) |
| 240 | in progress (since 2026-12-26, waldo@waldoMacMini1, branch feat/loop-240) |
| 241 | in progress (since 2026-12-26, waldo@waldoMacMini1, branch feat/loop-241) |
