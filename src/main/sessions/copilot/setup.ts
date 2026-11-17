import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import type { MCPServerConfig } from '@github/copilot-sdk'
import type { Profile } from '../../../shared/contracts'
import { log } from '../../platform/log'
import { cutAtLineEnd, MAX_INSTRUCTIONS_BYTES } from '../codex/setup'
import { toCopilotServer } from './mcpTranslate'

/**
 * Slice 82b, B1 (P1, P3, P5, P7, P8, P9, P18): what a Copilot session gets of the setup a Claude session on the same profile gets: its MCP servers,
 * the shared `CLAUDE.md` as appended instructions and the skills folder. Pure but for two file reads, which the input may replace. Nothing is
 * written anywhere (decisions 62, 63, 80): the setup travels in the JSON-RPC body of `createSession` and `resumeSession`.
 */
export type CopilotMcpServer =
  | { type: 'stdio'; command: string; args?: string[]; env?: Record<string, string> }
  | { type: 'http' | 'sse'; url: string; headers?: Record<string, string> }

/** Typecheck line: the hand-written server type stays assignable to the SDK's `MCPServerConfig`. */
export const SDK_COMPATIBLE: CopilotMcpServer extends MCPServerConfig ? true : never = true

export interface CopilotSetup {
  session: {
    mcpServers?: Record<string, CopilotMcpServer>
    systemMessage?: { mode: 'append'; content: string }
    skillDirectories?: string[]
    /** P3: always in memory, so no token lands in the OS keychain. */
    mcpOAuthTokenStorage: 'in-memory'
    /** P18: always sent, always false (add-only to the spec's shape): a cloned repo's `.mcp.json` and hooks are not loaded by Claunes' choice. */
    enableConfigDiscovery: false
  }
  skillRoots: string[]
  notices: Array<{ level: 'info' | 'warn'; text: string }>
}

export interface CopilotSetupInput {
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

export const INSTRUCTIONS_CUT_NOTICE_COPILOT = 'The shared CLAUDE.md is larger than 64 KiB; Copilot got its first 64 KiB.'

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

export function copilotSetup(input: CopilotSetupInput): CopilotSetup {
  const notices: CopilotSetup['notices'] = []
  const session: CopilotSetup['session'] = { mcpOAuthTokenStorage: 'in-memory', enableConfigDiscovery: false }
  const skillRoots: string[] = []
  const readFile = input.readFile ?? defaultReadFile
  const realpath = input.realpath ?? defaultRealpath

  // MCP servers: the profile's ticked ones, then the account's (the account wins a name clash); a chat has the account's only (P9).
  let accountServers: Record<string, unknown> = {}
  try {
    accountServers = input.readAccountServers()
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    log('warn', 'sessions', 'MCP servers of the account skipped for Copilot', { reason })
    notices.push({ level: 'warn', text: `The MCP servers added to this account were left out of this session. ${reason}` })
  }
  const names = input.chat || !input.profile ? [] : (input.profile.mcpServerNames ?? [])
  const profileServers = names.length > 0 ? input.readMcpServerConfigs(names) : {}
  const servers: Record<string, CopilotMcpServer> = {}
  for (const [name, raw] of Object.entries({ ...profileServers, ...accountServers })) {
    const translated = toCopilotServer(name, raw)
    if ('skip' in translated) notices.push({ level: 'info', text: translated.skip })
    else servers[name] = translated
  }
  if (Object.keys(servers).length > 0) session.mcpServers = servers

  const profile = input.chat ? null : input.profile
  if (profile && profile.sharedItems.includes('CLAUDE.md')) {
    const file = readFile(join(input.sourceDir, 'CLAUDE.md'))
    if (file !== null) {
      const content = cutAtLineEnd(file, MAX_INSTRUCTIONS_BYTES)
      session.systemMessage = { mode: 'append', content }
      if (content.length < file.length) notices.push({ level: 'warn', text: INSTRUCTIONS_CUT_NOTICE_COPILOT })
    }
  }
  if (profile && profile.sharedItems.includes('skills')) {
    const real = realpath(join(input.sourceDir, 'skills'))
    if (real !== null) {
      session.skillDirectories = [real]
      skillRoots.push(real)
    }
  }
  return { session, skillRoots, notices }
}
