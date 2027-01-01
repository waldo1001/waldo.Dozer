import type { SessionId, SessionSummary } from '../../shared/contracts'
import { findSessionRefs } from '../../shared/sessionLinks'
import type { ScheduleHandlers } from '../schedules/tools'
import type { SessionLinksPort, SessionManager } from '../sessions/manager'
import type { BrainActivity } from '../brain/activity'
import type { LinkGrants } from './grants'
import { linkServer } from './server'
import { LinkService, WAIT_POLL_MS } from './service'

/** Slice 48 (B2-B4, B12, B13, B15): the port the session manager uses, built from the grants table and a lazy view of the manager. */

export interface SessionLinksDeps {
  grants: LinkGrants
  /** The stored summary of a session. */
  getSummary(id: string): SessionSummary | undefined
  /** Lazy: the manager is built with this port, so it is reached later. */
  manager(): Pick<SessionManager, 'linkSubject' | 'linkEvents' | 'startNested' | 'startLinked' | 'startLinkedRemote' | 'listSpaces' | 'listProfiles' | 'listOn' | 'markStartedDoneRemote' | 'sendToSession' | 'listSessions' | 'askReadAccess' | 'hasSessionRead' | 'markStartedDone' | 'remotePort' | 'knowsSession'>
  now?(): number
  sleep?(ms: number): Promise<void>
  /** Slice 88b (B4.3): the schedule tools' logic; lazy, it needs the manager. Without it no session is offered the schedule tools. */
  scheduleHandlers?: () => ScheduleHandlers | undefined
  /** Slice 97 (B2.4): the brain's sparks for every read and wait. */
  activity?: BrainActivity
  /** Slice 97 (B3.2): a grant was added or copied. */
  brainChanged?: () => void
}

export type SessionLinks = SessionLinksPort & { service: LinkService }

/** B12: a session and the sessions it continues, at most 21 ids; a loop in the data ends the walk. */
export function chainOf(id: string, getSummary: (id: string) => SessionSummary | undefined): string[] {
  const out = [id]
  let current = getSummary(id)
  while (current?.continuedFromId && out.length < 21 && !out.includes(current.continuedFromId)) {
    out.push(current.continuedFromId)
    current = getSummary(current.continuedFromId)
  }
  return out
}

export function createSessionLinks(deps: SessionLinksDeps): SessionLinks {
  const now = deps.now ?? (() => Date.now())
  const service = new LinkService({
    grants: deps.grants,
    subject: (id) => deps.manager().linkSubject(id),
    chain: (id) => chainOf(id, deps.getSummary),
    loadEvents: (id) => deps.manager().linkEvents(id), // slice 78a (P-m): a Codex session that is not open is read without opening it
    readerBusy: (readerId) => {
      const status = deps.getSummary(readerId)?.status
      return status === 'working' || status === 'waiting'
    },
    startNested: (parentId, input, signal) => deps.manager().startNested(parentId, input, signal),
    startLinked: (starterId, input, signal) => deps.manager().startLinked(starterId, input, signal), // slice 175
    startLinkedRemote: (starterId, input, signal) => deps.manager().startLinkedRemote(starterId, input, signal), // slice 258e
    listSpaces: async (computer) => (computer === undefined ? deps.manager().listSpaces() : deps.manager().listOn('spaces', computer)),
    listProfiles: async (computer) => (computer === undefined ? deps.manager().listProfiles() : deps.manager().listOn('profiles', computer)),
    markStartedDone: (starterId, targetId, computer, signal) =>
      computer === undefined ? deps.manager().markStartedDone(starterId as SessionId, targetId as SessionId) : deps.manager().markStartedDoneRemote(starterId as SessionId, computer, targetId as SessionId, signal), // slice 232, 258e
    sendMessage: (senderId, input, signal) => deps.manager().sendToSession(senderId, input, signal), // slice 121 (B3.6)
    listSessions: (readerId) => deps.manager().listSessions(readerId),
    askRead: (readerId, targetId, signal, remote) => deps.manager().askReadAccess(readerId, targetId, signal, remote), // slice 152d (D8)
    // Slice 258d (B7): the port is read from the manager, which is reached later.
    remote: {
      find: (name) => deps.manager().remotePort()?.find(name) ?? null,
      call: (name, method, payload) => deps.manager().remotePort()!.call(name, method, payload), // only after `find`
      isLocal: (id) => deps.manager().knowsSession(id)
    },
    sessionRead: (readerId, targetId) => deps.manager().hasSessionRead(readerId, targetId),
    ...(deps.activity ? { activity: deps.activity } : {}),
    now,
    sleep: deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms ?? WAIT_POLL_MS)))
  })
  /**
   * Slice 258d (B7.2): a typed link with a computer this one knows grants read, without a notice. Never for an id that is a session here: a
   * grant names no computer. It also counts as the earlier send of B6.7 (decision 2822).
   */
  function grantRemote(readerId: string, targetId: string, computer: string): void {
    const port = deps.manager().remotePort()
    if (!port) return
    const wanted = computer.toLowerCase()
    if (port.find(computer) === null && !port.computers().some((c) => c.name.toLowerCase() === wanted)) return
    if (deps.manager().knowsSession(targetId)) return
    if (deps.grants.add(readerId, targetId, new Date(now()).toISOString())) deps.brainChanged?.()
  }
  return {
    service,
    recordLinks(reader, text) {
      const out: Array<{ target: SessionSummary; isNew: boolean }> = []
      for (const { id, computer } of findSessionRefs(text)) {
        if (id === reader.id) continue
        if (computer !== null) {
          grantRemote(reader.id, id, computer)
          continue
        }
        const target = deps.getSummary(id)
        if (!target || target.origin !== 'dozer') continue
        const isNew = deps.grants.add(reader.id, id, new Date(now()).toISOString())
        if (isNew) deps.brainChanged?.()
        out.push({ target, isNew })
      }
      return out
    },
    copyGrants(fromId, toId) {
      deps.grants.copy(fromId, toId, new Date(now()).toISOString())
      deps.brainChanged?.()
    },
    grantChild(parentId, childId) {
      deps.grants.add(parentId, childId, new Date(now()).toISOString())
      deps.brainChanged?.()
    },
    grantRead(readerId, targetId) {
      // Slice 121 (B5.10, decision 1385): an allowed send lets the sender read the receiver; true when the grant is new.
      const isNew = deps.grants.add(readerId, targetId, new Date(now()).toISOString())
      if (isNew) deps.brainChanged?.()
      return isNew
    },
    hasGrant: (readerId, targetId) => deps.grants.has(readerId, targetId),
    schedule: deps.scheduleHandlers !== undefined,
    // Slice 213a (B3.3): read when a Codex or Copilot runner is made, as `serverFor` reads it at a Claude launch.
    get scheduleHandlers() {
      return deps.scheduleHandlers?.()
    },
    serverFor(readerId, opts) {
      return linkServer(service, readerId, { nest: false, ...opts, scheduleHandlers: deps.scheduleHandlers?.() })
    }
  }
}
