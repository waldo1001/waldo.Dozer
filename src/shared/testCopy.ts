/**
 * Test copies of the app (smoke runs, the fake SDK) must never be mistaken for the real app. One pure decision, used by
 * the main process (window title, renderer URL) and the renderer (banner).
 */

export const TEST_COPY_TITLE = 'Claunes Agents — TEST COPY'
export const TEST_COPY_BANNER = 'Test copy — not your real app'

/** A copy is a test copy when launched with CLAUNES_TEST_COPY=1 (scripts/smoke.sh) or on the fake SDK (CLAUNES_FAKE_SDK=1). */
export function isTestCopy(env: Record<string, string | undefined>): boolean {
  return env['CLAUNES_TEST_COPY'] === '1' || env['CLAUNES_FAKE_SDK'] === '1'
}

export function windowTitle(testCopy: boolean): string {
  return testCopy ? TEST_COPY_TITLE : 'Claunes Agents'
}

/** The main process puts `testCopy=1` on the renderer URL; the preload bridge stays frozen. */
export function testCopyFromSearch(search: string): boolean {
  return new URLSearchParams(search).get('testCopy') === '1'
}
