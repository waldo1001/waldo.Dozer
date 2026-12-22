# Slice 205: Flaky test githubWatchFix.test.ts > fix start (test 16) counts attempts

Found by the GitHub watch on PR #143 (CI x64). Fails on main in 1 of the last 20 finished runs.

Test: `tests/githubWatchFix.test.ts > fix start (test 16) > counts attempts: two starts per run, the third is 10; the fourth attempt of an item is 11; each refusal makes no checkout` (line 381, `it.skipIf(!canSandbox)`).

Runs:
- main: https://github.com/waldo1001/waldo.Dozer/actions/runs/50930063403
- PR #143 (head fc7bfa05): https://github.com/waldo1001/waldo.Dozer/actions/runs/50980763631

Failing lines (PR #143 run):
```
FAIL  tests/githubWatchFix.test.ts > fix start (test 16) > counts attempts: two starts per run, the third is 10; the fourth attempt of an item is 11; each refusal makes no checkout
Error: Test timed out in 30000ms.
 ❯ tests/githubWatchFix.test.ts:381:25
```
It took 31 092 ms on the x64 runner; the neighbouring `fix start` cases took 2-10 s each. The case runs several sandboxed checkouts, so it likely needs a longer timeout or fewer checkouts on the x64 runner.
