import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import type { Profile } from '../../../shared/contracts'
import { log } from '../../platform/log'
import { toCodexServer } from './mcpTranslate'

/**
 * Slice 73a, B1 (P4, P5, P8): what a Codex session gets of the setup a Claude session on the same profile gets: its MCP servers, the shared
 * `CLAUDE.md` as developer instructions, the project's `CLAUDE.md` through Codex's fallback file name, and the skills folder. Pure but for
 * two file reads, which the input may replace. Nothing is written anywhere (CODEX-ROADMAP rule; decision 80).
 */
export interface CodexMcpServer {
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  http_headers?: Record<string, string>
}

export interface CodexSetup {
  config: { mcp_servers?: Record<string, CodexMcpServer>; project_doc_fallback_filenames?: string[] }
  developerInstructions: string | null
  skillRoots: string[]
  notices: Array<{ level: 'info' | 'warning'; text: string }>
}

export interface CodexSetupInput {
  /** The profile of the session; null for a chat. */
  profile: Pick<Profile, 'sharedItems' | 'mcpServerNames'> | null
  chat: boolean
  /** `~/.claude`, the source dir. */
  sourceDir: string
  readMcpServerConfigs(names: readonly string[]): Record<string, unknown>
  /** May throw (a corrupt account file). */
  readAccountServers(): Record<string, unknown>
  /** Default: the file's text, null when it is missing or unreadable. */
  readFile?(path: string): string | null
  /** Default: the real path, null when the path does not exist. */
  realpath?(path: string): string | null
}

/** CODEX-FACTS X-8: 40 KiB were accepted; 64 KiB is the cap (decision 765 + P4). */
export const MAX_INSTRUCTIONS_BYTES = 65_536
export const INSTRUCTIONS_CUT_NOTICE = 'The shared CLAUDE.md is larger than 64 KiB; Codex got its first 64 KiB.'

const defaultReadFile = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}
const defaultRealpath = (path: string): string | null => {
  try {
    return existsSync(path) ? realpathSync(path) : null
  } catch {
    return null
  }
}

/** The text cut to `max` bytes at a line end (the last `\n` that fits); a text with no line end in range is cut at a character. */
export function cutAtLineEnd(value: string, max: number): string {
  if (Buffer.byteLength(value) <= max) return value
  const head = Buffer.from(value).subarray(0, max).toString('utf8').replace(/�$/, '')
  const end = head.lastIndexOf('\n')
  return end >= 0 ? head.slice(0, end + 1) : head
}

export function codexSetup(input: CodexSetupInput): CodexSetup {
  const notices: CodexSetup['notices'] = []
  const config: CodexSetup['config'] = {}
  const readFile = input.readFile ?? defaultReadFile
  const realpath = input.realpath ?? defaultRealpath

  // MCP servers: the profile's ticked ones, then the account's (the account wins a name clash, as `setups/options.ts`); a chat has the account's only (P8).
  let accountServers: Record<string, unknown> = {}
  try {
    accountServers = input.readAccountServers()
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    log('warn', 'sessions', 'MCP servers of the account skipped for Codex', { reason })
    notices.push({ level: 'warning', text: `The MCP servers added to this account were left out of this session. ${reason}` })
  }
  const names = input.chat || !input.profile ? [] : (input.profile.mcpServerNames ?? [])
  const profileServers = names.length > 0 ? input.readMcpServerConfigs(names) : {}
  const servers: Record<string, CodexMcpServer> = {}
  for (const [name, raw] of Object.entries({ ...profileServers, ...accountServers })) {
    const translated = toCodexServer(name, raw)
    if ('skip' in translated) notices.push({ level: 'info', text: translated.skip })
    else servers[name] = translated
  }
  if (Object.keys(servers).length > 0) config.mcp_servers = servers

  let developerInstructions: string | null = null
  const skillRoots: string[] = []
  const profile = input.chat ? null : input.profile
  if (profile && profile.sharedItems.includes('CLAUDE.md')) {
    const file = readFile(join(input.sourceDir, 'CLAUDE.md'))
    if (file !== null) {
      developerInstructions = cutAtLineEnd(file, MAX_INSTRUCTIONS_BYTES)
      if (developerInstructions.length < file.length) notices.push({ level: 'warning', text: INSTRUCTIONS_CUT_NOTICE })
    }
    // The project's own CLAUDE.md: Codex reads it only where there is no AGENTS.md (CODEX-FACTS X-7). Ticked with the shared one (P4, P5).
    config.project_doc_fallback_filenames = ['CLAUDE.md']
  }
  if (profile && profile.sharedItems.includes('skills')) {
    const real = realpath(join(input.sourceDir, 'skills'))
    if (real !== null) skillRoots.push(real)
  }
  return { config, developerInstructions, skillRoots, notices }
}
