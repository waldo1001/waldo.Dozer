# Slice claims

Written only by node scripts/slice-queue.mjs claim, release, unblock and claims-init (slice 181). A part's state is its row in docs/slices/STATUS.md on main, unless that row is todo or ready and a line here names the part.

| Part | State |
|---|---|
| 151b | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 151c | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 154c | blocked (Gunter's, on Windows: he unblocks and claims it from his PC (spec routing note)) |
| 158b | blocked (Mac half waits for probe M1 (waldo, Mac); Windows half landed in #121 (decision 2179)) |
| 199a | blocked (waldo: spec not approved, parked for the overnight loop) |
| 199b | blocked (waldo: spec not approved, parked for the overnight loop) |
| 204 | in progress (since 2026-12-23, waldo@waldos-Mac-3, branch feat/loop-204) |
| 208a | blocked (landing failed: auto mode denied 'gh pr merge 163 --admin' (admin bypass); PR https://github.com/waldo1001/waldo.Dozer/pull/163 is open, CI green, reviewer LAND; waldo to merge) |
| 209 | in progress (since 2026-12-23, waldo@waldos-Mac-3, branch feat/loop-209) |
