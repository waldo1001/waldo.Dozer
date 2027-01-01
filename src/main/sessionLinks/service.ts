import { REMOTE_WAIT_POLL_MS, type RemoteLinksPort } from '../../shared/remoteLinks'
import { parseSessionRef } from '../../shared/sessionLinks'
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
  startNested?(parentId: string, input: { title: string; prompt: string; profile?: string }, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 175 (B2.5): `manager.startLinked`, `manager.listSpaces` and `manager.listProfiles`. Absent where linked sessions are not wired. */
  startLinked?(starterId: string, input: { title: string; prompt: string; space: string; profile?: string }, signal?: AbortSignal): Promise<LinkResult>
  listSpaces?(computer?: string): Promise<LinkResult>
  listProfiles?(computer?: string): Promise<LinkResult>
  /** Slice 258e (B8.3): `manager.startLinkedRemote`: a linked session on another computer. */
  startLinkedRemote?(starterId: string, input: { title: string; prompt: string; space: string; profile?: string; computer: string }, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 232 (B2): marks a session the starter started Done; absent where marking is not available. Slice 258e: `computer` for one elsewhere. */
  markStartedDone?(starterId: string, targetId: string, computer?: string, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 121 (B3.6): `manager.sendToSession` and `manager.listSessions`. Absent where messages are not wired. */
  sendMessage?(senderId: string, input: { link: string; message: string }, signal?: AbortSignal): Promise<LinkResult>
  listSessions?(readerId: string): Promise<LinkResult>
  /** Slice 97 (B2): told of every read and wait, for the brain's sparks. Absent where the brain is not wired. */
  activity?: BrainActivity
  /** Slice 152d (D8): `manager.askReadAccess`: the card of an Assistant chat that reads a session it has no grant for. Absent where it is not wired. Slice 258d: `remote` for a session on another computer. */
  askRead?(readerId: string, targetId: string, signal?: AbortSignal, remote?: RemoteReadTarget): Promise<boolean>
  /** Slice 258d (B7): the other computers; `isLocal` is true for an id that is a session known on this computer. Absent: a link with a computer is refused. */
  remote?: Pick<RemoteLinksPort, 'find' | 'call'> & { isLocal(id: string): boolean }
  /** Slice 152d (D8): `manager.hasSessionRead`: the reader was allowed to read the target by such a card. */
  sessionRead?(readerId: string, targetId: string): boolean
}

/** Slice 258d (B7.1): what the read card shows of a session on another computer. Every field but `computer` is as that computer sent it. */
export interface RemoteReadTarget {
  title: string
  computer: string
  accountLabel: string
  provider: string
}

/** Slice 152d (D8): `readAsk` is set on the server of an Assistant chat only; then a read without a grant asks a card first. */
export interface ReadOptions {
  readAsk?: boolean
}

export type LinkResult = { text: string; isError: boolean }

const refuse = (text: string): LinkResult => ({ text, isError: true })

const NOT_A_LINK = 'That is not a session link. A link looks like dozer://session/<id>.'
const OWN_LINK = 'That link is this session itself.'
const NO_ACCESS = "This session has no access to that session. Only links the user typed or pasted into this session's own messages count. Ask the user to paste the link here."
export const GONE = 'That session no longer exists in Dozer.'
const ALSO_HERE = 'That link names a session on another computer, but its id is also a session on this computer, so it cannot be read there.'
const UNREADABLE = 'The answer could not be read.'
const TOO_LARGE = 'The answer is too large.'
const READ_CANCELLED = 'Read cancelled.'
const ONE_CURSOR = 'Use only one of before, after and entry.'
/** A read of 20,000 characters can grow when it crosses (every link gets a computer); far above that it is not an answer of Dozer. */
const REMOTE_TEXT_MAX = 500_000
const READ_DENIED = 'The user did not allow reading that session.'
const MESSAGES_OFF = 'Messages between sessions are not available.'
const LINKED_OFF = 'Linked sessions are not available.'

const STOPPED = Symbol('stopped')

/** Slice 258d: `work`, or STOPPED as soon as `signal` aborts; a late result of `work` is dropped. */
function unlessStopped<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T | typeof STOPPED> {
  if (!signal) return work
  return new Promise((resolve, reject) => {
    const stop = (): void => resolve(STOPPED)
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
    work.then(
      (value) => {
        signal.removeEventListener('abort', stop)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', stop)
        reject(error)
      }
    )
  })
}

/** The answer of another computer read as data: its text, when it is an answer of the given shape and not over the limit. */
function replyOf(value: unknown): LinkResult {
  const reply = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const { text, isError } = reply
  if (typeof text !== 'string' || typeof isError !== 'boolean') return refuse(UNREADABLE)
  return text.length > REMOTE_TEXT_MAX ? refuse(TOO_LARGE) : { text, isError }
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** B9: the first row that matches, else null (keep waiting). Slice 258d (B7.4): also asked by the computer that waits from elsewhere. */
export function reasonToStop(subject: LinkSubject, waited: number): string | null {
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

/** A link that passed the checks; `computer` is the name here of the computer it is on, or null for this one. */
type Checked = { id: string; computer: string | null }

export class LinkService {
  constructor(private readonly deps: LinkServiceDeps) {}

  /** B12: a grant for the target, or for a session the target continues. */
  private canRead(readerId: string, targetId: string): boolean {
    return this.deps.chain(targetId).some((id) => this.deps.grants.has(readerId, id) || this.deps.sessionRead?.(readerId, id) === true)
  }

  /** The refusals shared by both tools; the session when the call may go on. */
  private async check(readerId: string, link: string, opts: ReadOptions, signal?: AbortSignal): Promise<Checked | LinkResult> {
    const ref = parseSessionRef(link)
    if (ref === null) return refuse(NOT_A_LINK)
    if (ref.computer !== null) return this.checkRemote(readerId, { id: ref.id, computer: ref.computer }, opts, signal)
    const { id } = ref
    if (id === readerId) return refuse(OWN_LINK)
    if (!this.canRead(readerId, id)) {
      // Slice 152d (D8): an Assistant chat may read a session after a card; the session is looked up first, so no card is asked for a session that is gone.
      if (opts.readAsk !== true || !this.deps.askRead) return refuse(NO_ACCESS)
      const subject = this.deps.subject(id)
      if (!subject || subject.summary.origin !== 'dozer') return refuse(GONE) // only this path: every other reader answers as before
      if (!(await this.deps.askRead(readerId, id, signal))) return refuse(READ_DENIED)
    }
    return { id, computer: null }
  }

  /**
   * Slice 258d (B7.1): the same for a session on another computer. Access is for the exact id: the chain of a session lives on its own
   * computer. A grant names no computer, so an id that is also a session here is refused before any access check or card.
   */
  private async checkRemote(readerId: string, ref: { id: string; computer: string }, opts: ReadOptions, signal?: AbortSignal): Promise<Checked | LinkResult> {
    const { remote } = this.deps
    const name = remote?.find(ref.computer) ?? null
    if (!remote || name === null) return refuse(`No computer called "${ref.computer}" is connected. Call list_sessions to see the connected computers.`)
    const { id } = ref
    if (remote.isLocal(id)) return refuse(ALSO_HERE)
    const checked: Checked = { id, computer: name }
    if (this.deps.grants.has(readerId, id) || this.deps.sessionRead?.(readerId, id) === true) return checked
    if (opts.readAsk !== true || !this.deps.askRead) return refuse(NO_ACCESS)
    let peek: unknown
    try {
      peek = await unlessStopped(remote.call(name, 'peek', { id, read: true }), signal)
    } catch (error) {
      return refuse(messageOf(error))
    }
    // A Stop while the peek ran: no card.
    if (peek === STOPPED || signal?.aborted) return refuse(READ_CANCELLED)
    const value = (typeof peek === 'object' && peek !== null ? peek : {}) as Record<string, unknown>
    if (value['isError'] === true) return refuse(GONE)
    const { title, accountLabel, provider } = value
    // The card must name the session that is read and remembered: an answer about another one cannot be read.
    if (value['id'] !== id || typeof title !== 'string' || typeof accountLabel !== 'string' || typeof provider !== 'string') return refuse(UNREADABLE)
    if (!(await this.deps.askRead(readerId, id, signal, { title, computer: name, accountLabel, provider }))) return refuse(READ_DENIED)
    return checked
  }

  async read(readerId: string, input: { link: string; before?: number; after?: number; entry?: number }, opts: ReadOptions = {}, signal?: AbortSignal): Promise<LinkResult> {
    const checked = await this.check(readerId, input.link, opts, signal)
    if ('text' in checked) return checked
    const cursors = [input.before, input.after, input.entry].filter((v) => v !== undefined).length
    if (checked.computer !== null) return cursors > 1 ? refuse(ONE_CURSOR) : this.readRemote(checked.computer, checked.id, input, signal)
    const subject = this.deps.subject(checked.id)
    if (!subject) return refuse(GONE)
    if (cursors > 1) return refuse(ONE_CURSOR)
    this.deps.activity?.read(readerId, checked.id) // slice 97 (B2.2): the access check passed and the session exists
    const events = await this.deps.loadEvents(checked.id)
    const out = renderRead(subject, events, { before: input.before, after: input.after, entry: input.entry })
    return 'error' in out ? refuse(out.error) : { text: out.text, isError: false }
  }

  /** Slice 258d (B7.3): the other computer renders the read; its answer is the tool result. The Agents view is not told (B7.5). */
  private async readRemote(name: string, id: string, input: { before?: number; after?: number; entry?: number }, signal?: AbortSignal): Promise<LinkResult> {
    const { before, after, entry } = input
    try {
      const value = await unlessStopped(this.deps.remote!.call(name, 'read', { id, ...(before !== undefined ? { before } : {}), ...(after !== undefined ? { after } : {}), ...(entry !== undefined ? { entry } : {}) }), signal)
      return value === STOPPED ? refuse(READ_CANCELLED) : replyOf(value)
    } catch (error) {
      return refuse(messageOf(error))
    }
  }

  /** Slice 258d (B7.4): the loop of `wait`, with the other computer judging the session. Every call and every sleep ends on a Stop. */
  private async waitRemote(readerId: string, name: string, id: string, signal?: AbortSignal): Promise<LinkResult> {
    const cancelled: LinkResult = { text: 'Wait cancelled.', isError: false }
    const stopped = (): boolean => !this.deps.readerBusy(readerId) || signal?.aborted === true
    const started = this.deps.now()
    for (;;) {
      if (stopped()) return cancelled
      const waitedMs = this.deps.now() - started
      let value: unknown
      try {
        value = await unlessStopped(this.deps.remote!.call(name, 'waitCheck', { id, waitedMs }), signal)
      } catch (error) {
        return stopped() ? cancelled : refuse(messageOf(error))
      }
      if (value === STOPPED || stopped()) return cancelled
      const answer = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
      if (answer['done'] === true && typeof answer['text'] === 'string') return replyOf({ text: answer['text'], isError: false })
      if (answer['done'] !== false) return answer['isError'] === true ? replyOf(answer) : refuse(UNREADABLE)
      // Dozer says done at the longest wait; an answer that does not would keep this loop running for ever.
      if (waitedMs >= WAIT_MAX_MS) return refuse(UNREADABLE)
      await unlessStopped(this.deps.sleep(REMOTE_WAIT_POLL_MS), signal)
    }
  }

  async wait(readerId: string, input: { link: string }, signal?: AbortSignal, opts: ReadOptions = {}): Promise<LinkResult> {
    const checked = await this.check(readerId, input.link, opts, signal)
    if ('text' in checked) return checked
    if (checked.computer !== null) return this.waitRemote(readerId, checked.computer, checked.id, signal)
    const started = this.deps.now()
    this.deps.activity?.waitStart(readerId, checked.id) // slice 97 (B2.2)
    try {
      for (;;) {
        if (!this.deps.readerBusy(readerId) || signal?.aborted) return { text: 'Wait cancelled.', isError: false }
        const subject = this.deps.subject(checked.id)
        if (!subject) return refuse(GONE)
        const reason = reasonToStop(subject, this.deps.now() - started)
        if (reason !== null) return { text: renderWait(subject, await this.deps.loadEvents(checked.id), reason), isError: false }
        await this.deps.sleep(WAIT_POLL_MS)
      }
    } finally {
      this.deps.activity?.waitEnd(readerId, checked.id)
    }
  }

  /** Slice 62 (B6): the parent is the reader of the server this tool was built on; the manager does the checks, the card and the start. */
  async start(readerId: string, input: { title: string; prompt: string; space?: string; profile?: string; computer?: string }, signal?: AbortSignal): Promise<LinkResult> {
    // Slice 175 (B2): a space makes it a linked session; a profile alone is a nested session on that profile (slice 262b); neither is the nested path as ever.
    const space = typeof input.space === 'string' ? input.space.trim() : ''
    const profile = typeof input.profile === 'string' ? input.profile.trim() : ''
    // Slice 258e (B8.1): on another computer there is only the linked start, in a space.
    const computer = typeof input.computer === 'string' ? input.computer.trim() : ''
    if (computer !== '') {
      if (space === '') return refuse('Give a space with the computer. Call list_spaces with that computer.')
      if (!this.deps.startLinkedRemote) return refuse(LINKED_OFF)
      return this.deps.startLinkedRemote(readerId, { title: input.title, prompt: input.prompt, space: input.space as string, ...(profile !== '' ? { profile: input.profile as string } : {}), computer }, signal)
    }
    if (space !== '') {
      if (!this.deps.startLinked) return refuse(LINKED_OFF)
      return this.deps.startLinked(readerId, { title: input.title, prompt: input.prompt, space: input.space as string, ...(profile !== '' ? { profile: input.profile as string } : {}) }, signal)
    }
    if (!this.deps.startNested) return refuse('Nested sessions are not available.')
    // Slice 262b (B5.1): a profile without a space is a nested session on that profile.
    return this.deps.startNested(readerId, { title: input.title, prompt: input.prompt, ...(profile !== '' ? { profile: input.profile as string } : {}) }, signal)
  }

  /** Slice 175 (B5.3, B5.4): the spaces and profiles a linked session can use; the reader needs no check, the lists are the user's own setup. */
  async listSpaces(_readerId: string, computer?: string): Promise<LinkResult> {
    if (!this.deps.listSpaces) return refuse(LINKED_OFF)
    return this.deps.listSpaces(computer?.trim() || undefined)
  }

  /** Slice 232 (B2.1): no read grant is needed, a starter has one anyway. */
  async markDone(readerId: string, input: { link: string }, signal?: AbortSignal): Promise<LinkResult> {
    const ref = parseSessionRef(input.link)
    if (ref === null) return refuse(NOT_A_LINK)
    if (ref.id === readerId) return refuse(OWN_LINK)
    if (!this.deps.markStartedDone) return refuse('Marking sessions done is not available.')
    return ref.computer === null ? this.deps.markStartedDone(readerId, ref.id) : this.deps.markStartedDone(readerId, ref.id, ref.computer, signal)
  }

  async listProfiles(_readerId: string, computer?: string): Promise<LinkResult> {
    if (!this.deps.listProfiles) return refuse(LINKED_OFF)
    return this.deps.listProfiles(computer?.trim() || undefined)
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
}
