import { parseSessionLink } from '../../shared/sessionLinks'
import type { ChatEvent } from '../../shared/contracts'
import type { BrainActivity } from '../brain/activity'
import type { LinkGrants } from './grants'
import { renderRead, renderWait, type LinkSubject } from './view'

/** Slice 48 (B9-B12): the two tools' logic, with everything outside it injected. */

export const WAIT_POLL_MS = 1_000
export const WAIT_MAX_MS = 600_000

export interface LinkServiceDeps {
  grants: LinkGrants
  /** `manager.linkSubject`: undefined for an unknown, imported or outside session. */
  subject(id: string): LinkSubject | undefined
  /** The id and what it continues, at most 21 ids (B12). */
  chain(id: string): string[]
  loadEvents(id: string): Promise<ChatEvent[]>
  /** True while the reader's own turn is working or waiting. */
  readerBusy(readerId: string): boolean
  now(): number
  sleep(ms: number): Promise<void>
  /** Slice 62: `manager.startNested`. Absent where nesting is not wired. */
  startNested?(parentId: string, input: { title: string; prompt: string }, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 121 (B3.6): `manager.sendToSession` and `manager.listSessions`. Absent where messages are not wired. */
  sendMessage?(senderId: string, input: { link: string; message: string }, signal?: AbortSignal): Promise<LinkResult>
  listSessions?(readerId: string): Promise<LinkResult>
  /** Slice 97 (B2): told of every read and wait, for the brain's sparks. Absent where the brain is not wired. */
  activity?: BrainActivity
}

export type LinkResult = { text: string; isError: boolean }

const refuse = (text: string): LinkResult => ({ text, isError: true })

const NOT_A_LINK = 'That is not a session link. A link looks like claunes://session/<id>.'
const OWN_LINK = 'That link is this session itself.'
const NO_ACCESS = "This session has no access to that session. Only links the user typed or pasted into this session's own messages count. Ask the user to paste the link here."
const GONE = 'That session no longer exists in Claunes.'
const MESSAGES_OFF = 'Messages between sessions are not available.'

export class LinkService {
  constructor(private readonly deps: LinkServiceDeps) {}

  /** B12: a grant for the target, or for a session the target continues. */
  private canRead(readerId: string, targetId: string): boolean {
    return this.deps.chain(targetId).some((id) => this.deps.grants.has(readerId, id))
  }

  /** The refusals shared by both tools; `id` when the call may go on. */
  private check(readerId: string, link: string): { id: string } | LinkResult {
    const id = parseSessionLink(link)
    if (id === null) return refuse(NOT_A_LINK)
    if (id === readerId) return refuse(OWN_LINK)
    if (!this.canRead(readerId, id)) return refuse(NO_ACCESS)
    return { id }
  }

  async read(readerId: string, input: { link: string; before?: number; after?: number; entry?: number }): Promise<LinkResult> {
    const checked = this.check(readerId, input.link)
    if ('text' in checked) return checked
    const subject = this.deps.subject(checked.id)
    if (!subject) return refuse(GONE)
    if ([input.before, input.after, input.entry].filter((v) => v !== undefined).length > 1) return refuse('Use only one of before, after and entry.')
    this.deps.activity?.read(readerId, checked.id) // slice 97 (B2.2): the access check passed and the session exists
    const events = await this.deps.loadEvents(checked.id)
    const out = renderRead(subject, events, { before: input.before, after: input.after, entry: input.entry })
    return 'error' in out ? refuse(out.error) : { text: out.text, isError: false }
  }

  async wait(readerId: string, input: { link: string }, signal?: AbortSignal): Promise<LinkResult> {
    const checked = this.check(readerId, input.link)
    if ('text' in checked) return checked
    const started = this.deps.now()
    this.deps.activity?.waitStart(readerId, checked.id) // slice 97 (B2.2)
    try {
      for (;;) {
        if (!this.deps.readerBusy(readerId) || signal?.aborted) return { text: 'Wait cancelled.', isError: false }
        const subject = this.deps.subject(checked.id)
        if (!subject) return refuse(GONE)
        const reason = this.reasonToStop(subject, this.deps.now() - started)
        if (reason !== null) return { text: renderWait(subject, await this.deps.loadEvents(checked.id), reason), isError: false }
        await this.deps.sleep(WAIT_POLL_MS)
      }
    } finally {
      this.deps.activity?.waitEnd(readerId, checked.id)
    }
  }

  /** Slice 62 (B6): the parent is the reader of the server this tool was built on; the manager does the checks, the card and the start. */
  async start(readerId: string, input: { title: string; prompt: string }, signal?: AbortSignal): Promise<LinkResult> {
    if (!this.deps.startNested) return refuse('Nested sessions are not available.')
    return this.deps.startNested(readerId, input, signal)
  }

  /** Slice 121 (B3.6): the sender is the reader of the server this tool was built on; the manager does the checks, the card and the delivery. */
  async send(readerId: string, input: { link: string; message: string }, signal?: AbortSignal): Promise<LinkResult> {
    if (!this.deps.sendMessage) return refuse(MESSAGES_OFF)
    return this.deps.sendMessage(readerId, input, signal)
  }

  async list(readerId: string): Promise<LinkResult> {
    if (!this.deps.listSessions) return refuse(MESSAGES_OFF)
    return this.deps.listSessions(readerId)
  }

  /** B9: the first row that matches, else null (keep waiting). */
  private reasonToStop(subject: LinkSubject, waited: number): string | null {
    const { summary } = subject
    if (summary.started === false) return 'the session has not started'
    if (subject.continuedAs !== null) return 'the session was continued on another account'
    if (summary.status === 'done') return 'the session is marked done'
    if (summary.status === 'waiting') return 'the session needs the user'
    if (summary.status === 'error') return 'the session failed'
    if (summary.status === 'interrupted') return 'the session was interrupted'
    if (summary.usageLimit) return 'the session is out of usage'
    if (summary.status === 'idle' && subject.runningSubagents === 0) return 'the session finished its turn'
    if (waited >= WAIT_MAX_MS) return `still working after 10 minutes (${subject.runningSubagents} subagents running); call wait_for_session again to keep waiting`
    return null
  }
}
