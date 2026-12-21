# Slice claims

Written only by node scripts/slice-queue.mjs claim, release, unblock and claims-init (slice 181). A part's state is its row in docs/slices/STATUS.md on main, unless that row is todo or ready and a line here names the part.

| Part | State |
|---|---|
| 151b | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 151c | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 154c | blocked (Gunter's, on Windows: he unblocks and claims it from his PC (spec routing note)) |
| 158b | blocked (Mac half waits for probe M1 (waldo, Mac); Windows half landed in #121 (decision 2179)) |
| 200b | in progress (since 2026-12-21, waldo@waldos-Mac-3, branch feat/loop-200b) |
| 202a | blocked (third FIX: SKILL.md step 2.3 records DISPUTED instead of WAIT CI after ci release, so a released bump PR is never rechecked; one sentence plus a test pin; waldo decides: fix and land, or land and fix in 202b) |
