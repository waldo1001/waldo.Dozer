import type { ChatEvent, SessionStatus, SessionSummary } from '../../shared/contracts'
import { HEADER_LEAD, LINK_SCHEME, nestedHeader } from '../../shared/nestedSessions'
import { sessionLinkOf } from '../../shared/sessionLinks'
import { redact } from '../archive/index/redact'

/** Slice 62 (B13-B15, decisions 582, 588, 592): what a parent is told when the task it gave a nested session ends. Pure. */

export const NOTICE_REPLY_MAX = 2_000
export const NOTICE_ERRORS_MAX = 300

/** B13: how the task ended, the first row that matches. */
export function outcomeOf(child: SessionSummary, events: readonly ChatEvent[], continuationId: string | null): string {
  if (continuationId !== null) return `was continued as ${sessionLinkOf(continuationId)}`
  if (child.status === 'done') return 'was marked done'
  if (child.usageLimit) return 'ran out of usage'
  if (child.status === 'error') {
    const last = [...events].reverse().find((e): e is Extract<ChatEvent, { type: 'turn_result' }> => e.type === 'turn_result' && !e.success)
    // One line: `splitNotice` reads the outcome back from the second line of the notice.
    const errors = last ? last.errors.join('; ').replace(/\s*[\r\n]+\s*/g, ' ').slice(0, NOTICE_ERRORS_MAX) : ''
    return errors === '' ? 'failed' : `failed: ${errors}`
  }
  if (child.status === 'interrupted') return 'was stopped'
  return 'finished'
}

/** The text of the last top-level assistant message that has any, masked first and then cut to its last characters. */
export function lastReply(events: readonly ChatEvent[]): string {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i] as ChatEvent
    if (e.type !== 'assistant_message' || (e.parentToolUseId ?? null) !== null) continue
    const text = e.blocks.flatMap((b) => (b.type === 'text' && b.text.length > 0 ? [b.text] : [])).join('\n')
    if (text === '') continue
    const masked = redact(text)
    return masked.length > NOTICE_REPLY_MAX ? masked.slice(masked.length - NOTICE_REPLY_MAX) : masked
  }
  return 'none'
}

/** B14 */
export function renderNotice(child: Pick<SessionSummary, 'id' | 'title'>, outcome: string, events: readonly ChatEvent[]): string {
  return `${nestedHeader({ direction: 'child', sessionId: child.id, title: child.title })}\nThe task you gave it ${outcome}.\nLast reply:\n${lastReply(events)}`
}

/** The title and the outcome of a text made by `renderNotice`; null for any other text. */
export function splitNotice(text: string): { title: string; outcome: string } | null {
  const header = new RegExp(`^${HEADER_LEAD}From nested session "(.*)" ${LINK_SCHEME}[0-9a-f-]{36}\\nThe task you gave it (.*)\\.\\n`).exec(text)
  return header ? { title: header[1] as string, outcome: header[2] as string } : null
}

/** B15: the info notice of a parent that cannot take the message. `interrupted` reads stopped, `error` failed, an unstarted session done. */
export function renderNotSent(childTitle: string, outcome: string, parentStatus: SessionStatus, started: boolean, provider: 'Claude' | 'Codex' | 'Copilot' = 'Claude'): string {
  const word = !started ? 'done' : parentStatus === 'interrupted' ? 'stopped' : parentStatus === 'error' ? 'failed' : 'done'
  return `Nested session "${childTitle}" ${outcome}. Not sent to ${provider}: this session is ${word}.`
}

/** Slice 167a (B3.1, P6): a run never takes a child's notice as a turn; this is the info line it gets instead. */
export function renderRunNotSent(childTitle: string, outcome: string): string {
  return `Nested session "${childTitle}" ${outcome}. Not sent to Claude: this is a scheduled run.`
}
