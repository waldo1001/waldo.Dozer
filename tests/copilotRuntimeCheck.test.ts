import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const script = resolve(__dirname, '..', 'scripts', 'check-copilot-runtime.mjs')

describe('scripts/check-copilot-runtime.mjs (slice 69a, B1.4)', () => {
  it('fails, naming the check, when the runtime never answers the protocol', () => {
    const run = spawnSync(process.execPath, [script, resolve(__dirname, 'fakes', 'fakeCopilotRuntime.js')], {
      encoding: 'utf8',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      timeout: 60_000
    })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('copilot runtime check failed:')
  }, 90_000)

  it('starts the runtime with the isolating env and the sync switch', () => {
    const text = readFileSync(script, 'utf8')
    expect(text).toContain("COPILOT_DISABLE_KEYTAR: '1'")
    expect(text).toContain("'--no-remote-export'")
  })
})
