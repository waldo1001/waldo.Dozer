import type { AppSettings } from '../../shared/contracts'

export function parseSettingsChanges(raw: unknown): Partial<AppSettings> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Settings changes must be an object')
  const changes: Partial<AppSettings> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (key !== 'usageMeter') throw new Error(`Unknown setting: ${key}`)
    if (typeof value !== 'boolean') throw new Error('usageMeter must be true or false')
    changes.usageMeter = value
  }
  return changes
}
