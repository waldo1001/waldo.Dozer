import { existsSync, readdirSync } from 'node:fs'
import type { SlashCommand } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import { reduceEvents } from '../src/renderer/src/chat/model'
import { secretsInArgv } from '../src/main/setups/argv'
import type { CommandList } from '../src/shared/contracts'
import { assistantText, resultSuccess, systemInit } from './fakes/fakeSdk'
import { TEST_SOURCE_DIR, createHarness, flush, makeProfile, type FakeRun } from './fakes/sessionsHarness'

// Slice 42a, B3-B7: what `/` can run in a session, the list-only run, the push, the refusal of /clear, the pinning of `<synthetic>`.
const RAW: SlashCommand[] = [
  { name: 'compact', description: 'Compact the conversation', argumentHint: '', builtin: true },
  { name: 'clear', description: 'Clear', argumentHint: '', builtin: true },
  { name: 'shared:fake-skill', description: 'A fake skill', argumentHint: '<file>' }
]
const READY = ['compact', 'shared:fake-skill']
const names = (list: CommandList): string[] => list.commands.map((c) => c.name)

type Harness = ReturnType<typeof createHarness>

/** Every run started from now on answers `supportedCommands()` with `commands`; `gate` (when given) holds the answer. */
function answering(h: Harness, commands: SlashCommand[], opts: { gate?: Promise<void>; error?: Error } = {}): void {
  const start = h.client.start.bind(h.client)
  h.client.start = (params) => {
    const run = start(params) as FakeRun
    run.commands = commands
    if (opts.gate) run.commandsGate = opts.gate
    if (opts.error) run.commandsError = opts.error
    return run
  }
}
function gate(): { promise: Promise<void>; open(): void } {
  let open!: () => void
  const promise = new Promise<void>((resolve) => (open = resolve))
  return { promise, open }
}
const empty = (h: Harness, projectPath = '/tmp/a') => h.manager.start({ profileId: 'p1', projectPath })
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await flush()
}
const changed = (h: Harness) => h.emitted.filter((e) => e.event === 'sessions:commands-changed')

describe('commands on a live run (B3 rule 1)', () => {
  it('T18: asks the run, returns the mapped rows, and asks again on every call', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    h.runs[0]!.commands = RAW
    const first = await h.manager.commands(s.id, true)
    expect(first.state).toBe('ready')
    expect(names(first)).toEqual(READY)
    expect(first.commands[1]).toEqual({ name: 'shared:fake-skill', description: 'A fake skill', argumentHint: '<file>', builtin: false, aliases: [] })
    await h.manager.commands(s.id, false)
    expect(h.runs[0]!.commandsCalls).toBe(2)
  })

  it('an unknown session is an error', async () => {
    await expect(createHarness().manager.commands('nope', true)).rejects.toThrow(/Unknown session/)
  })
})

describe('commands without a process (B3 rules 2-6, B4)', () => {
  it('T19: opening an empty session starts exactly one list-only process without sessionId, resume or a transcript', async () => {
    const h = createHarness()
    answering(h, RAW)
    const s = await empty(h)
    expect(await h.manager.commands(s.id, true)).toEqual({ state: 'loading', commands: [] })
    await settle()
    expect(h.runs).toHaveLength(1)
    const o = h.runs[0]!.options
    expect(o.sessionId).toBeUndefined()
    expect(o.resume).toBeUndefined()
    expect(o.persistSession).toBe(false)
    expect(o.cwd).toBe('/tmp/a')
    expect(o.permissionMode).toBe('default')
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    expect(h.runs[0]!.closed).toBe(true)
    expect(h.manager.list()[0]!.started).toBe(false) // the session itself never ran
  })

  it('T20: a second call, and a second session on the same profile and folder, join the run in flight', async () => {
    const h = createHarness()
    const g = gate()
    answering(h, RAW, { gate: g.promise })
    const a = await empty(h)
    const b = await empty(h)
    await h.manager.commands(a.id, true)
    await h.manager.commands(a.id, true)
    expect((await h.manager.commands(b.id, true)).state).toBe('loading')
    await settle()
    expect(h.runs).toHaveLength(1)
    g.open()
    await settle()
    expect(names(await h.manager.commands(b.id, false))).toEqual(READY)
    expect(h.runs).toHaveLength(1)
  })

  it('T21: opening false never starts a process', async () => {
    const h = createHarness()
    const s = await empty(h)
    expect(await h.manager.commands(s.id, false)).toEqual({ state: 'loading', commands: [] })
    await settle()
    expect(h.runs).toHaveLength(0)
  })

  it('T22: after the list run the rows are cached and sessions:commands-changed went out for that profile and folder', async () => {
    const h = createHarness()
    answering(h, RAW)
    const s = await empty(h)
    await h.manager.commands(s.id, true)
    await settle()
    expect(changed(h).map((e) => e.payload)).toContainEqual({ profileId: 'p1', projectPath: '/tmp/a' })
    const list = await h.manager.commands(s.id, false)
    expect(list.state).toBe('ready')
    expect(names(list)).toEqual(READY)
    expect(h.runs).toHaveLength(1)
  })

  it('T23: a failed list run reads failed; opening false keeps it with no start; opening true tries again', async () => {
    const h = createHarness()
    answering(h, RAW, { error: new Error('boom') })
    const s = await empty(h)
    await h.manager.commands(s.id, true)
    await settle()
    expect(await h.manager.commands(s.id, false)).toEqual({ state: 'failed', commands: [] })
    expect(await h.manager.commands(s.id, false)).toEqual({ state: 'failed', commands: [] })
    expect(h.runs).toHaveLength(1)
    expect(changed(h).length).toBeGreaterThan(0)
    expect((await h.manager.commands(s.id, true)).state).toBe('loading')
    await settle()
    expect(h.runs).toHaveLength(2)
  })

  it('T24: a cache older than 10 minutes is served at once and refreshed once in the background; younger is left alone', async () => {
    let clock = Date.parse('2026-11-06T10:00:00.000Z')
    const h = createHarness(undefined, undefined, { now: () => new Date(clock) })
    answering(h, RAW)
    const s = await empty(h)
    await h.manager.commands(s.id, true)
    await settle()
    expect(h.runs).toHaveLength(1)
    clock += 599_000
    expect((await h.manager.commands(s.id, true)).state).toBe('ready')
    await settle()
    expect(h.runs).toHaveLength(1)
    clock += 1_000
    const stale = await h.manager.commands(s.id, true)
    expect(stale.state).toBe('ready')
    expect(names(stale)).toEqual(READY)
    await settle()
    expect(h.runs).toHaveLength(2)
  })

  it('T25: a deleted profile with no process fails at once and starts nothing', async () => {
    const h = createHarness()
    const s = await empty(h)
    h.profiles.splice(0)
    expect(await h.manager.commands(s.id, true)).toEqual({ state: 'failed', commands: [] })
    await settle()
    expect(h.runs).toHaveLength(0)
  })

  it('T26: the list run puts no secret on the command line and leaves no run folder behind', async () => {
    const h = createHarness([makeProfile({ sharedItems: ['settings.json'], mcpServerNames: ['alpha'] })])
    h.mcp['alpha'] = { type: 'stdio', command: 'a', env: { TOKEN: 'FAKE-SECRET-ENV' } }
    h.files[`${TEST_SOURCE_DIR}/settings.json`] = { env: { SOME: 'FAKE-SECRET-SETTINGS' } }
    const g = gate()
    answering(h, RAW, { gate: g.promise })
    const s = await empty(h)
    await h.manager.commands(s.id, true)
    await settle()
    expect(h.runs).toHaveLength(1)
    const during = existsSync(h.runRoot) ? readdirSync(h.runRoot).filter((n) => n.startsWith('cmdlist-')) : []
    expect(during).toHaveLength(1) // the files that carry the secrets exist while the process runs
    expect(secretsInArgv(h.runs[0]!.options, ['FAKE-SECRET-ENV', 'FAKE-SECRET-SETTINGS'])).toEqual([])
    g.open()
    await settle()
    const after = existsSync(h.runRoot) ? readdirSync(h.runRoot).filter((n) => n.startsWith('cmdlist-')) : []
    expect(after).toEqual([])
  })

  it('T31: quitAll aborts a list run in flight', async () => {
    const h = createHarness()
    const g = gate()
    answering(h, RAW, { gate: g.promise })
    const s = await empty(h)
    await h.manager.commands(s.id, true)
    await settle()
    const signal = h.runs[0]!.options.abortController!.signal
    expect(signal.aborted).toBe(false)
    await h.manager.quitAll()
    expect(signal.aborted).toBe(true)
    g.open()
    await settle()
  })
})

describe('commands_changed push (B6)', () => {
  const push = (sessionId: string, commands: unknown) => ({ type: 'system', subtype: 'commands_changed', commands, uuid: 'u1', session_id: sessionId }) as never

  it('T27: the pushed list replaces the cache of that profile and folder; a message without an array changes nothing', async () => {
    const h = createHarness()
    const live = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    const other = await empty(h) // same profile and folder, no process
    h.runs[0]!.emit(push(live.id, [{ name: 'fresh', description: 'New skill', argumentHint: '' }, { name: 'model', description: 'x', builtin: true }]))
    await flush()
    expect(changed(h).map((e) => e.payload)).toContainEqual({ profileId: 'p1', projectPath: '/tmp/a' })
    const list = await h.manager.commands(other.id, false)
    expect(list.state).toBe('ready')
    expect(names(list)).toEqual(['fresh'])
    const before = changed(h).length
    h.runs[0]!.emit(push(live.id, 'not an array'))
    h.runs[0]!.emit(push(live.id, undefined))
    await flush()
    expect(names(await h.manager.commands(other.id, false))).toEqual(['fresh'])
    expect(changed(h)).toHaveLength(before)
  })
})

describe('/clear, /reset and /new are refused (B7)', () => {
  it('T28: send rejects with the typed name, starts nothing, emits nothing and leaves the session untouched', async () => {
    const h = createHarness()
    const s = await empty(h)
    const before = h.emitted.length
    const log = h.manager.events(s.id)
    await expect(h.manager.send(s.id, '/clear')).rejects.toThrow('/clear does not work here yet. Start a new session with ⌘T.')
    expect(h.runs).toHaveLength(0)
    expect(h.emitted).toHaveLength(before)
    const after = h.manager.list()[0]!
    expect(after.started).toBe(false)
    expect(after.title).toBe('New session')
    expect(h.manager.events(s.id)).toEqual(log)
  })

  it('T29: /new with arguments is refused by name; /compact reaches the run', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    h.runs[0]!.emit(systemInit(s.id))
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    await expect(h.manager.send(s.id, '/new x')).rejects.toThrow(/^\/new does not work here yet/)
    expect(h.runs[0]!.sentPrompts).toHaveLength(1)
    await h.manager.send(s.id, '/compact')
    expect(h.runs[0]!.sentPrompts).toHaveLength(2)
  })
})

describe('local command output (P4, pinning)', () => {
  it('T30: a <synthetic> assistant message is a normal assistant_message and shows its text in the chat', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: '/context' })
    h.runs[0]!.emit(systemInit(s.id))
    h.runs[0]!.emit(assistantText(s.id, 'Not enough', 'm1', '<synthetic>'))
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    expect(h.events(s.id)).toContainEqual(expect.objectContaining({ type: 'assistant_message', model: '<synthetic>' }))
    const item = reduceEvents(h.manager.events(s.id)).items.find((i) => i.kind === 'assistant')
    expect(item).toMatchObject({ kind: 'assistant', blocks: [{ type: 'text', text: 'Not enough' }] })
  })
})
