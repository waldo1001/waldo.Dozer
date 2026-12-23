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
| 204 | blocked (landing denied: auto mode blocked the admin merge as for 209; reviewer LAND, branch feat/loop-204 at 89d0b4f, no PR yet; needs CI, CI x64, CI Windows runs on its PR first) |
| 209 | blocked (landing denied: auto mode blocked the 'land' order that uses gh pr merge --admin (waldo's go-ahead came via the parent session); reviewer LAND, branch feat/loop-209 at b57d16e, no PR yet) |
