import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

interface ConfigShape {
  test?: { testTimeout?: number; hookTimeout?: number }
}

// CI run 42122730828 (main at 0465811): a hosted macOS runner froze for about 16 s while three workers ran IO-bound files, and
// archiveCopy.compress, archiveCopy.watcher and sliceQueueCli failed with "Test timed out in 5000ms" although nothing was wrong
// in them. The default of 5 s is only a ceiling for a hung test: keep it above a runner stall.
describe('vitest config', () => {
  it('keeps the test and hook timeouts above a 16 s runner stall', async () => {
    const config = ((await import(pathToFileURL(join(__dirname, '../vitest.config.mts')).href)) as { default: ConfigShape }).default
    expect(config.test?.testTimeout).toBeGreaterThanOrEqual(30_000)
    expect(config.test?.hookTimeout).toBeGreaterThanOrEqual(30_000)
  })
})
