import type { Profile, ScheduleRunRow, ScheduleView } from '../src/shared/contracts'

/** Slice 88c: fixtures of the scheduled-prompts window tests. */
export function schedule(overrides: Partial<ScheduleView> = {}): ScheduleView {
  return {
    id: 'sch1',
    name: 'Watch',
    prompt: 'say hi',
    cron: '*/30 * * * *',
    timing: 'Every 30 minutes',
    permissionMode: 'default',
    model: null,
    profileId: 'p1',
    projectPath: '/work/alpha',
    sourceSessionId: null,
    paused: false,
    deleted: false,
    nextRunAt: '2026-11-18T10:30:00.000Z',
    attention: null,
    createdAt: '2026-11-18T08:00:00.000Z',
    updatedAt: '2026-11-18T08:00:00.000Z',
    ...overrides
  }
}

export function runRow(overrides: Partial<ScheduleRunRow> = {}): ScheduleRunRow {
  return {
    id: 'r1',
    slotAt: new Date(2026, 10, 18, 10, 7).toISOString(),
    kind: 'scheduled',
    outcome: 'started',
    reason: null,
    sessionId: 'run1',
    news: null,
    summary: null,
    sessionDone: false,
    ...overrides
  }
}

export function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'p1',
    name: 'Test-Sched',
    color: '#8a8780',
    icon: 'T',
    configDir: '',
    isDefault: false,
    shareFromId: null,
    sharedItems: [],
    defaultModel: null,
    defaultPermissionMode: 'default',
    telemetryEnabled: true,
    lastAccountEmail: null,
    lastAuthState: 'unknown',
    lastAuthCheckedAt: null,
    createdAt: '',
    deletedAt: null,
    accountId: 'acc1',
    ...overrides
  }
}
