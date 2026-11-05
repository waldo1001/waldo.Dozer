import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { settingsWarnings } from '../src/main/auth/warnings'

describe('settingsWarnings', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-auth-warn-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const write = (content: string) => writeFileSync(join(dir, 'settings.json'), content)

  it('gives no warnings when settings.json is missing', () => {
    expect(settingsWarnings(dir)).toEqual([])
  })

  it('gives no warnings for harmless settings', () => {
    write(JSON.stringify({ env: { FOO: '1' }, permissions: { allow: [] } }))
    expect(settingsWarnings(dir)).toEqual([])
  })

  it('warns about apiKeyHelper', () => {
    write(JSON.stringify({ apiKeyHelper: '/bin/get-key' }))
    const warnings = settingsWarnings(dir)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('apiKeyHelper')
  })

  it('warns about env names that outrank the login, naming the variable but never its value', () => {
    write(JSON.stringify({ env: { ANTHROPIC_API_KEY: 'sk-ant-secret-value', CLAUDE_CODE_USE_BEDROCK: '1', FOO: 'x' } }))
    const warnings = settingsWarnings(dir)
    expect(warnings.some((w) => w.includes('ANTHROPIC_API_KEY'))).toBe(true)
    expect(warnings.some((w) => w.includes('CLAUDE_CODE_USE_BEDROCK'))).toBe(true)
    expect(warnings.join('\n')).not.toContain('sk-ant-secret-value')
    expect(warnings.join('\n')).not.toContain('FOO')
  })

  it('warns once for invalid JSON', () => {
    write('{ nope')
    expect(settingsWarnings(dir)).toEqual(['settings.json is not valid JSON'])
  })

  it('does not choke on settings that are not an object', () => {
    write('[]')
    expect(settingsWarnings(dir)).toEqual([])
  })
})
