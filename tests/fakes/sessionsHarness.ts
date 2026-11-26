/** Shared setup for the session manager tests: fake SDK, profile stubs, in-memory repository, collected emits. */
import type { Account, ChatEvent, ClaunesEvents, PermissionRequest, Profile, SessionSummary } from '../../src/shared/contracts'
import { SessionManager, type SessionManagerDeps } from '../../src/main/sessions/manager'
import { InMemorySessionRepository } from '../../src/main/sessions/repository'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRunFiles } from '../../src/main/setups/runFiles'
import { createFakeSdk, type FakeRun } from './fakeSdk'

/** Decision 80: settings and MCP configs travel as files. These read what a run's options point at (inline values still work). */
export function settingsOf(options: Options): unknown {
  return typeof options.settings === 'string' ? JSON.parse(readFileSync(options.settings, 'utf8')) : options.settings
}
export function mcpServersOf(options: Options): unknown {
  const path = options.extraArgs?.['mcp-config']
  return typeof path === 'string' ? (JSON.parse(readFileSync(path, 'utf8')) as { mcpServers: unknown }).mcpServers : options.mcpServers
}

export function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'p1',
    name: 'Test-One',
    color: '#d97757',
    icon: 'T',
    configDir: '/tmp/claunes-test/p1/claude',
    accountId: 'a1',
    mcpServerNames: [],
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

export function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 'a1',
    label: 'Test-Account',
    configDir: '/tmp/claunes-test/accounts/a1/claude',
    lastAccountEmail: null,
    lastAuthState: 'logged_in',
    lastAuthCheckedAt: null,
    createdAt: '2026-11-05T10:00:00.000Z',
    deletedAt: null,
    ...overrides
  }
}

export const TEST_SOURCE_DIR = '/tmp/claunes-test/source'
export const testSetupDir = (profileId: string): string => `/tmp/claunes-test/profiles/${profileId}/setup`

/**
 * The account and setup half of the manager's deps (decisions 62/63), faked: accounts from a list, JSON files from a
 * map, MCP configs from a map. Nothing reads a disk. `prepared` records the profiles whose setup folder was asked for.
 */
export function fakeSetupDeps(accounts: Account[] = [makeAccount()], files: Record<string, unknown> = {}, mcp: Record<string, unknown> = {}) {
  const prepared: string[] = []
  const deps: Pick<SessionManagerDeps, 'getAccount' | 'readMcpServerConfigs' | 'setup'> = {
    getAccount: (id) => accounts.find((a) => a.id === id),
    readMcpServerConfigs: (names) => Object.fromEntries(names.filter((n) => n in mcp).map((n) => [n, mcp[n]])),
    setup: {
      sourceDir: TEST_SOURCE_DIR,
      prepare: (profile) => {
        prepared.push(profile.id)
        return testSetupDir(profile.id)
      },
      readJson: (path) => {
        // Windows joins with backslashes while the fixtures are keyed with '/': look the path up in both spellings.
        const value = path in files ? files[path] : files[path.replaceAll(String.fromCharCode(92), '/')]
        if (value instanceof Error) throw value
        return value
      },
      exists: () => true
    }
  }
  return { deps, prepared, files, mcp, accounts }
}

export interface Emitted {
  event: keyof ClaunesEvents
  payload: ClaunesEvents[keyof ClaunesEvents]
}

/** `extra` (slice 22a, add-only): further manager deps, e.g. `handover`. */
export function createHarness(profiles: Profile[] = [makeProfile()], accounts: Account[] = [makeAccount()], extra: Partial<SessionManagerDeps> = {}) {
  const setup = fakeSetupDeps(accounts)
  const { client, runs } = createFakeSdk()
  // Decision 80: the files that carry settings and MCP configs live in a scratch folder of their own.
  const runRoot = join(mkdtempSync(join(tmpdir(), 'claunes-harness-run-')), 'run')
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
    ...setup.deps,
    runFiles: createRunFiles({ root: runRoot }),
    repository,
    emit: (event, payload) => emitted.push({ event, payload }),
    loginShellPath: async () => '/opt/test/bin:/usr/bin',
    claudePath: '/opt/test/claude',
    now: () => new Date((clock += 1000)),
    ...extra
  })
  const events = (sessionId: string): ChatEvent[] =>
    emitted.filter((e) => e.event === 'session:event' && (e.payload as ClaunesEvents['session:event']).sessionId === sessionId).map((e) => (e.payload as ClaunesEvents['session:event']).event)
  const summaries = (sessionId: string): SessionSummary[] =>
    emitted.filter((e) => e.event === 'session:summary' && (e.payload as SessionSummary).id === sessionId).map((e) => e.payload as SessionSummary)
  const requests = (sessionId: string): PermissionRequest[] =>
    events(sessionId).flatMap((e) => (e.type === 'permission_request' ? [e.request] : []))
  /** The parsed content of a run file of a session (`settings.json`, `mcp.json`), `undefined` when it is not there. */
  const runFile = (sessionId: string, name: 'settings.json' | 'mcp.json'): unknown => {
    try {
      return JSON.parse(readFileSync(join(runRoot, sessionId, name), 'utf8'))
    } catch {
      return undefined
    }
  }
  return { manager, client, runs, runRoot, runFile, emitted, repository, events, summaries, requests, profiles, ...setup }
}

/** Lets the manager's async message pump process what the test just emitted. */
export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

export type { FakeRun }
