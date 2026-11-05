import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SCRUBBED_ENV_NAMES } from '../profiles/env'

/**
 * Health check (docs/SDK-FACTS.md, "Auth precedence"): `apiKeyHelper` and credential variables in the `env` block of
 * <configDir>/settings.json outrank the subscription login and cannot be scrubbed from the child env. Names only,
 * never values.
 */
export function settingsWarnings(configDir: string): string[] {
  let raw: string
  try {
    raw = readFileSync(join(configDir, 'settings.json'), 'utf8')
  } catch {
    return []
  }
  let settings: unknown
  try {
    settings = JSON.parse(raw)
  } catch {
    return ['settings.json is not valid JSON']
  }
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) return []
  const record = settings as Record<string, unknown>
  const warnings: string[] = []
  if (record['apiKeyHelper'] !== undefined && record['apiKeyHelper'] !== null && record['apiKeyHelper'] !== '') {
    warnings.push('settings.json sets apiKeyHelper, which outranks the subscription login and can bill an API key')
  }
  const env = record['env']
  if (typeof env === 'object' && env !== null && !Array.isArray(env)) {
    for (const name of Object.keys(env)) {
      if ((SCRUBBED_ENV_NAMES as readonly string[]).includes(name)) {
        warnings.push(`settings.json sets ${name} in env, which outranks the subscription login`)
      }
    }
  }
  return warnings
}
