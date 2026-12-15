import type { PermissionRequest } from '../../shared/contracts'
import { redact } from '../archive/index/redact'

/** Slice 176 B4: a command longer than this is never shown whole. */
export const WHOLE_MAX = 2_000

/** The only keys of a Claude `Bash` request that leave the command as it reads: anything else (a sandbox switch, a background run) changes what Allow means. */
const BASH_KEYS: ReadonlySet<string> = new Set(['command', 'description', 'timeout'])

function commandOf(request: PermissionRequest, projectPath: string): unknown {
  const { toolName, input } = request
  if (toolName === 'Bash') return Object.keys(input).every((k) => BASH_KEYS.has(k)) ? input['command'] : null
  if (toolName === 'CodexCommand') {
    const cwd = input['cwd']
    return cwd === undefined || cwd === '' || cwd === projectPath ? input['command'] : null
  }
  if (toolName === 'CopilotRequest') return input['kind'] === 'shell' ? input['command'] : null
  return null
}

/**
 * B4: the whole command of a plain shell request (Claude Bash, Codex command, Copilot shell), or null. `BrainPending.text` is JSON cut at
 * 300 characters, so only main can tell the renderer the whole command; and only when nothing in it needs the card: no path outside the
 * folder, at most 2,000 characters, and nothing `redact` would mask.
 */
export function wholeRequest(request: PermissionRequest, projectPath: string): string | null {
  if (request.blockedPath) return null
  const command = commandOf(request, projectPath)
  if (typeof command !== 'string' || command === '' || command.length > WHOLE_MAX) return null
  return redact(command) === command ? command : null
}
