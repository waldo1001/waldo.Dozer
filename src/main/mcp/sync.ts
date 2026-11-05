import { join } from 'node:path'
import { isSourceOnly, sourceOnlyMessage } from '../../shared/sourceOnly'
import type { McpSyncResult, Profile } from '../../shared/contracts'
import type { CliRunner } from '../platform/cli'
import { McpReadError, readUserServers } from './read'

export class McpSyncError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'McpSyncError'
  }
}

export interface SyncDeps {
  cli: Pick<CliRunner, 'run'>
  /** Builds the scrubbed env of one target profile (`buildSessionEnv`). */
  envFor: (profile: Profile) => Record<string, string>
}

/** Where a profile's user-scope servers live (docs/SDK-FACTS.md): `<configDir>/.claude.json`. */
export function profileConfigFile(profile: Pick<Profile, 'configDir'>): string {
  return join(profile.configDir, '.claude.json')
}

/** A name becomes a CLI argument, so it must not look like a flag. */
export function isValidServerName(name: unknown): name is string {
  return typeof name === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(name)
}

/** Every string inside env, headers and args: the values that must never reach a message. */
function sensitiveStrings(config: unknown): string[] {
  const found: string[] = []
  const server = config as Record<string, unknown>
  for (const field of ['env', 'headers']) {
    const bag = server[field]
    if (typeof bag === 'object' && bag !== null) for (const v of Object.values(bag)) if (typeof v === 'string') found.push(v)
  }
  if (Array.isArray(server['args'])) for (const a of server['args']) if (typeof a === 'string') found.push(a)
  return found.filter((v) => v.length >= 3)
}

function redact(text: string, config: unknown): string {
  let out = text
  for (const value of sensitiveStrings(config)) out = out.split(value).join('***')
  return out
}

/**
 * Decision 14: copies one user-scope server through the official `claude mcp add-json ... --scope user`, run with the
 * target profile's env. Never overwrites: a target that already has the name is reported as not ok.
 * Results carry no env values or headers, even when the CLI echoes them.
 */
export async function syncServer(
  name: string,
  from: { configFile: string },
  to: { profile: Profile }[],
  deps: SyncDeps
): Promise<McpSyncResult[]> {
  if (!isValidServerName(name)) throw new McpSyncError('Invalid MCP server name')
  const config = readUserServers(from.configFile)[name]
  if (config === undefined) throw new McpSyncError(`The source has no MCP server "${name}"`)
  const json = JSON.stringify(config)

  // Decision 60: a source-only profile is never a target; nothing is written before this is known for every target.
  for (const { profile } of to) if (isSourceOnly(profile)) throw new McpSyncError(sourceOnlyMessage(profile.name, 'mcp'))

  const results: McpSyncResult[] = []
  for (const { profile } of to) {
    let existing: Record<string, unknown>
    try {
      existing = readUserServers(profileConfigFile(profile))
    } catch (error) {
      const message = error instanceof McpReadError ? 'The target config file is unreadable; not changed' : 'The target config could not be read'
      results.push({ profileId: profile.id, ok: false, message })
      continue
    }
    if (Object.prototype.hasOwnProperty.call(existing, name)) {
      results.push({ profileId: profile.id, ok: false, message: 'Already has this server; not overwritten' })
      continue
    }
    const run = await deps.cli.run(['mcp', 'add-json', name, json, '--scope', 'user'], deps.envFor(profile))
    if (run.code === 0) {
      results.push({ profileId: profile.id, ok: true, message: 'added' })
    } else {
      const firstLine = redact(run.stderr.split('\n')[0] ?? '', config).slice(0, 200)
      results.push({ profileId: profile.id, ok: false, message: firstLine ? `claude mcp add-json failed (exit ${run.code}): ${firstLine}` : `claude mcp add-json failed (exit ${run.code})` })
    }
  }
  return results
}
