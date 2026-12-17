# Slice claims

Written only by node scripts/slice-queue.mjs claim, release, unblock and claims-init (slice 181). A part's state is its row in docs/slices/STATUS.md on main, unless that row is todo or ready and a line here names the part.

| Part | State |
|---|---|
| 151b | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 151c | blocked (M1: Gunter has not got a successful live run yet, so G1 and G2 are not in SDK-FACTS; Gunter sets this row to todo when they hold) |
| 154c | blocked (Windows probe W1-W4 by Gunter, then a revised 154c spec with waldo) |
| 158b | blocked (waiting for probe M1 (waldo, Mac) and M2 (Gunter, Windows)) |
| 186d | in progress (since 2026-12-17, waldo@waldos-Mac-3, branch feat/loop-186d) |
| 186e | blocked (waits for waldo's live run of the probe of 186d (M1, spec 186)) |
| 190c | blocked (waits for the bridge release, M2 of the spec) |
| 190d | blocked (waits for the bridge release, M2 of the spec) |
| 190e | blocked (waits for the bridge release, M2 of the spec) |
| 190f | blocked (waits for the bridge release, M2 of the spec) |
| 191 | blocked (waits for waldo's decision to make the repo public (decision 2126)) |
| 192 | in progress (since 2026-12-17, waldo@waldos-Mac-3, branch feat/loop-192) |
