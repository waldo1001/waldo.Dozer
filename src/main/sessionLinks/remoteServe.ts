import type { TargetDeps } from '../assistant/targets'
import { redact } from '../archive/index/redact'
import type { SessionManager } from '../sessions/manager'
import { GONE, reasonToStop } from './service'
import { renderRead, renderWait, type LinkSubject } from './view'

/**
 * Slice 258b (B4): what this computer answers to the link calls of another one. `from` is the caller's name here, taken from the connection,
 * never from the payload; the payload is another computer's and is read field by field.
 */
export function createRemoteServe(deps: { manager(): SessionManager; targets(): TargetDeps | undefined }): (from: string, method: string, payload: unknown) => Promise<unknown> {
  return async (from, method, payload) => {
    const input = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<string, unknown>
    const text = (key: string): string => (typeof input[key] === 'string' ? (input[key] as string) : '')
    const whole = (key: string): number | undefined => (Number.isSafeInteger(input[key]) ? (input[key] as number) : undefined)
    const gone = { text: GONE, isError: true }
    /** A session of this computer that may be read from another one: a Dozer session, as every local grant is (slice 258d, B7.3). */
    const subjectOf = (id: string): LinkSubject | undefined => {
      const subject = deps.manager().linkSubject(id)
      return subject?.summary.origin === 'dozer' ? subject : undefined
    }
    switch (method) {
      case 'list':
        return deps.manager().listSessionsForRemote()
      case 'peek': {
        if (input.read !== true) return deps.manager().peekForRemote(text('id'))
        // The peek before a read card: exactly the session `links:read` would read, so no continuation and none of the refusals of a send.
        const subject = subjectOf(text('id'))
        if (!subject) return gone
        const provider = subject.provider === 'codex' ? 'Codex' : subject.provider === 'copilot' ? 'Copilot' : 'Claude'
        return { id: subject.summary.id, title: redact(subject.summary.title), accountLabel: subject.accountLabel, provider }
      }
      case 'send':
        return deps.manager().receiveFromRemote(from, { id: text('id'), senderId: text('senderId'), senderTitle: text('senderTitle'), message: text('message') })
      case 'notices':
        return deps.manager().takeRemoteNotices(from, input.notices)
      // B7.3, B7.4: the card or the grant was checked on the asking computer; only this computer's sessions are read here.
      case 'read': {
        const subject = subjectOf(text('id'))
        if (!subject) return gone
        const out = renderRead(subject, await deps.manager().linkEvents(subject.summary.id), { before: whole('before'), after: whole('after'), entry: whole('entry') })
        return 'error' in out ? { text: out.error, isError: true } : { text: out.text, isError: false }
      }
      case 'waitCheck': {
        const subject = subjectOf(text('id'))
        if (!subject) return gone
        const reason = reasonToStop(subject, whole('waitedMs') ?? 0)
        if (reason === null) return { done: false }
        return { done: true, text: renderWait(subject, await deps.manager().linkEvents(subject.summary.id), reason) }
      }
      default:
        return { text: 'Not available yet.', isError: true }
    }
  }
}
