// Slice 251b (decisions 2727, 2730): does the test of a fix fail without it and pass with it, and do main's own tests still pass? Pure: no
// files, no processes. It reads the report of `vitest --reporter=json`, with the file names already relative to the repo.
//
// A file that does not load is `failed` and has no test; a failed `beforeAll` or `afterAll` leaves it `failed` without a failed test. A test
// is `passed`, `failed`, `skipped` or `todo`. A worker that dies (out of memory, abort, a signal) leaves its file `passed` and the report a
// success: its tests are `pending`, or there is none when it died while loading. A test skipped on purpose is never `pending`. An error that
// no test catches shows nowhere in the report, only in the exit code. tests/fixGates.test.ts holds these against a real vitest run.

/** Each test of a report by its file and full name, with how often it is there, how often it ran and how often it passed and failed. */
function testsOf(report) {
  const tests = new Map()
  for (const file of report.testResults) {
    for (const { fullName, status } of file.assertionResults) {
      const key = JSON.stringify([file.name, fullName])
      const test = tests.get(key) ?? { name: fullName, total: 0, ran: 0, passed: 0, failed: 0 }
      tests.set(key, test)
      test.total++
      if (status === 'passed' || status === 'failed') {
        test.ran++
        test[status]++
      }
    }
  }
  return tests
}

/**
 * Proven when at least one test failed without the fix and passed with it, and none fails with it.
 * @returns the reason as the line to print, and the names of the proven tests
 */
export function redProof(red, green) {
  const without = testsOf(red)
  const withFix = testsOf(green)
  const no = (reason) => ({ ok: false, reason, proven: [] })
  const nothing = 'red-on-main: no test fails without the fix'
  if (![...without.values()].some((t) => t.failed > 0)) return no(nothing)
  const failing = [...withFix.values()].find((t) => t.failed > 0)
  if (failing) return no(`red-on-main: ${failing.name} also fails with the fix`)
  const proven = [...without].filter(([key, t]) => t.failed > 0 && withFix.get(key)?.passed > 0).map(([, t]) => t.name)
  return proven.length > 0 ? { ok: true, reason: null, proven } : no(nothing)
}

/** Main's own version of the changed tests, run on the PR's src (`old`), against the PR's version of them (`green`). */
export function oldProof(old, green) {
  const before = testsOf(old)
  const after = testsOf(green)
  const no = (reason) => ({ ok: false, reason, kept: 0 })
  const failed = [...before.values()].find((t) => t.failed > 0)
  if (failed) return no(`old-tests: ${failed.name} of main fails with the fix`)
  // No failed test, and yet the file did not run whole: it did not load or a hook of it failed (`failed`), or its worker died.
  const broken = old.testResults.find((f) => f.status === 'failed' || f.assertionResults.length === 0 || f.assertionResults.some((t) => t.status === 'pending'))
  if (broken) return no(`old-tests: ${broken.name} of main does not load with the fix`)
  // A test of main must still be there, and run as often as it did. A test that only the PR skips counts as gone.
  const gone = [...before].find(([key, t]) => (after.get(key)?.total ?? 0) < t.total || (after.get(key)?.ran ?? 0) < t.ran)
  if (gone) return no(`old-tests: ${gone[1].name} is gone`)
  return { ok: true, reason: null, kept: [...before.values()].reduce((sum, t) => sum + t.passed, 0) }
}
