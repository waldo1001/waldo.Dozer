import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import type { Profile } from '../../shared/contracts'
import { cliRunner } from '../platform/cli'
import { paths } from '../platform/paths'
import { buildSessionEnv } from '../profiles/env'
import { createMcpApi, terminalConfigFile, type McpServiceDeps } from '../mcp/service'
import { registerGroup } from './registry'

/**
 * TODO slice 02: replace with `new ProfileStore().list()` once `src/main/profiles/store.ts` is on main.
 * Until then: read-only view of profiles.json (decision 46, `{ version: 1, profiles: Profile[] }`).
 */
function listProfilesFromFile(): Profile[] {
  const file = paths.profilesFile()
  if (!existsSync(file)) return []
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as { profiles?: Profile[] }
  return (parsed.profiles ?? []).filter((p) => !p.deletedAt)
}

export function registerMcp(overrides: Partial<McpServiceDeps> = {}): void {
  registerGroup(
    'mcp',
    createMcpApi({
      listProfiles: listProfilesFromFile,
      terminalFile: terminalConfigFile(homedir()),
      cli: cliRunner,
      envFor: (profile) => buildSessionEnv({ base: process.env, configDir: profile.configDir }),
      ...overrides
    })
  )
}
