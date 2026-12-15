import type { BrainPending, BrainSnapshot, ChatEvent, PermissionRequest, SessionSummary } from '../../shared/contracts'
import { waitingOn } from '../sessionLinks/view'
import { wholeRequest } from './wholeRequest'

/**
 * Slice 97a (B3.1): what the brain screen needs from main besides the summaries it already has: the grants between open sessions, the
 * oldest pending request of each live session, and the last assistant text of each live session. Pure: everything is injected.
 */
export interface BrainSnapshotDeps {
  grants: { list(): { readerId: string; targetId: string; createdAt: string }[] }
  summaries(): SessionSummary[]
  pending(id: string): PermissionRequest[]
  /** Live sessions only: undefined for one that is not in memory. */
  events(id: string): readonly ChatEvent[] | undefined
  /** Slice 176 (B3): the time (ms) of the last real activity of a live session; undefined when unknown. */
  lastActivity(id: string): number | undefined
  now(): number
}

/** Slice 176 (B3, P2): a working session with no running task and nothing done for this long is quiet. */
export const QUIET_MS = 600_000

/** P18: the first 160 characters, whitespace collapsed. */
export const LAST_OUTPUT_MAX = 160
const QUESTION_PREFIX = 'Question: '

const open = (s: SessionSummary | undefined): s is SessionSummary => s !== undefined && s.origin === 'claunes' && s.status !== 'done'

function pendingOf(request: PermissionRequest, projectPath: string): BrainPending {
  const question = request.toolName === 'AskUserQuestion'
  const text = waitingOn(request)
  const whole = wholeRequest(request, projectPath)
  return { requestId: request.id, kind: question ? 'question' : 'permission', text: question && text.startsWith(QUESTION_PREFIX) ? text.slice(QUESTION_PREFIX.length) : text, ...(whole === null ? {} : { whole }) }
}

function lastOutputOf(events: readonly ChatEvent[]): string | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!
    if (event.type !== 'assistant_message' || event.parentToolUseId) continue
    const texts = event.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : []))
    if (texts.length === 0) continue
    const text = texts.join(' ').replace(/\s+/g, ' ').trim()
    return text.length > LAST_OUTPUT_MAX ? text.slice(0, LAST_OUTPUT_MAX) + '…' : text
  }
  return undefined
}

export function buildBrainSnapshot(deps: BrainSnapshotDeps): BrainSnapshot {
  const byId = new Map(deps.summaries().map((s) => [s.id, s]))
  const links = deps.grants
    .list()
    .filter((g) => open(byId.get(g.readerId)) && open(byId.get(g.targetId)))
    .map((g) => ({ readerId: g.readerId, targetId: g.targetId }))
  const pending: BrainSnapshot['pending'] = {}
  const lastOutput: BrainSnapshot['lastOutput'] = {}
  const quiet: Record<string, string> = {}
  const now = deps.now()
  for (const summary of byId.values()) {
    if (!open(summary)) continue
    const oldest = deps.pending(summary.id)[0]
    if (oldest) pending[summary.id] = pendingOf(oldest, summary.projectPath)
    const events = deps.events(summary.id)
    const text = events ? lastOutputOf(events) : undefined
    if (text !== undefined && text !== '') lastOutput[summary.id] = text
    const last = summary.status === 'working' && !(summary.runningTasks && summary.runningTasks > 0) ? deps.lastActivity(summary.id) : undefined
    if (last !== undefined && now - last >= QUIET_MS) quiet[summary.id] = new Date(last).toISOString()
  }
  return { links, pending, lastOutput, quiet }
}
