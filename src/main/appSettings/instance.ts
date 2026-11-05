import type { AppSettings } from '../../shared/contracts'
import { appSettingsFile, loadAppSettings, saveAppSettings } from './store'

let cache: AppSettings | undefined

/** Loaded once, then cached. */
export function appSettings(): AppSettings {
  cache ??= loadAppSettings(appSettingsFile())
  return cache
}

/** Saves first; a failed save leaves the cache and the file as they were and rethrows. */
export function setAppSettings(next: AppSettings): void {
  saveAppSettings(appSettingsFile(), next)
  cache = { ...next }
}
