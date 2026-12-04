import { describe, expect, it } from 'vitest'
import type { ChatEvent, PermissionRequest } from '../src/shared/contracts'
import { itemsEqual, reduceEvents } from '../src/renderer/src/chat/model'
import type { ChatItem } from '../src/renderer/src/chat/model'

const T = '2026-11-05T10:00:00.000Z'

function request(id: string, extra: Partial<PermissionRequest> = {}): PermissionRequest {
  return {
    id,
    sessionId: 's1',
    toolName: 'Bash',
    input: { command: 'ls' },
    hasSuggestions: true,
    blockedPath: null,
    decisionReason: null,
    createdAt: T,
    ...extra
  }
}

function assistant(messageId: string, blocks: Extract<ChatEvent, { type: 'assistant_message' }>['blocks'], parent?: string): ChatEvent {
  const event: ChatEvent = { type: 'assistant_message', messageId, blocks, model: 'm', at: T }
  return parent ? ({ ...event, parentToolUseId: parent } as unknown as ChatEvent) : event
}

function textOf(item: ChatItem | undefined): string {
  if (item?.kind !== 'assistant') throw new Error('not an assistant item')
  return item.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('')
}

describe('reduceEvents', () => {
  it('starts idle with no items', () => {
    expect(reduceEvents([])).toEqual({ items: [], status: 'idle', waitingKind: null, pending: null, suggestion: null })
  })

  it('shows a user message', () => {
    const view = reduceEvents([{ type: 'user_message', id: 'u1', text: 'hello', attachments: ['data:text/plain;base64,aGk='], at: T }])
    expect(view.items).toEqual([{ kind: 'user', id: 'u1', text: 'hello', attachments: ['data:text/plain;base64,aGk='], at: T }])
  })

  it('builds one streaming assistant item from deltas', () => {
    const view = reduceEvents([
      { type: 'text_delta', messageId: 'm1', blockIndex: 0, text: 'Hel' },
      { type: 'text_delta', messageId: 'm1', blockIndex: 0, text: 'lo' }
    ])
    expect(view.items).toHaveLength(1)
    const item = view.items[0]!
    expect(item).toMatchObject({ kind: 'assistant', messageId: 'm1', streaming: true, at: null })
    expect(textOf(item)).toBe('Hello')
  })

  it('keeps thinking and text in separate blocks ordered by block index', () => {
    const view = reduceEvents([
      { type: 'thinking_delta', messageId: 'm1', blockIndex: 0, text: 'hmm ' },
      { type: 'thinking_delta', messageId: 'm1', blockIndex: 0, text: 'ok' },
      { type: 'text_delta', messageId: 'm1', blockIndex: 1, text: 'Answer' }
    ])
    const item = view.items[0]
    expect(item?.kind === 'assistant' && item.blocks).toEqual([
      { type: 'thinking', text: 'hmm ok' },
      { type: 'text', text: 'Answer' }
    ])
  })

  it('replaces the streamed item in place with the final message', () => {
    const view = reduceEvents([
      { type: 'user_message', id: 'u1', text: 'q', attachments: [], at: T },
      { type: 'text_delta', messageId: 'm1', blockIndex: 0, text: 'Hel' },
      assistant('m1', [{ type: 'text', text: 'Hello there' }]),
      { type: 'user_message', id: 'u2', text: 'q2', attachments: [], at: T }
    ])
    expect(view.items.map((i) => i.kind)).toEqual(['user', 'assistant', 'user'])
    const item = view.items[1]!
    expect(item).toMatchObject({ streaming: false, at: T })
    expect(textOf(item)).toBe('Hello there')
  })

  it('appends blocks of a second final message with the same id instead of losing the first', () => {
    // Claude Code emits one assistant message per content block, all sharing message.id.
    const view = reduceEvents([
      assistant('m1', [{ type: 'text', text: 'Let me look.' }]),
      assistant('m1', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/a' } }]),
      assistant('m1', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/a' } }])
    ])
    expect(view.items).toHaveLength(1)
    const item = view.items[0]
    expect(item?.kind === 'assistant' && item.blocks.map((b) => b.type)).toEqual(['text', 'tool'])
  })

  it('attaches a tool result to the tool block with that id', () => {
    const view = reduceEvents([
      assistant('m1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]),
      { type: 'tool_result', toolUseId: 't1', content: 'a.txt', isError: false, at: T }
    ])
    const item = view.items[0]
    const block = item?.kind === 'assistant' ? item.blocks[0] : undefined
    expect(block).toMatchObject({ type: 'tool', id: 't1', name: 'Bash', result: { content: 'a.txt', isError: false }, children: [] })
  })

  it('has a null result until the tool answers, and keeps errors', () => {
    const open = reduceEvents([assistant('m1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }])])
    const first = open.items[0]
    expect(first?.kind === 'assistant' && first.blocks[0]).toMatchObject({ result: null })
    const failed = reduceEvents([
      assistant('m1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }]),
      { type: 'tool_result', toolUseId: 't1', content: 'boom', isError: true, at: T }
    ])
    const item = failed.items[0]
    expect(item?.kind === 'assistant' && item.blocks[0]).toMatchObject({ result: { content: 'boom', isError: true } })
  })

  it('applies a tool result that arrives before its tool call', () => {
    const view = reduceEvents([
      { type: 'tool_result', toolUseId: 't1', content: 'early', isError: false, at: T },
      assistant('m1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }])
    ])
    const item = view.items[0]
    expect(item?.kind === 'assistant' && item.blocks[0]).toMatchObject({ result: { content: 'early' } })
  })

  it('nests subagent messages under the parent tool block', () => {
    const view = reduceEvents([
      assistant('m1', [{ type: 'tool_use', id: 'agent1', name: 'Agent', input: { description: 'search' } }]),
      assistant('m2', [{ type: 'tool_use', id: 'inner1', name: 'Grep', input: { pattern: 'x' } }], 'agent1'),
      { type: 'tool_result', toolUseId: 'inner1', content: 'hit', isError: false, at: T },
      { type: 'text_delta', messageId: 'm3', blockIndex: 0, text: 'found', parentToolUseId: 'agent1' } as unknown as ChatEvent,
      { type: 'tool_result', toolUseId: 'agent1', content: 'done', isError: false, at: T }
    ])
    expect(view.items).toHaveLength(1)
    const item = view.items[0]
    const parent = item?.kind === 'assistant' ? item.blocks[0] : undefined
    expect(parent?.type === 'tool' && parent.result?.content).toBe('done')
    const children = parent?.type === 'tool' ? parent.children : []
    expect(children.map((c) => c.kind)).toEqual(['assistant', 'assistant'])
    const inner = children[0]
    expect(inner?.kind === 'assistant' && inner.blocks[0]).toMatchObject({ type: 'tool', name: 'Grep', result: { content: 'hit' } })
    expect(textOf(children[1])).toBe('found')
  })

  it('falls back to the top level when the parent tool is unknown', () => {
    const view = reduceEvents([assistant('m2', [{ type: 'text', text: 'orphan' }], 'nope')])
    expect(view.items).toHaveLength(1)
    expect(textOf(view.items[0])).toBe('orphan')
  })

  it('fills the answer when a permission is resolved and clears pending', () => {
    const pending = reduceEvents([
      { type: 'permission_request', request: request('r1') },
      { type: 'status', status: 'waiting', waitingKind: 'permission', at: T }
    ])
    expect(pending.pending?.id).toBe('r1')
    expect(pending.waitingKind).toBe('permission')
    expect(pending.items[0]).toMatchObject({ kind: 'permission', answer: null })

    const resolved = reduceEvents([
      { type: 'permission_request', request: request('r1') },
      { type: 'status', status: 'waiting', waitingKind: 'permission', at: T },
      { type: 'permission_resolved', requestId: 'r1', answer: { kind: 'allow_once' } },
      { type: 'status', status: 'working', waitingKind: null, at: T }
    ])
    expect(resolved.pending).toBeNull()
    expect(resolved.items[0]).toMatchObject({ kind: 'permission', answer: { kind: 'allow_once' } })
  })

  it('reports the oldest unanswered request as pending', () => {
    const view = reduceEvents([
      { type: 'permission_request', request: request('r1') },
      { type: 'permission_request', request: request('r2') },
      { type: 'status', status: 'waiting', waitingKind: 'permission', at: T },
      { type: 'permission_resolved', requestId: 'r1', answer: { kind: 'deny', note: 'no' } }
    ])
    expect(view.pending?.id).toBe('r2')
  })

  it('drops pending when the session is no longer running', () => {
    const view = reduceEvents([
      { type: 'permission_request', request: request('r1') },
      { type: 'status', status: 'waiting', waitingKind: 'permission', at: T },
      { type: 'status', status: 'interrupted', waitingKind: null, at: T }
    ])
    expect(view.pending).toBeNull()
    expect(view.items[0]).toMatchObject({ kind: 'permission', answer: null })
  })

  it('lets the last status event win', () => {
    const view = reduceEvents([
      { type: 'status', status: 'working', waitingKind: null, at: T },
      { type: 'status', status: 'waiting', waitingKind: 'question', at: T },
      { type: 'status', status: 'idle', waitingKind: null, at: T }
    ])
    expect(view).toMatchObject({ status: 'idle', waitingKind: null })
  })

  it('adds notices and turn results as items', () => {
    const view = reduceEvents([
      { type: 'notice', level: 'warning', text: 'careful', at: T },
      { type: 'turn_result', success: false, numTurns: 1, costUsd: 0.5, durationMs: 1200, errors: ['x'], at: T }
    ])
    expect(view.items).toEqual([
      { kind: 'notice', level: 'warning', text: 'careful', at: T },
      { kind: 'turn', success: false, costUsd: 0.5, durationMs: 1200, errors: ['x'], at: T }
    ])
  })

  it('ignores session_init and unknown event types', () => {
    const view = reduceEvents([
      { type: 'session_init', claudeSessionId: 'c1', model: 'm', tools: [], claudeCodeVersion: '2' },
      { type: 'future_event', whatever: 1 } as unknown as ChatEvent,
      { type: 'user_message', id: 'u1', text: 'hi', attachments: [], at: T }
    ])
    expect(view.items.map((i) => i.kind)).toEqual(['user'])
  })

  it('does not mutate the input events', () => {
    const events: ChatEvent[] = [
      assistant('m1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]),
      { type: 'tool_result', toolUseId: 't1', content: 'a', isError: false, at: T }
    ]
    const before = JSON.stringify(events)
    reduceEvents(events)
    expect(JSON.stringify(events)).toBe(before)
  })
})

describe('itemsEqual', () => {
  it('compares plain data structurally', () => {
    const a = reduceEvents([assistant('m1', [{ type: 'text', text: 'x' }])]).items[0]!
    const b = reduceEvents([assistant('m1', [{ type: 'text', text: 'x' }])]).items[0]!
    const c = reduceEvents([assistant('m1', [{ type: 'text', text: 'y' }])]).items[0]!
    expect(a).not.toBe(b)
    expect(itemsEqual(a, b)).toBe(true)
    expect(itemsEqual(a, c)).toBe(false)
  })
})
