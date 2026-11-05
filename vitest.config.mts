import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'

// Everything that resolves paths without an explicit env (the logger, for one) lands here, never in ~/.claunes.
const scratchHome = mkdtempSync(join(tmpdir(), 'claunes-test-home-'))

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    env: { CLAUNES_HOME: scratchHome },
    // A ceiling for a hung test, not a speed check. CI run 42122730828: a ~16 s I/O and process-spawn stall on the hosted runner
    // made every I/O-bound test in flight fail at the 5 s default (tests/vitestConfig.test.ts). A real hang still fails, 30 s later.
    // Per-test timeouts and polling limits in the tests must not undercut it.
    testTimeout: 30_000,
    hookTimeout: 30_000
  }
})
