import type { SessionStatus } from './contracts'

/** Events that move a session between statuses. Decisions 20, 22, 27; plan "Data model". */
export type SessionEvent =
  | 'send'
  | 'permission_requested'
  | 'permission_answered'
  | 'turn_finished'
  | 'turn_failed'
  | 'process_exited'
  | 'interrupt'
  | 'app_quit'
  | 'mark_done'
  /** Slice 88b: a closed scheduled run goes back to idle. */
  | 'reopen'
  /** Slice 98: the SDK's own follow-up turn (after a background task ended) starts while the session is idle. */
  | 'turn_started'

export class InvalidTransition extends Error {
  constructor(
    readonly from: SessionStatus,
    readonly event: SessionEvent
  ) {
    super(`Session cannot handle "${event}" while ${from}`)
  }
}

const TABLE: Record<SessionEvent, Partial<Record<SessionStatus, SessionStatus>>> = {
  // A message sent while working is queued by the SDK; the status does not change.
  send: { idle: 'working', error: 'working', interrupted: 'working', done: 'working', working: 'working' },
  permission_requested: { working: 'waiting' },
  permission_answered: { waiting: 'working' },
  turn_finished: { working: 'idle', waiting: 'idle' },
  turn_failed: { working: 'error', waiting: 'error' },
  // Exiting while nothing runs is normal (the SDK process ends with the turn).
  process_exited: { working: 'error', waiting: 'error', idle: 'idle', error: 'error', interrupted: 'interrupted', done: 'done' },
  interrupt: { working: 'idle', waiting: 'idle' },
  app_quit: { working: 'interrupted', waiting: 'interrupted', idle: 'idle', error: 'error', interrupted: 'interrupted', done: 'done' },
  mark_done: { idle: 'done', error: 'done', interrupted: 'done' },
  reopen: { done: 'idle' },
  turn_started: { idle: 'working' }
}

/** Pure. Throws InvalidTransition for combinations the UI must prevent (e.g. Done while working). */
export function transition(from: SessionStatus, event: SessionEvent): SessionStatus {
  const to = TABLE[event][from]
  if (to === undefined) throw new InvalidTransition(from, event)
  return to
}

export function canTransition(from: SessionStatus, event: SessionEvent): boolean {
  return TABLE[event][from] !== undefined
}

/** Decision 20: what the Needs me view shows. Waiting first (handled by the caller's sort), then unread idle. */
export function needsMe(status: SessionStatus, unread: boolean): boolean {
  return status === 'waiting' || (status === 'idle' && unread)
}
