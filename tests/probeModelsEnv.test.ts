import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { modelsChildEnv } from '../scripts/probe-models-env'

const KEY = 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'

describe('slice 220b: the env of the models probe', () => {
  it('P1 the fixture mode switches the other traffic off', () => {
    const env = modelsChildEnv({ HOME: '/h' }, false)
    expect(env[KEY]).toBe('1')
    expect(env['HOME']).toBe('/h')
  })

  it('P2 --config-dir mode has no such key', () => {
    const env = modelsChildEnv({ HOME: '/h' }, true)
    expect(KEY in env).toBe(false)
    expect(env['HOME']).toBe('/h')
  })

  it('P3 --config-dir mode removes the key and does not change the input', () => {
    const input = { HOME: '/h', [KEY]: '1' }
    const env = modelsChildEnv(input, true)
    expect(KEY in env).toBe(false)
    expect(input).toEqual({ HOME: '/h', [KEY]: '1' })
  })

  it('P4 probe-models.ts takes its child env from modelsChildEnv', () => {
    const source = readFileSync(join(__dirname, '..', 'scripts', 'probe-models.ts'), 'utf8')
    expect(source).toContain('modelsChildEnv(sessionEnv, configDir !== undefined)')
    expect(source).not.toContain(`${KEY}: '1'`)
  })
})
