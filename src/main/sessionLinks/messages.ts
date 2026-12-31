import type { ChatEvent, SessionStatus, SessionSummary } from '../../shared/contracts'
import { HEADER_LEAD, LINK_SCHEME, LIST_MAX, nestedHeader, type NestedDirection } from '../../shared/nestedSessions'
import { COMPUTER_TOKEN, sessionLinkOf } from '../../shared/sessionLinks'
import { redact } from '../archive/index/redact'
import { lastReply } from '../nested/notice'
import { statusLine, waitingOn, type LinkSubject } from './view'

/** Slice 121 (B5.8, B8, B9, decisions 1381-1398): the pure half of messages between sessions. */

/**
 * B5.8: how many messages in a row to one receiver went through without a card. Keys are `${senderId}>${receiverId}`.
 * Memory only; the sixth message shows the card again (decision 1385).
 */
export class CardlessBrake {
  private readonly counts = new Map<string, number>()

  add(pairKey: string): void {
    this.counts.set(pairKey, (this.counts.get(pairKey) ?? 0) + 1)
  }

  count(pairKey: string): number {
    return this.counts.get(pairKey) ?? 0
  }

  reset(pairKey: string): void {
    this.counts.delete(pairKey)
  }

  /** Every pair that has `sessionId` as sender or as receiver goes back to 0. */
  resetSession(sessionId: string): void {
    for (const key of [...this.counts.keys()]) {
      const cut = key.indexOf('>')
      if (key.slice(0, cut) === sessionId || key.slice(cut + 1) === sessionId) this.counts.delete(key)
    }
  }
}

/** The newest of a session's start and end (as `buildSpaces.ts` reads it; copied, that file is not this slice's). ISO strings compare as text. */
export function activityOf(s: Pick<SessionSummary, 'startedAt' | 'endedAt'>): string {
  return s.endedAt !== null && s.endedAt > s.startedAt ? s.endedAt : s.startedAt
}

const oneLine = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, ' ')

export interface ListRow {
  subject: LinkSubject
  /** 'child': nested under the reader; 'parent': the reader's parent. */
  relation: 'child' | 'parent' | null
}

const providerOf = (subject: Pick<LinkSubject, 'provider'>): 'Claude' | 'Codex' | 'Copilot' => (subject.provider === 'codex' ? 'Codex' : subject.provider === 'copilot' ? 'Copilot' : 'Claude')

/** B9.3: the text `list_sessions` answers. */
export function renderSessionList(rows: readonly ListRow[], total: number): string {
  if (rows.length === 0) return 'No other open Dozer sessions.'
  const lines = [`Open Dozer sessions (${total}). Listing them gives no access to read them.`]
  for (const { subject, relation } of rows) {
    const { summary, pending } = subject
    const status = pending.length > 0 ? `${statusLine(summary, pending)} (${pending.map(waitingOn).join(' | ')})` : statusLine(summary, pending)
    const rel = relation === 'child' ? ' | nested under this session' : relation === 'parent' ? ' | parent of this session' : ''
    lines.push(`- "${oneLine(redact(summary.title))}" ${sessionLinkOf(summary.id)} | ${status} | ${subject.accountLabel} (${providerOf(subject)}) | ${summary.projectPath}${rel}`)
  }
  if (total > LIST_MAX) lines.push(`${total - LIST_MAX} more not shown.`) // rows are LIST_MAX at most; the caller dropped rows without a subject before counting
  return lines.join('\n')
}

/** B8.1: what a sender is told when the turn its message started ends. The header says who the receiver is, seen from the sender. */
export function renderMessageNotice(receiver: Pick<SessionSummary, 'id' | 'title'>, direction: NestedDirection, outcome: string, events: readonly ChatEvent[]): string {
  return `${nestedHeader({ direction, sessionId: receiver.id, title: receiver.title })}\nThe turn after your message ${outcome}.\nLast reply:\n${lastReply(events)}`
}

/** B8.3: the title and the outcome of a text made by `renderMessageNotice`; null for any other text. */
export function splitMessageNotice(text: string): { title: string; outcome: string } | null {
  const header = new RegExp(`^${HEADER_LEAD}From (?:parent session|nested session|session) "(.*)" ${LINK_SCHEME}[0-9a-f-]{36}(?:@${COMPUTER_TOKEN})?\\nThe turn after your message (.*)\\.\\n`).exec(text)
  return header ? { title: header[1] as string, outcome: header[2] as string } : null
}

/** B8.2: the info notice of a sender that cannot take the notice. As `renderNotSent`: `interrupted` reads stopped, `error` failed, an unstarted session done. */
export function renderMessageNotSent(title: string, outcome: string, status: SessionStatus, started: boolean, provider: 'Claude' | 'Codex' | 'Copilot'): string {
  const word = !started ? 'done' : status === 'interrupted' ? 'stopped' : status === 'error' ? 'failed' : 'done'
  return `Session "${title}": the turn after your message ${outcome}. Not sent to ${provider}: this session is ${word}.`
}

/** B7.3: a queued message that is dropped. */
export function renderNotDelivered(title: string, status: 'done' | 'interrupted' | 'error'): string {
  const word = status === 'done' ? 'is done' : status === 'interrupted' ? 'was stopped' : 'failed'
  return `Message to "${title}" not delivered: that session ${word}.`
}
