import { join } from 'node:path'
import { isSourceOnly, sourceOnlyMessage } from '../../shared/sourceOnly'
import type { ClaunesApi, McpSourceInfo, Profile } from '../../shared/contracts'
import { log } from '../platform/log'
import { computeDrift, type DriftSource } from './drift'
import { McpReadError, readUserServers } from './read'
import { McpSyncError, profileConfigFile, syncServer, isValidServerName, type SyncDeps } from './sync'

/** Id of the read-only extra source in `presentIn`/`missingIn` (docs/slices/04: the plain terminal's ~/.claude.json). */
export const TERMINAL_SOURCE_ID = 'terminal'
export const TERMINAL_LABEL = 'terminal (~/.claude.json)'

export interface McpServiceDeps extends SyncDeps {
  /** Live profiles. Injected so this slice does not depend on slice 02's store. */
  listProfiles: () => Promise<Profile[]> | Profile[]
  /** Normally `~/.claude.json`. */
  terminalFile: string
}

export function terminalConfigFile(home: string): string {
  return join(home, '.claude.json')
}

/** The handlers of `api.mcp`, free of Electron so tests can drive them. */
export function createMcpApi(deps: McpServiceDeps): ClaunesApi['mcp'] {
  async function sources(): Promise<{ info: McpSourceInfo; configFile: string; profile?: Profile }[]> {
    const profiles = await deps.listProfiles()
    return [
      ...profiles.map((profile) => ({
        info: { id: profile.id, label: profile.name, kind: 'profile' as const },
        configFile: profileConfigFile(profile),
        profile
      })),
      { info: { id: TERMINAL_SOURCE_ID, label: TERMINAL_LABEL, kind: 'terminal' as const }, configFile: deps.terminalFile }
    ]
  }

  async function syncDetailed(name: string, fromProfileId: string, toProfileIds: string[]) {
    if (!isValidServerName(name)) throw new McpSyncError('Invalid MCP server name')
    if (typeof fromProfileId !== 'string') throw new McpSyncError('Invalid source')
    if (!Array.isArray(toProfileIds) || toProfileIds.length === 0 || toProfileIds.some((id) => typeof id !== 'string')) {
      throw new McpSyncError('Choose at least one target profile')
    }
    const all = await sources()
    const from = all.find((s) => s.info.id === fromProfileId)
    if (!from) throw new McpSyncError('Unknown source')
    const targets = [...new Set(toProfileIds)].map((id) => {
      const target = all.find((s) => s.info.id === id)
      if (!target?.profile) throw new McpSyncError('Unknown target profile')
      if (isSourceOnly(target.profile)) throw new McpSyncError(sourceOnlyMessage(target.profile.name, 'mcp'))
      if (id === fromProfileId) throw new McpSyncError('The source cannot be its own target')
      return { profile: target.profile }
    })
    const results = await syncServer(name, { configFile: from.configFile }, targets, deps)
    log('info', 'mcp', 'sync', { server: name, from: fromProfileId, targets: results.length, ok: results.filter((r) => r.ok).length })
    return results
  }

  return {
    async sources() {
      return (await sources()).map((s) => s.info)
    },
    async drift() {
      const drifted: DriftSource[] = []
      for (const source of await sources()) {
        try {
          drifted.push({ id: source.info.id, servers: readUserServers(source.configFile) })
        } catch (error) {
          // An unreadable file is not "no servers": leave it out rather than report false gaps.
          if (!(error instanceof McpReadError)) throw error
          log('warn', 'mcp', 'unreadable config', { source: source.info.id })
        }
      }
      return computeDrift(drifted)
    },
    syncDetailed,
    async sync(name, fromProfileId, toProfileIds) {
      const results = await syncDetailed(name, fromProfileId, toProfileIds)
      const profiles = await deps.listProfiles()
      const failed = results.filter((r) => !r.ok)
      if (failed.length > 0) {
        const label = (id: string): string => profiles.find((p) => p.id === id)?.name ?? id
        throw new McpSyncError(failed.map((r) => `${label(r.profileId)}: ${r.message}`).join('; '))
      }
    }
  }
}
