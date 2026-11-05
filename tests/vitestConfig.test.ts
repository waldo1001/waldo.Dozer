import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// CI run 42122730828 (main at 0465811): a ~16 s I/O and process-spawn stall on the hosted macOS runner hit three workers running
// I/O-bound files, and archiveCopy.compress, archiveCopy.watcher and sliceQueueCli failed with "Test timed out in 5000ms" although
// nothing was wrong in them. The default of 5 s is only a ceiling for a hung test: keep it above a runner stall.
// The config is read as text: importing it would run its mkdtempSync and leave a scratch folder per run.
describe('vitest config', () => {
  const text = readFileSync(join(__dirname, '../vitest.config.mts'), 'utf8')
  const number = (name: string): number => Number(new RegExp(`${name}:\\s*([0-9_]+)`).exec(text)?.[1]?.replace(/_/g, '') ?? 0)

  it('keeps the test and hook timeouts above a 16 s runner stall', () => {
    expect(number('testTimeout')).toBeGreaterThanOrEqual(30_000)
    expect(number('hookTimeout')).toBeGreaterThanOrEqual(30_000)
  })
})
