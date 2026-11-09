import type { AppSettings } from '../../shared/contracts'
import { isThemeId } from '../../shared/themes'

export function parseSettingsChanges(raw: unknown): Partial<AppSettings> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Settings changes must be an object')
  const changes: Partial<AppSettings> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'usageMeter') {
      if (typeof value !== 'boolean') throw new Error('usageMeter must be true or false')
      changes.usageMeter = value
    } else if (key === 'theme') {
      if (!isThemeId(value)) throw new Error(`Unknown theme: ${String(value)}`)
      changes.theme = value
    } else if (key === 'themeAnimations') {
      if (typeof value !== 'boolean') throw new Error('themeAnimations must be true or false')
      changes.themeAnimations = value
    } else if (key === 'keepAwake') {
      if (typeof value !== 'boolean') throw new Error('keepAwake must be true or false')
      changes.keepAwake = value
    } else if (key === 'autoUpdate') {
      if (typeof value !== 'boolean') throw new Error('autoUpdate must be true or false')
      changes.autoUpdate = value
    } else if (key === 'diffLayout') {
      if (value !== 'unified' && value !== 'split') throw new Error('diffLayout must be unified or split')
      changes.diffLayout = value
    } else {
      throw new Error(`Unknown setting: ${key}`)
    }
  }
  return changes
}
