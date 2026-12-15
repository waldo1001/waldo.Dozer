import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { BUILTIN_RECIPES } from '../src/shared/themeRecipe'
import type { CustomTheme } from '../src/shared/customThemes'

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
const home = vi.hoisted(() => {
  const fs = process.getBuiltinModule('node:fs')
  const dir = fs.mkdtempSync(process.getBuiltinModule('node:path').join(process.getBuiltinModule('node:os').tmpdir(), 'claunes-settings-ipc-'))
  process.env['CLAUNES_HOME'] = dir
  return dir as string
})
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, (...args) => fn({}, ...args)) },
  BrowserWindow: { getAllWindows: () => [] },
  nativeTheme: { shouldUseDarkColors: false }
}))
vi.mock('../src/main/usage/instance', () => ({ getUsageMeter: () => ({ setEnabled: () => undefined }) }))
vi.mock('../src/main/keepAwake/instance', () => ({ setKeepAwakeEnabled: () => undefined }))
vi.mock('../src/main/updates/instance', () => ({ setUpdateAuto: () => undefined }))
import { registerSettings } from '../src/main/ipc/settings'
import { DEFAULT_APP_SETTINGS, appSettingsFile, loadAppSettings, saveAppSettings } from '../src/main/appSettings/store'
import { parseSettingsChanges } from '../src/main/appSettings/validate'

const scratch = () => mkdtempSync(join(tmpdir(), 'claunes-appsettings-'))

describe('loadAppSettings', () => {
  it('30. defaults for a missing, broken or wrongly typed file', () => {
    const dir = scratch()
    const file = join(dir, 'app-settings.json')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
    expect(DEFAULT_APP_SETTINGS).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
    writeFileSync(file, 'not json')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
    writeFileSync(file, '{"usageMeter":"no"}')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
    writeFileSync(file, '[]')
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
    writeFileSync(file, '{"usageMeter":false}')
    expect(loadAppSettings(file)).toEqual({ usageMeter: false, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
  })

  it('the file lives in CLAUNES_HOME', () => {
    expect(appSettingsFile({ CLAUNES_HOME: '/tmp/scratch-home' })).toBe(join('/tmp/scratch-home', 'app-settings.json'))
  })
})

describe('saveAppSettings', () => {
  it('31. keeps unknown keys, writes 2-space JSON with a trailing newline and leaves no temp file', () => {
    const dir = scratch()
    const file = join(dir, 'app-settings.json')
    writeFileSync(file, '{"other":1}')
    saveAppSettings(file, { usageMeter: false, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
    expect(readFileSync(file, 'utf8')).toBe('{\n  "other": 1,\n  "usageMeter": false,\n  "theme": "system",\n  "themeAnimations": true,\n  "keepAwake": true,\n  "autoUpdate": true,\n  "diffLayout": "unified",\n  "customThemes": [],\n  "customTheme": null,\n  "brain3d": false,\n  "brainLens": "accounts",\n  "timelineSpan": 8,\n  "remoteHost": false,\n  "promptSuggestions": true,\n  "seasonalDecorations": true,\n  "seasonalPacksOff": [],\n  "agentsTab": null,\n  "planetsGroup": null\n}\n')
    expect(readdirSync(dir)).toEqual(['app-settings.json'])
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })

  it('creates the folder', () => {
    const file = join(scratch(), 'nested', 'app-settings.json')
    saveAppSettings(file, { usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
    expect(loadAppSettings(file)).toEqual({ usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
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
    saveAppSettings(file, { usageMeter: true, theme: 'claude', themeAnimations: false, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(saved).toEqual({ future: { a: 1 }, usageMeter: true, theme: 'claude', themeAnimations: false, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
  })

  it('35. parseSettingsChanges accepts a known theme and throws Unknown theme: <value> otherwise', () => {
    expect(parseSettingsChanges({ theme: 'dark' })).toEqual({ theme: 'dark' })
    expect(() => parseSettingsChanges({ theme: 'nope' })).toThrow('Unknown theme: nope')
    expect(() => parseSettingsChanges({ theme: 5 })).toThrow('Unknown theme: 5')
    expect(() => parseSettingsChanges({ theme: null })).toThrow('Unknown theme: null')
  })
})

describe('promptSuggestions setting (slice 150a, rule 3)', () => {
  it('A1 loads a boolean, a wrong type reads as the default true', () => {
    const file = join(scratch(), 'app-settings.json')
    writeFileSync(file, '{"promptSuggestions": false}')
    expect(loadAppSettings(file).promptSuggestions).toBe(false)
    writeFileSync(file, '{"promptSuggestions": "no"}')
    expect(loadAppSettings(file).promptSuggestions).toBe(true)
  })

  it('A2 save then load keeps false, and an unknown key survives', () => {
    const file = join(scratch(), 'app-settings.json')
    writeFileSync(file, '{"future":{"a":1}}')
    saveAppSettings(file, { ...loadAppSettings(file), promptSuggestions: false })
    expect(loadAppSettings(file).promptSuggestions).toBe(false)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ future: { a: 1 }, promptSuggestions: false })
  })

  it('A3 parseSettingsChanges takes a boolean and refuses anything else', () => {
    expect(parseSettingsChanges({ promptSuggestions: false })).toEqual({ promptSuggestions: false })
    expect(() => parseSettingsChanges({ promptSuggestions: 1 })).toThrow('promptSuggestions must be true or false')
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
    saveAppSettings(file, { usageMeter: true, theme: 'system', themeAnimations: true, keepAwake: false, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null })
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

const theme = (n: number, name = `Theme ${n}`): CustomTheme => ({
  id: `theme${String(n).padStart(8, '0')}`,
  name,
  created: '2026-11-09T10:00:00.000Z',
  recipe: { ...BUILTIN_RECIPES.nord, accent: '#ff79c6' }
})

describe('custom themes (slice 58b B9-B12, B18)', () => {
  it('load: the first 20 valid, unique themes in order; a customTheme naming a dropped one gives null', () => {
    const file = join(scratch(), 'app-settings.json')
    const list: unknown[] = []
    for (let i = 1; i <= 8; i++) list.push(theme(i))
    list.push({ ...theme(9), recipe: { nope: true } }) // invalid
    list.push(theme(10, ' theme 1 ')) // same name as the first, case-insensitive and trimmed
    for (let i = 11; i <= 24; i++) list.push(theme(i)) // 14 more valid: 8 + 14 = 22 valid in total
    writeFileSync(file, JSON.stringify({ customThemes: list, customTheme: theme(9).id }))
    const loaded = loadAppSettings(file)
    expect(loaded.customThemes).toHaveLength(20)
    expect(loaded.customThemes.map((t) => t.id)).toEqual([...list.slice(0, 8), ...list.slice(10, 22)].map((t) => (t as CustomTheme).id))
    expect(loaded.customTheme).toBeNull()
  })

  it('load: a customTheme that names a kept theme stays; a wrongly typed list gives []', () => {
    const file = join(scratch(), 'app-settings.json')
    writeFileSync(file, JSON.stringify({ customThemes: [theme(1), theme(1, 'Other')], customTheme: theme(1).id }))
    const loaded = loadAppSettings(file)
    expect(loaded.customThemes).toEqual([theme(1)]) // the second has a duplicate id
    expect(loaded.customTheme).toBe(theme(1).id)
    writeFileSync(file, '{"customThemes":"x","customTheme":5}')
    expect(loadAppSettings(file)).toMatchObject({ customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false })
  })

  it('save then load keeps an unknown top-level key and both new keys', () => {
    const file = join(scratch(), 'app-settings.json')
    writeFileSync(file, '{"future":{"a":1}}')
    saveAppSettings(file, { ...DEFAULT_APP_SETTINGS, customThemes: [theme(1)], customTheme: theme(1).id })
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(saved['future']).toEqual({ a: 1 })
    expect(saved['customThemes']).toEqual([theme(1)])
    expect(saved['customTheme']).toBe(theme(1).id)
    expect(loadAppSettings(file)).toMatchObject({ customThemes: [theme(1)], customTheme: theme(1).id })
  })

  it('validate: more than 20, a bad entry, two names, a built-in name, a bad customTheme', () => {
    const many = Array.from({ length: 21 }, (_, i) => theme(i + 1))
    expect(() => parseSettingsChanges({ customThemes: many })).toThrow('customThemes must be a list of at most 20 themes')
    expect(() => parseSettingsChanges({ customThemes: 'x' })).toThrow('customThemes must be a list of at most 20 themes')
    expect(() => parseSettingsChanges({ customThemes: [theme(1), { id: 'x' }] })).toThrow('Invalid custom theme at position 2')
    expect(() => parseSettingsChanges({ customThemes: [theme(1), theme(1)] })).toThrow('Invalid custom theme at position 2')
    expect(() => parseSettingsChanges({ customThemes: [theme(1, 'A'), theme(2, 'a')] })).toThrow('Two custom themes share the name "a"')
    expect(() => parseSettingsChanges({ customThemes: [theme(1, 'Dracula')] })).toThrow('The name "Dracula" belongs to a built-in theme')
    expect(parseSettingsChanges({ customThemes: [theme(1), theme(2)], customTheme: theme(2).id })).toEqual({ customThemes: [theme(1), theme(2)], customTheme: theme(2).id })
    expect(parseSettingsChanges({ customTheme: null })).toEqual({ customTheme: null })
    expect(() => parseSettingsChanges({ customTheme: 5 })).toThrow('customTheme must be a theme id or null')
  })

  describe('settings.update', () => {
    beforeAll(() => registerSettings())
    const update = (changes: unknown) => Promise.resolve(handlers.get('settings:update')!(changes))
    const onDisk = () => readFileSync(join(home, 'app-settings.json'), 'utf8')

    it('refuses an unknown custom theme and saves nothing', async () => {
      await expect(update({ customTheme: 'missing' })).rejects.toThrow('Unknown custom theme: missing')
      expect(existsSync(join(home, 'app-settings.json'))).toBe(false)
    })

    it('a selected custom theme sets theme to its base, whatever the caller sent', async () => {
      const t = theme(1)
      const saved = (await update({ customThemes: [t], customTheme: t.id, theme: 'light' })) as { theme: string; customTheme: string }
      expect(saved.theme).toBe('nord')
      expect(saved.customTheme).toBe(t.id)
      expect(JSON.parse(onDisk())).toMatchObject({ theme: 'nord', customTheme: t.id })
      // removing the selected theme without clearing the selection is refused, the file stays
      const before = onDisk()
      await expect(update({ customThemes: [] })).rejects.toThrow(`Unknown custom theme: ${t.id}`)
      expect(onDisk()).toBe(before)
      // the delete of the selected theme as the editor sends it
      const after = (await update({ customThemes: [], customTheme: null, theme: 'system' })) as { theme: string; customTheme: null }
      expect(after).toMatchObject({ theme: 'system', customTheme: null, customThemes: [] })
    })
  })
})

describe('brainLens and timelineSpan (slice 169a, A3)', () => {
  it('defaults are accounts and 8; a valid update is kept', () => {
    expect(DEFAULT_APP_SETTINGS).toMatchObject({ brainLens: 'accounts', timelineSpan: 8 })
    expect(parseSettingsChanges({ brainLens: 'map' })).toEqual({ brainLens: 'map' })
    expect(parseSettingsChanges({ timelineSpan: 24 })).toEqual({ timelineSpan: 24 })
  })

  it('rejects an unknown lens and a span that is not 2, 8 or 24', () => {
    expect(() => parseSettingsChanges({ brainLens: 'x' })).toThrow('brainLens must be one of accounts, spaces, timeline, needs, quota, map')
    expect(() => parseSettingsChanges({ timelineSpan: 5 })).toThrow('timelineSpan must be 2, 8 or 24')
  })

  it('a stored unknown value reads as the default, a stored valid one is kept and saved', () => {
    const file = join(scratch(), 'app-settings.json')
    writeFileSync(file, '{"brainLens":"zzz","timelineSpan":7}')
    expect(loadAppSettings(file)).toMatchObject({ brainLens: 'accounts', timelineSpan: 8 })
    writeFileSync(file, '{"brainLens":"quota","timelineSpan":2}')
    const loaded = loadAppSettings(file)
    expect(loaded).toMatchObject({ brainLens: 'quota', timelineSpan: 2 })
    saveAppSettings(file, { ...loaded, brainLens: 'needs', timelineSpan: 24 })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ brainLens: 'needs', timelineSpan: 24 })
  })
})

describe('agentsTab and planetsGroup (slice 176 B5)', () => {
  it('default to null, so a choice can be told from a default', () => {
    expect(DEFAULT_APP_SETTINGS).toMatchObject({ agentsTab: null, planetsGroup: null })
  })
  it('accept the eight tabs and both groupings, and null', () => {
    for (const tab of ['lines', 'planets', 'accounts', 'spaces', 'timeline', 'needs', 'quota', 'map'] as const) expect(parseSettingsChanges({ agentsTab: tab })).toEqual({ agentsTab: tab })
    expect(parseSettingsChanges({ agentsTab: null })).toEqual({ agentsTab: null })
    expect(parseSettingsChanges({ planetsGroup: 'account' })).toEqual({ planetsGroup: 'account' })
    expect(parseSettingsChanges({ planetsGroup: 'space' })).toEqual({ planetsGroup: 'space' })
    expect(parseSettingsChanges({ planetsGroup: null })).toEqual({ planetsGroup: null })
  })
  it('reject anything else with the error texts', () => {
    expect(() => parseSettingsChanges({ agentsTab: 'x' })).toThrow('agentsTab must be one of lines, planets, accounts, spaces, timeline, needs, quota, map')
    expect(() => parseSettingsChanges({ agentsTab: 3 })).toThrow('agentsTab must be one of lines, planets, accounts, spaces, timeline, needs, quota, map')
    expect(() => parseSettingsChanges({ planetsGroup: 'x' })).toThrow('planetsGroup must be account or space')
    expect(() => parseSettingsChanges({ planetsGroup: 1 })).toThrow('planetsGroup must be account or space')
  })
  it('round trip; an invalid stored value loads as null', () => {
    const file = join(scratch(), 'app-settings.json')
    writeFileSync(file, '{"agentsTab":"zzz","planetsGroup":"nope"}')
    expect(loadAppSettings(file)).toMatchObject({ agentsTab: null, planetsGroup: null })
    writeFileSync(file, '{"agentsTab":"planets","planetsGroup":"space"}')
    const loaded = loadAppSettings(file)
    expect(loaded).toMatchObject({ agentsTab: 'planets', planetsGroup: 'space' })
    saveAppSettings(file, { ...loaded, agentsTab: 'lines', planetsGroup: 'account' })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ agentsTab: 'lines', planetsGroup: 'account' })
    expect(loadAppSettings(file)).toMatchObject({ agentsTab: 'lines', planetsGroup: 'account' })
  })
})
