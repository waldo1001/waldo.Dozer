import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadAppSettings, saveAppSettings } from '../src/main/appSettings/store'
import { parseSettingsChanges } from '../src/main/appSettings/validate'

// Slice 165a B2: the two settings keys.
const temp = (): string => mkdtempSync(join(tmpdir(), 'claunes-season-settings-'))

describe('seasonal settings (slice 165a B2)', () => {
  it('seasonalDecorations must be a boolean', () => {
    expect(() => parseSettingsChanges({ seasonalDecorations: 'yes' })).toThrow('seasonalDecorations must be true or false')
    expect(parseSettingsChanges({ seasonalDecorations: false })).toEqual({ seasonalDecorations: false })
  })

  it('seasonalPacksOff must be known ids without duplicates', () => {
    expect(() => parseSettingsChanges({ seasonalPacksOff: ['easter', 'easter'] })).toThrow('seasonalPacksOff must be a list of seasonal pack ids')
    expect(() => parseSettingsChanges({ seasonalPacksOff: ['bogus'] })).toThrow('seasonalPacksOff must be a list of seasonal pack ids')
    expect(() => parseSettingsChanges({ seasonalPacksOff: 'easter' })).toThrow('seasonalPacksOff must be a list of seasonal pack ids')
    expect(parseSettingsChanges({ seasonalPacksOff: ['easter'] })).toEqual({ seasonalPacksOff: ['easter'] })
  })

  it('load gives true and [] for a file without the keys', () => {
    const file = join(temp(), 'app-settings.json')
    writeFileSync(file, JSON.stringify({ theme: 'dark' }))
    const settings = loadAppSettings(file)
    expect(settings.seasonalDecorations).toBe(true)
    expect(settings.seasonalPacksOff).toEqual([])
  })

  it('load drops unknown and duplicate ids and reads a non-boolean as true', () => {
    const file = join(temp(), 'app-settings.json')
    writeFileSync(file, JSON.stringify({ seasonalDecorations: 'no', seasonalPacksOff: ['easter', 'bogus', 'easter'] }))
    const settings = loadAppSettings(file)
    expect(settings.seasonalDecorations).toBe(true)
    expect(settings.seasonalPacksOff).toEqual(['easter'])
  })

  it('save then load round-trips both keys', () => {
    const file = join(temp(), 'app-settings.json')
    saveAppSettings(file, { ...loadAppSettings(file), seasonalDecorations: false, seasonalPacksOff: ['halloween', 'christmas'] })
    const back = loadAppSettings(file)
    expect(back.seasonalDecorations).toBe(false)
    expect(back.seasonalPacksOff).toEqual(['halloween', 'christmas'])
  })
})
