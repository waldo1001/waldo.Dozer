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
    // A ceiling for a hung test, not a speed check. CI run 42122730828: a hosted runner froze for about 16 s and every IO-bound
    // test in flight failed at the 5 s default (tests/vitestConfig.test.ts). A real hang still fails, 30 s later.
    testTimeout: 30_000,
    hookTimeout: 30_000
  }
})
