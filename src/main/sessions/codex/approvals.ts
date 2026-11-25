import type { PermissionAnswer } from '../../../shared/contracts'
import { log } from '../../platform/log'
import { RpcError } from '../../codex/rpc'
import type { CodexHost } from './host'
import { answerLinkCall, type CodexLinks } from './linkTools'
import { cut, kindName, OUTPUT_CUT, type FileUpdateChange, type ToolRequestUserInputParams } from './translate'

/**
 * Slice 68a, B5 (decisions 677, 678; P3, P15): what Codex asks of the user, as cards, and the answers back. Never an amendment decision.
 */
export type CodexDecision = 'accept' | 'acceptForSession' | 'decline' | 'cancel'

/** P3: Allow once, Allow this command for the session, Deny, Stop. Anything else (an answer meant for a question) declines. */
export function codexDecision(answer: PermissionAnswer): CodexDecision {
  switch (answer.kind) {
    case 'allow_once':
    case 'allow_always': // slice 111 (B9): never sent (the manager refuses it for Codex); treated like allow once
      return 'accept'
    case 'allow_session':
      return 'acceptForSession'
    case 'stop':
      return 'cancel'
    default:
      return 'decline'
  }
}

/** Slice 73a, B4.2 (P1): the answer of an MCP call card, back to Codex (CODEX-FACTS X-1). Allow once accepts, Stop cancels, anything else declines; never a session grant. */
export function elicitationAnswer(answer: PermissionAnswer): { action: 'accept' | 'decline' | 'cancel'; content: Record<string, never> | null; _meta: null } {
  if (answer.kind === 'allow_once' || answer.kind === 'allow_always') return { action: 'accept', content: {}, _meta: null }
  if (answer.kind === 'stop') return { action: 'cancel', content: null, _meta: null }
  return { action: 'decline', content: null, _meta: null }
}

/** B5.3: the question card's input (`AskUserQuestion`), with the Codex ids kept beside it in order. */
export function questionInput(params: ToolRequestUserInputParams): Record<string, unknown> {
  return {
    questions: params.questions.map((q) => ({ question: q.question, header: q.header, multiSelect: false, options: q.options ?? [] })),
    codexQuestionIds: params.questions.map((q) => q.id)
  }
}

/** B5.3: the answers of the card by the text of the question, back to Codex by id. A skipped or denied card answers nothing. */
export function questionAnswers(input: Record<string, unknown>, answer: PermissionAnswer): { answers: Record<string, { answers: string[] }> } {
  const result: Record<string, { answers: string[] }> = {}
  if (answer.kind !== 'answer') return { answers: result }
  const given = answer.updatedInput['answers']
  const questions = Array.isArray(input['questions']) ? (input['questions'] as Array<{ question?: unknown }>) : []
  const ids = Array.isArray(input['codexQuestionIds']) ? (input['codexQuestionIds'] as unknown[]) : []
  if (typeof given !== 'object' || given === null) return { answers: result }
  questions.forEach((q, index) => {
    const id = ids[index]
    const value = typeof q.question === 'string' ? (given as Record<string, unknown>)[q.question] : undefined
    if (typeof id === 'string' && typeof value === 'string' && value !== '') result[id] = { answers: [value] }
  })
  return { answers: result }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** B5.2: a diff of a card is cut to 20,000 characters and says so. */
function cutDiff(diff: string): string {
  return diff.length > OUTPUT_CUT ? `${cut(diff)}\n… (cut)` : diff
}

export interface ServerRequestContext {
  host: CodexHost
  /** The latest known changes of each `fileChange` item (from `item/started` and `item/fileChange/patchUpdated`). */
  fileChanges: Map<string, FileUpdateChange[]>
  /** Counts up on Stop and on close: a card that is answered after one of them answers `cancel`, whatever it says. */
  epoch(): number
  /** Slice 78a (B2): the link tools of this session, when its thread started with them. */
  links?: () => CodexLinks | undefined
  /** Slice 78a (B2): ends a call that waits (Stop, the process ending). */
  callSignal?: () => AbortSignal
}

/** What a request for more access asked for, in words: `network`, `folders`, `network and folders`. */
function accessWords(permissions: unknown): string {
  const profile = isObject(permissions) ? permissions : {}
  const network = profile['network'] != null
  const folders = profile['fileSystem'] != null
  if (network && folders) return 'network and folders'
  if (network) return 'network'
  if (folders) return 'folders'
  return 'unknown access'
}

/** B5: the one handler of a runner's `peer.onRequest`. */
export function createServerRequestHandler(ctx: ServerRequestContext): (method: string, params: unknown) => Promise<unknown> {
  const { host } = ctx

  async function decide(toolName: 'CodexCommand' | 'CodexFileChange', input: Record<string, unknown>, reason: string | null): Promise<{ decision: CodexDecision }> {
    const epoch = ctx.epoch()
    const answer = await host.requestPermission({ toolName, input, hasSuggestions: false, blockedPath: null, decisionReason: reason })
    return { decision: ctx.epoch() !== epoch ? 'cancel' : codexDecision(answer) }
  }

  return async (method, params) => {
    const p = isObject(params) ? params : {}
    switch (method) {
      case 'item/commandExecution/requestApproval': {
        const reason = typeof p['reason'] === 'string' ? p['reason'] : null
        return decide('CodexCommand', { command: text(p['command']), cwd: text(p['cwd']), reason }, reason)
      }
      case 'item/fileChange/requestApproval': {
        const reason = typeof p['reason'] === 'string' ? p['reason'] : null
        const known = ctx.fileChanges.get(text(p['itemId'])) ?? []
        return decide('CodexFileChange', { reason, changes: known.map((c) => ({ path: c.path, kind: kindName(c.kind), diff: cutDiff(c.diff ?? '') })) }, reason)
      }
      case 'item/tool/requestUserInput': {
        const asked = params as ToolRequestUserInputParams
        const questions = Array.isArray(asked?.questions) ? asked.questions : []
        if (questions.some((q) => q.isSecret)) {
          host.notice('warn', 'Codex asked for a secret; Claunes does not pass secrets on.')
          return { answers: {} }
        }
        const input = questionInput({ ...asked, questions })
        const answer = await host.requestPermission({ toolName: 'AskUserQuestion', input, hasSuggestions: false, blockedPath: null, decisionReason: null })
        return questionAnswers(input, answer)
      }
      case 'item/permissions/requestApproval':
        host.notice('info', `Codex asked for more access (${accessWords(p['permissions'])}); Claunes declines this in Codex sessions.`)
        return { permissions: {}, scope: 'turn' }
      case 'mcpServer/elicitation/request': {
        // Slice 73a, B4.1: every MCP tool call asks (CODEX-FACTS X-1, X-2), in a session and in a chat. Missing `_meta` fields are null.
        const meta = isObject(p['_meta']) ? p['_meta'] : {}
        const orNull = (value: unknown): unknown => (value === undefined ? null : value)
        const epoch = ctx.epoch()
        const answer = await host.requestPermission({
          toolName: 'CodexMcpCall',
          input: {
            server: typeof p['serverName'] === 'string' ? p['serverName'] : null,
            tool: orNull(meta['tool_name']),
            params: orNull(meta['tool_params_display'] ?? meta['tool_params']),
            description: orNull(meta['tool_description']),
            message: typeof p['message'] === 'string' ? p['message'] : null
          },
          hasSuggestions: false,
          blockedPath: null,
          decisionReason: null
        })
        return elicitationAnswer(ctx.epoch() !== epoch ? { kind: 'stop' } : answer)
      }
      case 'item/tool/call':
        // Slice 78a, B2.2 (decision 821): a dynamic tool of Claunes' own; anything else is answered as unknown, never an RPC error. [Not verified live.]
        return answerLinkCall(p, ctx.links?.(), ctx.callSignal?.())
      default:
        log('warn', 'codex', 'server request not handled', { method })
        throw new RpcError(-32601, `Claunes does not handle ${method}.`)
    }
  }
}
