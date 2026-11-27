/** A scripted pty for the terminal service tests: no process, no node-pty. The test drives data and exit by hand. */
import type { PtyLike, SpawnPty } from '../../src/main/terminal/ptyHost'
import type { Account, SessionSummary } from '../../src/shared/contracts'

export interface SpawnCall {
  file: string
  args: string[]
  opts: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string> }
}

export class FakePty implements PtyLike {
  process = 'zsh'
  readonly writes: string[] = []
  readonly kills: (string | undefined)[] = []
  readonly resizes: { cols: number; rows: number }[] = []
  private dataListeners: ((data: string) => void)[] = []
  private exitListeners: ((e: { exitCode: number; signal?: number }) => void)[] = []
  exited = false

  constructor(
    readonly pid: number,
    readonly call: SpawnCall
  ) {}

  write(data: string): void {
    this.writes.push(data)
  }
  resize(cols: number, rows: number): void {
    this.resizes.push({ cols, rows })
  }
  kill(signal?: string): void {
    this.kills.push(signal)
  }
  onData(cb: (data: string) => void): { dispose(): void } {
    this.dataListeners.push(cb)
    return { dispose: () => (this.dataListeners = this.dataListeners.filter((l) => l !== cb)) }
  }
  onExit(cb: (e: { exitCode: number; signal?: number }) => void): { dispose(): void } {
    this.exitListeners.push(cb)
    return { dispose: () => (this.exitListeners = this.exitListeners.filter((l) => l !== cb)) }
  }

  /** The shell printed something. */
  emit(data: string): void {
    for (const l of [...this.dataListeners]) l(data)
  }
  /** The shell printed its prompt marker (B4.5). */
  prompt(): void {
    this.emit('\x1b]6973;claunes-prompt\x07')
  }
  /** The init files' status OSC with the exit status of the last command, then the prompt marker (slice 94, B2). */
  status(code: number): void {
    this.emit(`\x1b]6973;claunes-status;${code}\x07`)
    this.prompt()
  }
  /** The shell process ended. */
  exit(exitCode = 0, signal?: number): void {
    this.exited = true
    for (const l of [...this.exitListeners]) l({ exitCode, signal })
  }
}

export function createFakeSpawn(): { spawn: SpawnPty; ptys: FakePty[]; calls: SpawnCall[] } {
  const ptys: FakePty[] = []
  const calls: SpawnCall[] = []
  const spawn: SpawnPty = (file, args, opts) => {
    const call = { file, args, opts }
    calls.push(call)
    const pty = new FakePty(40000 + ptys.length, call)
    ptys.push(pty)
    return pty
  }
  return { spawn, ptys, calls }
}

export function makeSummary(over: Partial<SessionSummary> & { projectPath: string }): SessionSummary {
  return {
    id: 's1',
    profileId: 'p1',
    accountId: 'a1',
    title: 'Test-Term',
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
    ...over
  } as SessionSummary
}

export function makeAccount(configDir: string, over: Partial<Account> = {}): Account {
  return {
    id: 'a1',
    label: 'Test-Term',
    configDir,
    lastAccountEmail: null,
    lastAuthState: 'logged_in',
    lastAuthCheckedAt: null,
    createdAt: '2026-11-05T10:00:00.000Z',
    deletedAt: null,
    ...over
  }
}
