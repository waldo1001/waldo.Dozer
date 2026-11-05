import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'

// Everything that resolves paths without an explicit env (the logger, for one) lands here, never in ~/.claunes.
const scratchHome = mkdtempSync(join(tmpdir(), 'claunes-test-home-'))

export default defineConfig({
  test: { include: ['tests/**/*.test.ts'], environment: 'node', env: { CLAUNES_HOME: scratchHome } }
})
