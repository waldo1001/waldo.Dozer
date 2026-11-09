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
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
    expect(DEFAULT_APP_SETTINGS).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
    writeFileSync(file, 'not json')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
    writeFileSync(file, '{"usageMeter":"no"}')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
    writeFileSync(file, '[]')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
    writeFileSync(file, '{"usageMeter":false}')
    expect(loadAppSettings(file)).toEqual({ usageMeter: false, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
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
    saveAppSettings(file, { usageMeter: false, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
    expect(readFileSync(file, 'utf8')).toBe('{\n  "other": 1,\n  "usageMeter": false,\n  "theme": "system",\n  "themeAnimations": true,\n  "keepAwake": true,\n  "autoUpdate": true,\n  "diffLayout": "unified"\n}\n')
    expect(readdirSync(dir)).toEqual(['app-settings.json'])
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })

  it('creates the folder', () => {
    const file = join(scratch(), 'nested', 'app-settings.json')
    saveAppSettings(file, { usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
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

describe('theme setting (slice 37a B3)', () => {
  it('33. missing or unknown reads as system, a known id is kept (37b ids too, B3)', () => {
    const file = join(scratch(), 'app-settings.json')
    expect(loadAppSettings(file).theme).toBe('system')
    writeFileSync(file, '{"theme":"nope"}')
    expect(loadAppSettings(file).theme).toBe('system')
    writeFileSync(file, '{"theme":7}')
    expect(loadAppSettings(file).theme).toBe('system')
    writeFileSync(file, '{"theme":"dark"}')
    expect(loadAppSettings(file).theme).toBe('dark')
    writeFileSync(file, '{"theme":"matrix"}')
    expect(loadAppSettings(file).theme).toBe('matrix')
  })

  it('34. saveAppSettings keeps an unknown key and writes theme', () => {
    const file = join(scratch(), 'app-settings.json')
    writeFileSync(file, '{"future":{"a":1}}')
    saveAppSettings(file, { usageMeter: true, theme: 'claude', themeAnimations: false, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(saved).toEqual({ future: { a: 1 }, usageMeter: true, theme: 'claude', themeAnimations: false, keepAwake: true, autoUpdate: true, diffLayout: 'unified' })
  })

  it('35. parseSettingsChanges accepts a known theme and throws Unknown theme: <value> otherwise', () => {
    expect(parseSettingsChanges({ theme: 'dark' })).toEqual({ theme: 'dark' })
    expect(() => parseSettingsChanges({ theme: 'nope' })).toThrow('Unknown theme: nope')
    expect(() => parseSettingsChanges({ theme: 5 })).toThrow('Unknown theme: 5')
    expect(() => parseSettingsChanges({ theme: null })).toThrow('Unknown theme: null')
  })
})

describe('themeAnimations setting (slice 37c B15)', () => {
  it('36. missing, unknown or wrongly typed gives true; a stored false is kept', () => {
    const file = join(scratch(), 'app-settings.json')
    expect(loadAppSettings(file).themeAnimations).toBe(true)
    writeFileSync(file, '{"themeAnimations":"x"}')
    expect(loadAppSettings(file).themeAnimations).toBe(true)
    writeFileSync(file, '{"themeAnimations":false}')
    expect(loadAppSettings(file).themeAnimations).toBe(false)
    expect(DEFAULT_APP_SETTINGS.themeAnimations).toBe(true)
  })

  it('37. parseSettingsChanges accepts a boolean and throws themeAnimations must be true or false otherwise', () => {
    expect(parseSettingsChanges({ themeAnimations: false })).toEqual({ themeAnimations: false })
    expect(() => parseSettingsChanges({ themeAnimations: 'x' })).toThrow('themeAnimations must be true or false')
    expect(() => parseSettingsChanges({ themeAnimations: 1 })).toThrow('themeAnimations must be true or false')
  })
})

describe('keepAwake setting (slice 46)', () => {
  it('T20: missing, wrongly typed or empty gives true; a stored false is kept', () => {
    const file = join(scratch(), 'app-settings.json')
    expect(loadAppSettings(file).keepAwake).toBe(true)
    writeFileSync(file, '{"keepAwake":"x"}')
    expect(loadAppSettings(file).keepAwake).toBe(true)
    writeFileSync(file, '{}')
    expect(loadAppSettings(file).keepAwake).toBe(true)
    writeFileSync(file, '{"keepAwake":false}')
    expect(loadAppSettings(file).keepAwake).toBe(false)
  })

  it('T21: saveAppSettings writes keepAwake and keeps an unknown key', () => {
    const file = join(scratch(), 'app-settings.json')
    writeFileSync(file, '{"future":1}')
    saveAppSettings(file, { usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: false, autoUpdate: true, diffLayout: 'unified' })
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(saved['keepAwake']).toBe(false)
    expect(saved['future']).toBe(1)
  })

  it('T22: parseSettingsChanges accepts a boolean and throws keepAwake must be true or false otherwise', () => {
    expect(parseSettingsChanges({ keepAwake: false })).toEqual({ keepAwake: false })
    expect(() => parseSettingsChanges({ keepAwake: 'x' })).toThrow('keepAwake must be true or false')
  })
})

describe('autoUpdate setting (slice 50)', () => {
  it('missing, wrongly typed or empty gives true; a stored false is kept; a save keeps it', () => {
    const file = join(scratch(), 'app-settings.json')
    expect(loadAppSettings(file).autoUpdate).toBe(true)
    expect(DEFAULT_APP_SETTINGS.autoUpdate).toBe(true)
    writeFileSync(file, '{"autoUpdate":"x"}')
    expect(loadAppSettings(file).autoUpdate).toBe(true)
    writeFileSync(file, '{"autoUpdate":false}')
    const loaded = loadAppSettings(file)
    expect(loaded.autoUpdate).toBe(false)
    saveAppSettings(file, loaded)
    expect(JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>).toMatchObject({ autoUpdate: false })
  })

  it('parseSettingsChanges accepts a boolean and throws autoUpdate must be true or false otherwise', () => {
    expect(parseSettingsChanges({ autoUpdate: false })).toEqual({ autoUpdate: false })
    expect(() => parseSettingsChanges({ autoUpdate: 'x' })).toThrow('autoUpdate must be true or false')
  })
})
