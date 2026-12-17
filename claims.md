# Slice claims

Written only by node scripts/slice-queue.mjs claim, release, unblock and claims-init (slice 181). A part's state is its row in docs/slices/STATUS.md on main, unless that row is todo or ready and a line here names the part.

| Part | State |
|---|---|
| 151b | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 151c | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 154c | blocked (Gunter's, on Windows: he unblocks and claims it from his PC (spec routing note)) |
| 158b | blocked (Mac half waits for probe M1 (waldo, Mac); Windows half landed in #121 (decision 2179)) |
| 190b | in progress (since 2026-12-17, waldo@waldos-Mac-3, branch feat/loop-190b) |
| 190c | blocked (waits for the bridge release, M2 of the spec) |
| 190d | blocked (waits for the bridge release, M2 of the spec) |
| 190e | blocked (waits for the bridge release, M2 of the spec) |
| 190f | blocked (waits for the bridge release, M2 of the spec) |
| 191 | blocked (waits for waldo's decision to make the repo public (decision 2126)) |
