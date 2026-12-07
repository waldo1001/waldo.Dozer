import type { LoginCommandsResult } from '../../shared/contracts'
import { quoteWord } from '../sessions/mcpSignInNote'
import { serverHasSecrets } from './secrets'

/**
 * Slice 154a (decisions 1756-1771): the commands that register an MCP server on an account exactly as the session gets it, then log in.
 *
 * The CLI keys a login on `name|sha256({type,url,headers||{}})[:16]` (docs/SDK-FACTS.md, "MCP login and headers (slice 154)"), so a registration
 * without the headers gets a login the session never finds. The config is therefore copied whole, `JSON.stringify` of the object as stored,
 * through a quoted heredoc so no header value reaches argv (decision 80). Claunes never runs these commands itself (decisions 113, 196);
 * the user pastes them in a terminal. Nothing in this file logs: the config may hold secrets.
 */

/** A refusal whose message is shown to the user. */
export class LoginCommandsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LoginCommandsError'
  }
}

export interface LoginBlock {
  text: string
  /** Whether the config looks secret (a header or an env value): the user is told the clipboard holds it. */
  secrets: boolean
}

export const HEREDOC_END = 'CLAUNES_MCP_JSON'

/** The five lines of B1.2, each ending in a newline so the last one runs on paste. */
export function loginCommandBlock(configDir: string, name: string, config: unknown, platform: NodeJS.Platform): LoginBlock {
  if (typeof config !== 'object' || config === null || Array.isArray(config)) throw new LoginCommandsError('Only an http or sse server has a login.')
  const type = (config as Record<string, unknown>)['type']
  if (type !== 'http' && type !== 'sse') throw new LoginCommandsError('Only an http or sse server has a login.')
  if (platform === 'win32') throw new LoginCommandsError('Copy login commands is not available on Windows yet.')
  const dir = quoteWord(configDir)
  const word = quoteWord(name)
  const text = [
    `CLAUDE_CONFIG_DIR=${dir} claude mcp remove ${word} --scope user 2>/dev/null`,
    `CLAUDE_CONFIG_DIR=${dir} claude mcp add-json ${word} - --scope user <<'${HEREDOC_END}'`,
    JSON.stringify(config),
    HEREDOC_END,
    `CLAUDE_CONFIG_DIR=${dir} claude mcp login ${word}`,
    ''
  ].join('\n')
  return { text, secrets: serverHasSecrets(config) }
}

/** Turns an error of B2/B3 into the result. A plain error never quotes itself: its text could hold a header value. */
export function toLoginResult(error: unknown): LoginCommandsResult {
  if (error instanceof LoginCommandsError) return { ok: false, error: error.message }
  return { ok: false, error: 'Claunes could not build the login commands.' }
}
