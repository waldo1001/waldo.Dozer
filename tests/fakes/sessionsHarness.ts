/** Shared setup for the session manager tests: fake SDK, profile stubs, in-memory repository, collected emits. */
import type { ChatEvent, ClaunesEvents, PermissionRequest, Profile, SessionSummary } from '../../src/shared/contracts'
import { SessionManager } from '../../src/main/sessions/manager'
import { InMemorySessionRepository } from '../../src/main/sessions/repository'
import { createFakeSdk, type FakeRun } from './fakeSdk'

export function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'p1',
    name: 'Test-One',
    color: '#d97757',
    icon: 'T',
    configDir: '/tmp/claunes-test/p1/claude',
    isDefault: false,
    shareFromId: null,
    sharedItems: [],
    defaultModel: null,
    defaultPermissionMode: 'default',
    telemetryEnabled: true,
    lastAccountEmail: null,
    lastAuthState: 'logged_in',
    lastAuthCheckedAt: null,
    createdAt: '2026-11-05T10:00:00.000Z',
    deletedAt: null,
    ...overrides
  }
}

export interface Emitted {
  event: keyof ClaunesEvents
  payload: ClaunesEvents[keyof ClaunesEvents]
}

export function createHarness(profiles: Profile[] = [makeProfile()]) {
  const { client, runs } = createFakeSdk()
  const emitted: Emitted[] = []
  const repository = new InMemorySessionRepository()
  let clock = Date.parse('2026-11-05T12:00:00.000Z')
  const manager = new SessionManager({
    sdk: client,
    getProfile: (id) => {
      const profile = profiles.find((p) => p.id === id)
      if (!profile) throw new Error(`Unknown profile ${id}`)
      return profile
    },
    repository,
    emit: (event, payload) => emitted.push({ event, payload }),
    loginShellPath: async () => '/opt/test/bin:/usr/bin',
    claudePath: '/opt/test/claude',
    now: () => new Date((clock += 1000))
  })
  const events = (sessionId: string): ChatEvent[] =>
    emitted.filter((e) => e.event === 'session:event' && (e.payload as ClaunesEvents['session:event']).sessionId === sessionId).map((e) => (e.payload as ClaunesEvents['session:event']).event)
  const summaries = (sessionId: string): SessionSummary[] =>
    emitted.filter((e) => e.event === 'session:summary' && (e.payload as SessionSummary).id === sessionId).map((e) => e.payload as SessionSummary)
  const requests = (sessionId: string): PermissionRequest[] =>
    events(sessionId).flatMap((e) => (e.type === 'permission_request' ? [e.request] : []))
  return { manager, runs, emitted, repository, events, summaries, requests, profiles }
}

/** Lets the manager's async message pump process what the test just emitted. */
export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

export type { FakeRun }
