import type { AppSettings } from '../../shared/contracts'
import { MAX_CUSTOM_THEMES, parseCustomTheme, type CustomTheme } from '../../shared/customThemes'
import { OPERATOR_MAX_OPEN, OPERATOR_MAX_SCHEDULES } from '../../shared/operatorReach'
import { isSeasonalPackId } from '../../shared/seasonal'
import { THEMES, isThemeId } from '../../shared/themes'
import { isBrainLens } from './store'

/** B12: at most 20 valid entries with unique ids and names; a name may not be a built-in theme's. */
function parseCustomThemes(value: unknown): CustomTheme[] {
  if (!Array.isArray(value) || value.length > MAX_CUSTOM_THEMES) throw new Error('customThemes must be a list of at most 20 themes')
  const out: CustomTheme[] = []
  const ids = new Set<string>()
  const names = new Set<string>()
  value.forEach((item, i) => {
    const theme = parseCustomTheme(item)
    if (theme === null || ids.has(theme.id)) throw new Error(`Invalid custom theme at position ${i + 1}`)
    const name = theme.name.toLowerCase()
    if (THEMES.some((t) => t.name.toLowerCase() === name)) throw new Error(`The name "${theme.name}" belongs to a built-in theme`)
    if (names.has(name)) throw new Error(`Two custom themes share the name "${theme.name}"`)
    ids.add(theme.id)
    names.add(name)
    out.push(theme)
  })
  return out
}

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
    } else if (key === 'brain3d') {
      if (typeof value !== 'boolean') throw new Error('brain3d must be true or false')
      changes.brain3d = value
    } else if (key === 'brainLens') {
      if (!isBrainLens(value)) throw new Error('brainLens must be one of accounts, spaces, timeline, needs, quota, map')
      changes.brainLens = value
    } else if (key === 'timelineSpan') {
      if (value !== 2 && value !== 8 && value !== 24) throw new Error('timelineSpan must be 2, 8 or 24')
      changes.timelineSpan = value
    } else if (key === 'remoteHost') {
      if (typeof value !== 'boolean') throw new Error('remoteHost must be true or false')
      changes.remoteHost = value
    } else if (key === 'remoteLinks') {
      if (typeof value !== 'boolean') throw new Error('remoteLinks must be true or false')
      changes.remoteLinks = value
    } else if (key === 'promptSuggestions') {
      if (typeof value !== 'boolean') throw new Error('promptSuggestions must be true or false')
      changes.promptSuggestions = value
    } else if (key === 'seasonalDecorations') {
      if (typeof value !== 'boolean') throw new Error('seasonalDecorations must be true or false')
      changes.seasonalDecorations = value
    } else if (key === 'seasonalPacksOff') {
      if (!Array.isArray(value) || !value.every((id, i) => isSeasonalPackId(id) && value.indexOf(id) === i)) throw new Error('seasonalPacksOff must be a list of seasonal pack ids')
      changes.seasonalPacksOff = [...value]
    } else if (key === 'customThemes') {
      changes.customThemes = parseCustomThemes(value)
    } else if (key === 'customTheme') {
      if (value !== null && typeof value !== 'string') throw new Error('customTheme must be a theme id or null')
      changes.customTheme = value
    } else if (key === 'operatorMaxOpen') {
      if (!Number.isInteger(value) || (value as number) < OPERATOR_MAX_OPEN.min || (value as number) > OPERATOR_MAX_OPEN.max) throw new Error('operatorMaxOpen must be a whole number from 1 to 20')
      changes.operatorMaxOpen = value as number
    } else if (key === 'operatorMaxSchedules') {
      if (!Number.isInteger(value) || (value as number) < OPERATOR_MAX_SCHEDULES.min || (value as number) > OPERATOR_MAX_SCHEDULES.max) throw new Error('operatorMaxSchedules must be a whole number from 1 to 50')
      changes.operatorMaxSchedules = value as number
    } else {
      throw new Error(`Unknown setting: ${key}`)
    }
  }
  return changes
}
