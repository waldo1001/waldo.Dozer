/**
 * Slice 68b: a session manager with a Codex account and a Codex profile, every Codex process a scripted fake (`createFakeCodex` plus
 * `scriptThreads`). Each `connectCodex` call makes one fake and records it, so a test can count the processes and read what they received.
 */
import { createFakeCodex, type FakeCodex } from './fakeCodex'
import { scriptThreads, type ThreadScript, type ThreadsHandle } from './fakeCodexThreads'
import { createHarness, makeAccount, makeProfile } from './sessionsHarness'
import type { Account, ChatEvent, Profile, SessionSummary } from '../../src/shared/contracts'

export const codexAccount: Account = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
export const claudeAccount: Account = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude' })
export const codexProfiles = (): Profile[] => [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' })]

export interface CodexFakeEntry {
  fake: FakeCodex
  threads: ThreadsHandle
  stopped: boolean
}

export interface CodexHarnessOptions {
  script?: Partial<ThreadScript>
  extra?: Parameters<typeof createHarness>[2]
  profiles?: Profile[]
  accounts?: Account[]
  /** Runs for every new fake, after `scriptThreads`: override a method, count calls. */
  setup?: (fake: FakeCodex, threads: ThreadsHandle, index: number) => void
  /** Makes `connectCodex` throw. */
  connectError?: Error
}

export function codexHarness(options: CodexHarnessOptions = {}) {
  const fakes: CodexFakeEntry[] = []
  const h = createHarness(options.profiles ?? codexProfiles(), options.accounts ?? [codexAccount, claudeAccount], {
    connectCodex: () => {
      if (options.connectError) throw options.connectError
      const fake = createFakeCodex()
      const threads = scriptThreads(fake, options.script)
      const entry: CodexFakeEntry = { fake, threads, stopped: false }
      options.setup?.(fake, threads, fakes.length)
      fakes.push(entry)
      return {
        transport: fake.transport,
        stop: async () => {
          entry.stopped = true
          fake.end('exit 0')
        }
      }
    },
    ...options.extra
  })
  return { ...h, fakes, sessionEvents: (id: string): ChatEvent[] => h.events(id), current: (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)! }
}

export async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
