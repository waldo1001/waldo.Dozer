import { isTestCopy } from '../../shared/testCopy'

/**
 * Slice 165c B12.6 / decision 1899: a test copy (DOZER_TEST_COPY=1 or the fake SDK, `isTestCopy`, the same check the window uses)
 * with DOZER_SEASON_DATE=YYYY-MM-DD uses that date at noon. Anywhere else the real date counts.
 */
export function seasonNow(env: Record<string, string | undefined>, real: Date = new Date()): Date {
  const fixed = isTestCopy(env) ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(env['DOZER_SEASON_DATE'] ?? '') : null
  return fixed ? new Date(Number(fixed[1]), Number(fixed[2]) - 1, Number(fixed[3]), 12, 0, 0, 0) : real
}
