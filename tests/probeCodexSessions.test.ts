import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { SESSION_CHECK_IDS, describeItem, describeTurn, parseOnly, redPng, threadFields, threadNotes, turnLifecycle, turnNotes, turnRequests } from '../scripts/probe-codex-sessions'

const USAGE = 'usage: --only takes ids S-1 to S-15, comma separated'

describe('probe-codex-sessions: SESSION_CHECK_IDS and parseOnly', () => {
  it('has fifteen ids, S-1 to S-15 in order', () => {
    expect(SESSION_CHECK_IDS).toHaveLength(15)
    expect([...SESSION_CHECK_IDS]).toEqual(Array.from({ length: 15 }, (_, i) => `S-${i + 1}`))
  })

  it('parseOnly sorts ascending and drops duplicates', () => {
    expect(parseOnly('S-8,S-7,S-7')).toEqual(['S-7', 'S-8'])
    expect(parseOnly('S-10,S-2')).toEqual(['S-2', 'S-10'])
  })

  it('parseOnly throws the usage line for an unknown id, an empty list or a stray word', () => {
    expect(() => parseOnly('S-16')).toThrow(USAGE)
    expect(() => parseOnly('')).toThrow(USAGE)
    expect(() => parseOnly('S-1,x')).toThrow(USAGE)
  })
})

describe('probe-codex-sessions: describeItem', () => {
  it('returns the sorted key names only, never a value', () => {
    const text = describeItem({ type: 'commandExecution', command: 'curl -I https://example.com', exitCode: 0, aggregatedOutput: 'SECRET-OUTPUT' })
    expect(text).toBe('aggregatedOutput, command, exitCode, type')
    expect(text).not.toContain('curl')
    expect(text).not.toContain('SECRET-OUTPUT')
  })
})

describe('probe-codex-sessions: describeTurn', () => {
  const notes = [
    { method: 'turn/started', params: { threadId: 't', turn: { id: 'u1', status: 'inProgress' } } },
    { method: 'item/completed', params: { item: { type: 'agentMessage', id: 'i1', text: 'x'.repeat(300) } } },
    { method: 'item/completed', params: { item: { type: 'reasoning', id: 'i2', summary: [], content: [] } } },
    { method: 'turn/completed', params: { threadId: 't', turn: { id: 'u1', status: 'completed' } } }
  ]
  const requests = [{ method: 'item/fileChange/requestApproval', params: { threadId: 't', turnId: 'u1', itemId: 'i3', reason: 'write a.txt' }, resolved: true }]

  it('reports status, sorted counts, one line per item type, the cut agent text and the request', () => {
    const lines = describeTurn(notes, requests)
    const text = lines.join('\n')
    expect(text).toContain('status completed')
    expect(text).toContain('item/completed=2 turn/completed=1 turn/started=1')
    expect(lines.filter((l) => l.includes('item agentMessage fields ['))).toHaveLength(1)
    expect(text).toContain('item agentMessage fields [id, text, type]')
    expect(text).toContain('item reasoning fields [content, id, summary, type]')
    expect(text).toContain(`"${'x'.repeat(200)}..."`)
    expect(text).not.toContain('x'.repeat(201))
    const request = lines.find((l) => l.includes('request item/fileChange/requestApproval'))
    expect(request).toBeDefined()
    expect(request).toContain('params [itemId, reason, threadId, turnId]')
    expect(request).toContain('resolved true')
  })

  it('says so when there is no turn/completed', () => {
    const lines = describeTurn([notes[0] as (typeof notes)[number]], [])
    expect(lines.join('\n')).toContain('no turn/completed in time')
  })
})

describe('probe-codex-sessions: redPng', () => {
  it('is a valid 16x16 solid red PNG', () => {
    const png = redPng()
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const chunks: Array<{ type: string; data: Buffer }> = []
    for (let at = 8; at < png.length; ) {
      const length = png.readUInt32BE(at)
      chunks.push({ type: png.toString('latin1', at + 4, at + 8), data: png.subarray(at + 8, at + 8 + length) })
      at += 12 + length
    }
    expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND'])
    const ihdr = (chunks[0] as { data: Buffer }).data
    expect(ihdr.readUInt32BE(0)).toBe(16)
    expect(ihdr.readUInt32BE(4)).toBe(16)
    const raw = inflateSync((chunks[1] as { data: Buffer }).data)
    const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: 16 }, () => Buffer.from([0xff, 0x00, 0x00])))])
    expect(raw.equals(Buffer.concat(Array.from({ length: 16 }, () => row)))).toBe(true)
  })
})

describe('probe-codex-sessions: a turn sees only its own notes and requests', () => {
  const note = (method: string, threadId: string, turnId: string, extra: Record<string, unknown> = {}): { method: string; params: unknown } => ({ method, params: { threadId, turnId, turn: { id: turnId, status: 'completed' }, ...extra } })
  const all = [
    note('turn/started', 'T', 'U1'),
    note('item/completed', 'T', 'U1', { item: { type: 'agentMessage', text: 'one' } }),
    note('turn/completed', 'T', 'U1'),
    note('turn/started', 'T', 'U2'),
    note('item/completed', 'T', 'U2', { item: { type: 'agentMessage', text: 'two' } }),
    note('turn/completed', 'T', 'U2'),
    note('turn/started', 'OTHER', 'X1')
  ]

  it('turnNotes stops after the turn/completed of its own turn, so a later turn on the same server is not counted', () => {
    const first = turnNotes(all, 0, 'T', 'U1')
    expect(first.map((n) => n.method)).toEqual(['turn/started', 'item/completed', 'turn/completed'])
    expect(turnNotes(all, 3, 'T', 'U2')).toHaveLength(3)
  })

  it('turnNotes drops notes of another thread and, without a turn/completed, stops at the end mark', () => {
    const noisy = [all[0], note('item/completed', 'OTHER', 'X1'), all[1], all[3]] as typeof all
    expect(turnNotes(noisy, 0, 'T', 'U1', 3).map((n) => n.method)).toEqual(['turn/started', 'item/completed'])
  })

  it('turnRequests keeps the requests of its own thread and turn only', () => {
    const requests = [
      { method: 'item/fileChange/requestApproval', params: { threadId: 'T', turnId: 'U1' } },
      { method: 'item/fileChange/requestApproval', params: { threadId: 'T', turnId: 'U2' } },
      { method: 'item/commandExecution/requestApproval', params: { threadId: 'OTHER', turnId: 'U1' } }
    ]
    expect(turnRequests(requests, 0, 'T', 'U1')).toHaveLength(1)
    expect(turnRequests(requests, 1, 'T', 'U2')).toHaveLength(1)
    expect(turnRequests(requests, 0, 'T', 'U1', 0)).toHaveLength(0)
  })
})

describe('probe-codex-sessions: S-8 counts every turn of the thread, S-10 prints the thread own fields', () => {
  const n = (method: string, threadId: string, id: string): { method: string; params: unknown } => ({ method, params: { threadId, turn: { id, status: 'completed' } } })

  it('turnLifecycle counts a turn started by a steer and names the other turn ids', () => {
    const notes = [n('turn/started', 'T', 'U1'), n('item/started', 'T', 'U1'), n('turn/completed', 'T', 'U1'), n('turn/started', 'T', 'U2'), n('turn/completed', 'T', 'U2'), n('turn/started', 'OTHER', 'X1')]
    expect(turnLifecycle(notes, 0, 'T', 'U1')).toEqual({ started: 2, completed: 2, otherTurnIds: ['U2'] })
  })

  it('turnLifecycle is 1 and 1, with no other ids, when the steer joined the same turn', () => {
    expect(turnLifecycle([n('turn/started', 'T', 'U1'), n('turn/completed', 'T', 'U1')], 0, 'T', 'U1')).toEqual({ started: 1, completed: 1, otherTurnIds: [] })
  })

  it('threadNotes keeps every note of the thread, past the first turn/completed', () => {
    const notes = [n('turn/started', 'T', 'U1'), n('turn/completed', 'T', 'U1'), n('turn/started', 'OTHER', 'X'), n('turn/started', 'T', 'U2')]
    expect(threadNotes(notes, 0, 'T').map((x) => x.method)).toEqual(['turn/started', 'turn/completed', 'turn/started'])
  })

  it('threadFields collects the model fields of the thread itself and leaves the turns out', () => {
    const thread = { id: 't', model: 'm1', modelProvider: 'openai', turns: [{ model: 'inside-a-turn', effort: 'low' }] }
    expect(threadFields(thread, 'thread/read thread')).toEqual(['thread/read thread.model=m1', 'thread/read thread.modelProvider=openai'])
  })
})
