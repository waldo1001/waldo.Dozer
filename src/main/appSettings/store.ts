import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AppSettings, BrainLens } from '../../shared/contracts'
import { MAX_CUSTOM_THEMES, parseCustomTheme, type CustomTheme } from '../../shared/customThemes'
import { isSeasonalPackId, type SeasonalPackId } from '../../shared/seasonal'
import { DEFAULT_THEME, isThemeId } from '../../shared/themes'
import { paths } from '../platform/paths'
import { renameWithRetry } from '../platform/renameRetry'

const BRAIN_LENSES: readonly string[] = ['accounts', 'spaces', 'timeline', 'needs', 'quota', 'map']
/** The tabs `brainLens` ever held; Lines and Planets are saved in `agentsTab` only. */
export const isBrainLens = (v: unknown): v is BrainLens => typeof v === 'string' && BRAIN_LENSES.includes(v)
const AGENTS_TABS: readonly string[] = ['lines', 'planets', ...BRAIN_LENSES]
/** Slice 176 (B5): every tab of the Agents screen. */
export const isAgentsTab = (v: unknown): v is BrainLens => typeof v === 'string' && AGENTS_TABS.includes(v)
export const isPlanetsGroup = (v: unknown): v is 'account' | 'space' => v === 'account' || v === 'space'

/** Decision 104: app-wide settings. */
export const DEFAULT_APP_SETTINGS: AppSettings = { usageMeter: true, theme: DEFAULT_THEME, themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified', customThemes: [], customTheme: null, brain3d: false, brainLens: 'accounts', timelineSpan: 8, remoteHost: false, promptSuggestions: true, seasonalDecorations: true, seasonalPacksOff: [], agentsTab: null, planetsGroup: null }

export function appSettingsFile(env: NodeJS.ProcessEnv = process.env): string {
  return join(paths.home(env), 'app-settings.json')
}

function readObject(file: string): Record<string, unknown> | undefined {
  try {
    if (!existsSync(file)) return undefined
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** B11: the valid entries in stored order, a duplicate id or name (case-insensitive, trimmed) after the first dropped, at most the first 20. */
function loadCustomThemes(raw: unknown): CustomTheme[] {
  if (!Array.isArray(raw)) return []
  const out: CustomTheme[] = []
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const item of raw) {
    const theme = parseCustomTheme(item)
    if (theme === null || ids.has(theme.id) || names.has(theme.name.toLowerCase())) continue
    ids.add(theme.id)
    names.add(theme.name.toLowerCase())
    out.push(theme)
    if (out.length === MAX_CUSTOM_THEMES) break
  }
  return out
}

/** Slice 165 B2.3: the known ids once each, in stored order; anything else is dropped, never an error. */
function loadPacksOff(raw: unknown): SeasonalPackId[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((id, i): id is SeasonalPackId => isSeasonalPackId(id) && raw.indexOf(id) === i)
}

/** Missing, unreadable or wrongly typed content gives the default for that key. Never throws. */
export function loadAppSettings(file: string): AppSettings {
  const raw = readObject(file)
  const customThemes = loadCustomThemes(raw?.['customThemes'])
  const selected = raw?.['customTheme']
  return {
    usageMeter: typeof raw?.['usageMeter'] === 'boolean' ? raw['usageMeter'] : DEFAULT_APP_SETTINGS.usageMeter,
    theme: isThemeId(raw?.['theme']) ? raw['theme'] : DEFAULT_APP_SETTINGS.theme,
    themeAnimations: typeof raw?.['themeAnimations'] === 'boolean' ? raw['themeAnimations'] : DEFAULT_APP_SETTINGS.themeAnimations,
    keepAwake: typeof raw?.['keepAwake'] === 'boolean' ? raw['keepAwake'] : DEFAULT_APP_SETTINGS.keepAwake,
    autoUpdate: typeof raw?.['autoUpdate'] === 'boolean' ? raw['autoUpdate'] : DEFAULT_APP_SETTINGS.autoUpdate,
    diffLayout: raw?.['diffLayout'] === 'split' || raw?.['diffLayout'] === 'unified' ? raw['diffLayout'] : DEFAULT_APP_SETTINGS.diffLayout,
    customThemes,
    customTheme: typeof selected === 'string' && customThemes.some((t) => t.id === selected) ? selected : null,
    brain3d: typeof raw?.['brain3d'] === 'boolean' ? raw['brain3d'] : DEFAULT_APP_SETTINGS.brain3d,
    brainLens: isBrainLens(raw?.['brainLens']) ? raw['brainLens'] : DEFAULT_APP_SETTINGS.brainLens,
    timelineSpan: raw?.['timelineSpan'] === 2 || raw?.['timelineSpan'] === 8 || raw?.['timelineSpan'] === 24 ? raw['timelineSpan'] : DEFAULT_APP_SETTINGS.timelineSpan,
    remoteHost: typeof raw?.['remoteHost'] === 'boolean' ? raw['remoteHost'] : DEFAULT_APP_SETTINGS.remoteHost,
    promptSuggestions: typeof raw?.['promptSuggestions'] === 'boolean' ? raw['promptSuggestions'] : DEFAULT_APP_SETTINGS.promptSuggestions,
    seasonalDecorations: typeof raw?.['seasonalDecorations'] === 'boolean' ? raw['seasonalDecorations'] : DEFAULT_APP_SETTINGS.seasonalDecorations,
    seasonalPacksOff: loadPacksOff(raw?.['seasonalPacksOff']),
    agentsTab: isAgentsTab(raw?.['agentsTab']) ? raw['agentsTab'] : null,
    planetsGroup: isPlanetsGroup(raw?.['planetsGroup']) ? raw['planetsGroup'] : null
  }
}

/** Keeps keys this version does not know; temp file first, then rename. Throws on a write error. */
export function saveAppSettings(file: string, settings: AppSettings): void {
  const next = { ...(readObject(file) ?? {}), usageMeter: settings.usageMeter, theme: settings.theme, themeAnimations: settings.themeAnimations, keepAwake: settings.keepAwake, autoUpdate: settings.autoUpdate, diffLayout: settings.diffLayout, customThemes: settings.customThemes, customTheme: settings.customTheme, brain3d: settings.brain3d, brainLens: settings.brainLens, timelineSpan: settings.timelineSpan, remoteHost: settings.remoteHost, promptSuggestions: settings.promptSuggestions, seasonalDecorations: settings.seasonalDecorations, seasonalPacksOff: settings.seasonalPacksOff, agentsTab: settings.agentsTab, planetsGroup: settings.planetsGroup }
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  writeFileSync(temp, JSON.stringify(next, null, 2) + '\n')
  renameWithRetry(temp, file)
}
