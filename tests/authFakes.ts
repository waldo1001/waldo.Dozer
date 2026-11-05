import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcess } from 'node:child_process'
import type { CliResult, CliRunner } from '../src/main/platform/cli'
import type { Account, Profile } from '../src/shared/contracts'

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
    lastAuthState: 'unknown',
    lastAuthCheckedAt: null,
    createdAt: '2026-11-05T00:00:00.000Z',
    deletedAt: null,
    ...overrides
  }
}

export function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 'a1',
    label: 'Test-Acc-One',
    configDir: '/tmp/claunes-test/a1/claude',
    lastAccountEmail: null,
    lastAuthState: 'unknown',
    lastAuthCheckedAt: null,
    pendingAccountChange: null,
    createdAt: '2026-11-05T00:00:00.000Z',
    deletedAt: null,
    ...overrides
  }
}

export const LOGGED_IN_JSON = JSON.stringify({
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
  email: 'test.user@example.com',
  orgName: 'Example Org',
  subscriptionType: 'max',
  loginExpiresAt: '2026-12-01T00:00:00.000Z'
})

export const LOGGED_OUT_JSON = JSON.stringify({ loggedIn: false, authMethod: 'none', apiProvider: 'firstParty', loginExpiresAt: null })

export class FakeCli implements CliRunner {
  readonly runs: { args: string[]; env: Record<string, string> }[] = []
  readonly starts: { args: string[]; env: Record<string, string> }[] = []
  /** Results handed out by `run`, in order; the last one repeats. */
  results: CliResult[] = []
  lastChild: FakeChild | null = null

  async run(args: string[], env: Record<string, string>): Promise<CliResult> {
    this.runs.push({ args, env })
    const index = Math.min(this.runs.length - 1, this.results.length - 1)
    return this.results[index] ?? { code: 0, stdout: LOGGED_IN_JSON, stderr: '' }
  }

  start(args: string[], env: Record<string, string>): ChildProcess {
    this.starts.push({ args, env })
    this.lastChild = new FakeChild()
    return this.lastChild as unknown as ChildProcess
  }
}

export class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  readonly stdin = new PassThrough()
  /** Everything written to stdin so far. */
  written = ''
  /** The signal of every kill() call (a bare kill() counts as SIGTERM). */
  readonly signals: string[] = []
  killed = false
  /** When true, SIGTERM is ignored (only SIGKILL ends the process). */
  stubborn = false

  constructor() {
    super()
    this.stdin.setEncoding('utf8')
    this.stdin.on('data', (chunk: string) => {
      this.written += chunk
    })
  }

  kill(signal: NodeJS.Signals | number = 'SIGTERM'): boolean {
    this.signals.push(String(signal))
    if (this.stubborn && signal !== 'SIGKILL') return true
    this.killed = true
    this.stdout.end()
    this.stderr.end()
    this.emit('exit', null, String(signal))
    this.emit('close', null, String(signal))
    return true
  }
  finish(code: number): void {
    this.stdout.end()
    this.stderr.end()
    this.emit('exit', code, null)
    this.emit('close', code, null)
  }
}
