import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_APP_SETTINGS, loadAppSettings } from '../src/main/appSettings/store'
import { parseSettingsChanges } from '../src/main/appSettings/validate'
import { PermissionBroker, toResult } from '../src/main/sessions/permissions'
import { parseAnswer } from '../src/main/sessions/validate'

// Slice 212a (B7.1, B4): the two limits of an operator and the answer allow_space.

describe('operator limits (B7.1)', () => {
  it('parseSettingsChanges refuses 0 and 51 with the texts of the spec and accepts the ends', () => {
    expect(() => parseSettingsChanges({ operatorMaxOpen: 0 })).toThrow('operatorMaxOpen must be a whole number from 1 to 20')
    expect(() => parseSettingsChanges({ operatorMaxOpen: 21 })).toThrow('operatorMaxOpen must be a whole number from 1 to 20')
    expect(() => parseSettingsChanges({ operatorMaxOpen: 1.5 })).toThrow('operatorMaxOpen must be a whole number from 1 to 20')
    expect(() => parseSettingsChanges({ operatorMaxSchedules: 51 })).toThrow('operatorMaxSchedules must be a whole number from 1 to 50')
    expect(() => parseSettingsChanges({ operatorMaxSchedules: '5' })).toThrow('operatorMaxSchedules must be a whole number from 1 to 50')
    expect(parseSettingsChanges({ operatorMaxOpen: 20, operatorMaxSchedules: 1 })).toEqual({ operatorMaxOpen: 20, operatorMaxSchedules: 1 })
  })

  it('defaults are 5 and 20; a stored value outside the range reads as the default', () => {
    expect(DEFAULT_APP_SETTINGS).toMatchObject({ operatorMaxOpen: 5, operatorMaxSchedules: 20 })
    const dir = mkdtempSync(join(tmpdir(), 'dozer-reach-caps-'))
    try {
      const file = join(dir, 'app-settings.json')
      writeFileSync(file, JSON.stringify({ operatorMaxOpen: 99, operatorMaxSchedules: 0 }))
      expect(loadAppSettings(file)).toMatchObject({ operatorMaxOpen: 5, operatorMaxSchedules: 20 })
      writeFileSync(file, JSON.stringify({ operatorMaxOpen: 3, operatorMaxSchedules: 50 }))
      expect(loadAppSettings(file)).toMatchObject({ operatorMaxOpen: 3, operatorMaxSchedules: 50 })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the answer allow_space (B4)', () => {
  it('parseAnswer accepts it and toResult maps it as allow_once', () => {
    expect(parseAnswer({ kind: 'allow_space' })).toEqual({ kind: 'allow_space' })
    const input = { a: 1 }
    expect(toResult({ kind: 'allow_space' }, input, {})).toEqual(toResult({ kind: 'allow_once' }, input, {}))
  })

  it('the broker copies alwaysSpace onto the request only when it is a non-empty string', () => {
    const seen: Array<{ alwaysSpace?: string }> = []
    const broker = new PermissionBroker({ onRequested: (r) => seen.push(r), onAborted: () => undefined })
    const signal = new AbortController().signal
    void broker.ask('s1', 'mcp__dozer-operator__start_in_space', {}, { signal, alwaysSpace: 'alpha' })
    void broker.ask('s1', 'mcp__dozer-operator__start_in_space', {}, { signal, alwaysSpace: '' })
    void broker.ask('s1', 'mcp__dozer-operator__start_in_space', {}, { signal })
    expect(seen[0]!.alwaysSpace).toBe('alpha')
    expect('alwaysSpace' in seen[1]!).toBe(false)
    expect('alwaysSpace' in seen[2]!).toBe(false)
  })
})
