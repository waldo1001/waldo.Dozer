import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AppSettings } from '../../shared/contracts'
import { DEFAULT_THEME, isThemeId } from '../../shared/themes'
import { paths } from '../platform/paths'

/** Decision 104: app-wide settings. */
export const DEFAULT_APP_SETTINGS: AppSettings = { usageMeter: true, theme: DEFAULT_THEME, themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' }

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

/** Missing, unreadable or wrongly typed content gives the default for that key. Never throws. */
export function loadAppSettings(file: string): AppSettings {
  const raw = readObject(file)
  return {
    usageMeter: typeof raw?.['usageMeter'] === 'boolean' ? raw['usageMeter'] : DEFAULT_APP_SETTINGS.usageMeter,
    theme: isThemeId(raw?.['theme']) ? raw['theme'] : DEFAULT_APP_SETTINGS.theme,
    themeAnimations: typeof raw?.['themeAnimations'] === 'boolean' ? raw['themeAnimations'] : DEFAULT_APP_SETTINGS.themeAnimations,
    keepAwake: typeof raw?.['keepAwake'] === 'boolean' ? raw['keepAwake'] : DEFAULT_APP_SETTINGS.keepAwake,
    autoUpdate: typeof raw?.['autoUpdate'] === 'boolean' ? raw['autoUpdate'] : DEFAULT_APP_SETTINGS.autoUpdate,
    diffLayout: raw?.['diffLayout'] === 'split' || raw?.['diffLayout'] === 'unified' ? raw['diffLayout'] : DEFAULT_APP_SETTINGS.diffLayout
  }
}

/** Keeps keys this version does not know; temp file first, then rename. Throws on a write error. */
export function saveAppSettings(file: string, settings: AppSettings): void {
  const next = { ...(readObject(file) ?? {}), usageMeter: settings.usageMeter, theme: settings.theme, themeAnimations: settings.themeAnimations, keepAwake: settings.keepAwake, autoUpdate: settings.autoUpdate, diffLayout: settings.diffLayout }
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  writeFileSync(temp, JSON.stringify(next, null, 2) + '\n')
  renameSync(temp, file)
}
