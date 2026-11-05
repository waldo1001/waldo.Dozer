import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_APP_SETTINGS, appSettingsFile, loadAppSettings, saveAppSettings } from '../src/main/appSettings/store'
import { parseSettingsChanges } from '../src/main/appSettings/validate'

const scratch = () => mkdtempSync(join(tmpdir(), 'claunes-appsettings-'))

describe('loadAppSettings', () => {
  it('30. defaults for a missing, broken or wrongly typed file', () => {
    const dir = scratch()
    const file = join(dir, 'app-settings.json')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true })
    expect(DEFAULT_APP_SETTINGS).toEqual({ usageMeter: true })
    writeFileSync(file, 'not json')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true })
    writeFileSync(file, '{"usageMeter":"no"}')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true })
    writeFileSync(file, '[]')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true })
    writeFileSync(file, '{"usageMeter":false}')
    expect(loadAppSettings(file)).toEqual({ usageMeter: false })
  })

  it('the file lives in CLAUNES_HOME', () => {
    expect(appSettingsFile({ CLAUNES_HOME: '/tmp/scratch-home' })).toBe('/tmp/scratch-home/app-settings.json')
  })
})

describe('saveAppSettings', () => {
  it('31. keeps unknown keys, writes 2-space JSON with a trailing newline and leaves no temp file', () => {
    const dir = scratch()
    const file = join(dir, 'app-settings.json')
    writeFileSync(file, '{"other":1}')
    saveAppSettings(file, { usageMeter: false })
    expect(readFileSync(file, 'utf8')).toBe('{\n  "other": 1,\n  "usageMeter": false\n}\n')
    expect(readdirSync(dir)).toEqual(['app-settings.json'])
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })

  it('creates the folder', () => {
    const file = join(scratch(), 'nested', 'app-settings.json')
    saveAppSettings(file, { usageMeter: true })
    expect(loadAppSettings(file)).toEqual({ usageMeter: true })
  })
})

describe('parseSettingsChanges', () => {
  it('32. accepts a boolean usageMeter and rejects the rest with the exact messages', () => {
    expect(parseSettingsChanges({ usageMeter: false })).toEqual({ usageMeter: false })
    expect(() => parseSettingsChanges({ usageMeter: 'x' })).toThrow('usageMeter must be true or false')
    expect(() => parseSettingsChanges({ foo: true })).toThrow('Unknown setting: foo')
    expect(() => parseSettingsChanges(null)).toThrow('Settings changes must be an object')
    expect(() => parseSettingsChanges([])).toThrow('Settings changes must be an object')
  })
})
