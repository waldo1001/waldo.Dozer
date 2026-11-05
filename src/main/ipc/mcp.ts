import { homedir } from 'node:os'
import { cliRunner } from '../platform/cli'
import { buildSessionEnv } from '../profiles/env'
import { getProfileStore } from '../profiles/instance'
import { createMcpApi, terminalConfigFile, type McpServiceDeps } from '../mcp/service'
import { registerGroup } from './registry'

export function registerMcp(overrides: Partial<McpServiceDeps> = {}): void {
  registerGroup(
    'mcp',
    createMcpApi({
      listProfiles: () => getProfileStore().list(),
      terminalFile: terminalConfigFile(homedir()),
      cli: cliRunner,
      envFor: (profile) => buildSessionEnv({ base: process.env, configDir: profile.configDir }),
      ...overrides
    })
  )
}
