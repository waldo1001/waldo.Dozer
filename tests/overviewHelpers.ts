import type { SessionSummary } from '../src/shared/contracts'

export function summary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: 's1',
    profileId: 'p1',
    projectPath: '/work/alpha',
    title: 'A session',
    titleSource: 'first_message',
    origin: 'claunes',
    status: 'idle',
    waitingKind: null,
    unread: false,
    needsMeSince: null,
    model: null,
    permissionMode: 'default',
    startedAt: '2026-11-05T10:00:00.000Z',
    endedAt: null,
    turns: 0,
    ...overrides
  }
}
