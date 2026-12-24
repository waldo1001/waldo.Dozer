import { realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { PermissionAnswer } from '../../../shared/contracts'
import { SCHEDULE_TOOL_NAMES } from '../../schedules/providerTools'
import { LINK_TOOL_NAMES } from '../codex/linkTools'
import type { CopilotRunMode } from './modes'
import { IMAGE_TOOL } from './pictures'

/**
 * Slice 74a, B5 (decisions 711 to 713, P1, P4, P5, P8): what Copilot may do by itself, what needs a card, and what is refused; and the
 * answers of a card as the SDK takes them. Pure but for `realpath`, which tests inject.
 */
export type CopilotPolicy = 'allow' | 'card' | { deny: string }

type Request = Record<string, unknown>
const isObject = (value: unknown): value is Request => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

export const CHAT_READ_DENIED = 'This is a read-only chat in its own folder.'
export const CHAT_WRITE_DENIED = 'This is a read-only chat: it does not change files.'
export const CHAT_SHELL_DENIED = 'This is a read-only chat: it does not run commands.'

/** B5.1: the text of a request kind Dozer does not handle (the runner shows the same text as a notice). */
export const unhandledText = (kind: string): string => `Dozer does not handle ${kind === '' ? 'unknown' : kind} requests yet.`

const defaultRealpath = (path: string): string => realpathSync(path)

/** The path with every symlink of its existing part resolved; the part that does not exist yet (a file about to be written) is kept as written. */
function canonical(path: string, realpath: (p: string) => string): string {
  const absolute = resolve(path)
  let existing = absolute
  const rest: string[] = []
  for (;;) {
    try {
      return rest.length === 0 ? realpath(existing) : join(realpath(existing), ...rest)
    } catch {
      const parent = dirname(existing)
      if (parent === existing) return absolute
      rest.unshift(existing.slice(parent.length).replace(/^[\\/]+/, ''))
      existing = parent
    }
  }
}

/** A path nobody can judge here: empty, or one the shell would expand (`~`, `$`, a backtick). It is never inside. */
function unjudgeable(path: string): boolean {
  return path === '' || path.startsWith('~') || path.includes('$') || path.includes('`')
}

/**
 * B5.1: the path, resolved (symlinks of its existing part followed), equals or is below the folder; whole segments only. An empty path, a
 * path that is not absolute and one the shell would expand are outside: only a path that can be read as it stands is judged.
 */
export function isInside(path: string, folder: string, realpath: (p: string) => string = defaultRealpath): boolean {
  if (unjudgeable(path) || !isAbsolute(path)) return false
  const target = canonical(path, realpath)
  const root = canonical(folder, realpath)
  const from = relative(root, target)
  return from === '' || (from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from))
}

/** The path a read or a write is about: the resolved one when Copilot gave it. */
function pathOf(request: Request): string {
  const kind = request['kind']
  const resolved = str(request['resolvedPath'])
  if (resolved !== '') return resolved
  return kind === 'write' ? str(request['fileName']) : str(request['path'])
}

/**
 * The paths of a shell request that lie outside the folder. A path is judged by what Copilot resolved it to (`resolvedPaths`), else against
 * its `resolvedWorkingDirectory`; a relative path with neither, and a path the shell would expand, count as outside.
 */
export function outsidePaths(request: Request, folder: string, realpath?: (p: string) => string): string[] {
  const paths = Array.isArray(request['possiblePaths']) ? (request['possiblePaths'] as unknown[]).filter((p): p is string => typeof p === 'string') : []
  const resolvedPaths = isObject(request['resolvedPaths']) ? request['resolvedPaths'] : {}
  const workingDirectory = str(request['resolvedWorkingDirectory'])
  return paths.filter((p) => {
    const resolved = str(resolvedPaths[p])
    if (resolved !== '') return !isInside(resolved, folder, realpath)
    if (unjudgeable(p)) return true
    if (isAbsolute(p)) return !isInside(p, folder, realpath)
    return workingDirectory === '' || !isAbsolute(workingDirectory) ? true : !isInside(join(workingDirectory, p), folder, realpath)
  })
}

/**
 * B5.1: the policy of one request. `folder` is the session's project folder or the chat folder. Autopilot (P1) and Accept edits (P5) allow
 * inside the folder only; a read inside one of `readRoots` (the session's skill roots, slice 82b P13, and the memory folder of an operator, slice 214a B4.5) is allowed in every mode; a custom tool named in `extraTools` (an operator's, slice 214a B4.3) is allowed like the link tools; a chat (P4) reads in its folder and fetches web addresses, and refuses writes and commands with a note to Copilot.
 */
export function copilotPolicy(mode: CopilotRunMode, request: Request, folder: string, realpath?: (p: string) => string, readRoots: readonly string[] = [], extraTools: readonly string[] = []): CopilotPolicy {
  const policy = basePolicy(mode, request, folder, realpath, readRoots, extraTools)
  // The SDK marks a request that managed policy wants a person to answer: the host never approves it by itself, whatever the mode says.
  return policy === 'allow' && request['managedApprovalRequired'] === true ? 'card' : policy
}

function basePolicy(mode: CopilotRunMode, request: Request, folder: string, realpath: ((p: string) => string) | undefined, readRoots: readonly string[], extraTools: readonly string[]): CopilotPolicy {
  const kind = str(request['kind'])
  switch (kind) {
    case 'read':
      if (isInside(pathOf(request), folder, realpath)) return 'allow' // P8: a read inside the folder never shows a card
      if (readRoots.some((root) => isInside(pathOf(request), root, realpath))) return 'allow' // slice 82b (P13): nor a read inside a skill root, in every mode
      return mode === 'chat' ? { deny: CHAT_READ_DENIED } : 'card'
    case 'write':
      if (mode === 'chat') return { deny: CHAT_WRITE_DENIED }
      return (mode === 'acceptEdits' || mode === 'autopilot') && isInside(pathOf(request), folder, realpath) ? 'allow' : 'card'
    case 'shell':
      if (mode === 'chat') return { deny: CHAT_SHELL_DENIED }
      return mode === 'autopilot' && outsidePaths(request, folder, realpath).length === 0 ? 'allow' : 'card'
    case 'url':
      return mode === 'chat' ? 'allow' : 'card'
    case 'mcp':
      return 'card'
    case 'memory':
      return 'allow' // decision 711 keeps memory on
    case 'custom-tool':
      // Slice 83a (B2.6, P2): Dozer' own session link tools run without a card in every mode, a chat included; any other custom tool is refused.
      // Slice 85 FIX (decision 962): so does the image generation tool, which Dozer switches on itself (decision 918); managed approval still makes it a card.
      return (LINK_TOOL_NAMES as readonly string[]).includes(str(request['toolName'])) || (SCHEDULE_TOOL_NAMES as readonly string[]).includes(str(request['toolName'])) || str(request['toolName']) === IMAGE_TOOL || extraTools.includes(str(request['toolName'])) ? 'allow' : { deny: unhandledText(kind) }
    default:
      return { deny: unhandledText(kind) }
  }
}

/** B5.4: the answer of a card as the SDK takes it. Never `approve-for-location`, never `approve-permanently`. */
export function copilotAnswer(answer: PermissionAnswer, request: Request): Record<string, unknown> {
  switch (answer.kind) {
    case 'allow_once':
    case 'allow_always': // slice 111 (B9): never sent (the manager refuses it for Copilot); treated like allow once
      return { kind: 'approve-once' }
    case 'allow_session': {
      if (request['canOfferSessionApproval'] !== true) return { kind: 'approve-once' }
      if (request['kind'] === 'write') return { kind: 'approve-for-session', approval: { kind: 'write' } }
      if (request['kind'] === 'shell') {
        const commands = Array.isArray(request['commands']) ? (request['commands'] as unknown[]) : []
        const identifiers = commands.flatMap((c) => (isObject(c) && typeof c['identifier'] === 'string' ? [c['identifier']] : []))
        if (identifiers.length === 0) return { kind: 'approve-once' }
        return { kind: 'approve-for-session', approval: { kind: 'commands', commandIdentifiers: identifiers } }
      }
      return { kind: 'approve-once' } // no session approval is offered for the other kinds
    }
    case 'deny':
      return typeof answer.note === 'string' && answer.note !== '' ? { kind: 'reject', feedback: answer.note } : { kind: 'reject' }
    default:
      return { kind: 'reject' } // stop, and an answer meant for a question
  }
}
