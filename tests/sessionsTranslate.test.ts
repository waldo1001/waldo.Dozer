import { describe, expect, it } from 'vitest'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { createTranslateContext, permissionModeOf, translate } from '../src/main/sessions/translate'
import { assistantText, assistantToolUse, resultError, resultSuccess, systemInit, textDelta, toolResult } from './fakes/fakeSdk'

const now = () => new Date('2026-11-05T12:00:00.000Z')
const raw = (value: unknown): SDKMessage => value as SDKMessage

describe('translate', () => {
  it('system init becomes session_init', () => {
    expect(translate(systemInit('s1', { model: 'm1', tools: ['Bash'] }), undefined, now)).toEqual([
      { type: 'session_init', claudeSessionId: 's1', model: 'm1', tools: ['Bash'], claudeCodeVersion: '2.1.318' }
    ])
  })

  it('text and thinking deltas carry the message id from message_start and the block index', () => {
    const ctx = createTranslateContext()
    const start = raw({ type: 'stream_event', session_id: 's1', parent_tool_use_id: null, event: { type: 'message_start', message: { id: 'msg_9' } } })
    expect(translate(start, ctx, now)).toEqual([])
    expect(translate(textDelta('s1', 'hel', 2), ctx, now)).toEqual([{ type: 'text_delta', messageId: 'msg_9', blockIndex: 2, text: 'hel', parentToolUseId: null }])
    const thinking = raw({ type: 'stream_event', session_id: 's1', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } } })
    expect(translate(thinking, ctx, now)).toEqual([{ type: 'thinking_delta', messageId: 'msg_9', blockIndex: 0, text: 'hmm', parentToolUseId: null }])
  })

  it('other stream events (input_json_delta, content_block_start) are ignored', () => {
    const json = raw({ type: 'stream_event', session_id: 's1', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{' } } })
    const blockStart = raw({ type: 'stream_event', session_id: 's1', parent_tool_use_id: null, event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } })
    expect(translate(json, undefined, now)).toEqual([])
    expect(translate(blockStart, undefined, now)).toEqual([])
  })

  it('assistant messages keep text, thinking and tool_use blocks', () => {
    const message = raw({
      type: 'assistant',
      session_id: 's1',
      parent_tool_use_id: null,
      message: {
        id: 'msg_1',
        model: 'claude-sonnet-5-5',
        content: [
          { type: 'thinking', thinking: 'plan', signature: 'x' },
          { type: 'text', text: 'pong' },
          { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } },
          { type: 'redacted_thinking', data: 'zzz' }
        ]
      }
    })
    expect(translate(message, undefined, now)).toEqual([
      {
        type: 'assistant_message',
        messageId: 'msg_1',
        model: 'claude-sonnet-5-5',
        at: '2026-11-05T12:00:00.000Z',
        parentToolUseId: null,
        blocks: [
          { type: 'thinking', text: 'plan' },
          { type: 'text', text: 'pong' },
          { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } }
        ]
      }
    ])
    expect(translate(assistantText('s1', 'x', 'msg_2'), undefined, now)[0]).toMatchObject({ messageId: 'msg_2' })
    expect(translate(assistantToolUse('s1', 'toolu_2', 'Read', { file_path: '/a' }), undefined, now)[0]).toMatchObject({
      blocks: [{ type: 'tool_use', id: 'toolu_2', name: 'Read' }]
    })
  })

  it('tool results with string or block content, with the error flag', () => {
    expect(translate(toolResult('s1', 'toolu_1', 'ok'), undefined, now)).toEqual([
      { type: 'tool_result', toolUseId: 'toolu_1', content: 'ok', isError: false, at: '2026-11-05T12:00:00.000Z', parentToolUseId: null }
    ])
    const blocks = raw({
      type: 'user',
      session_id: 's1',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_2', is_error: true, content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }] }
    })
    expect(translate(blocks, undefined, now)).toEqual([
      { type: 'tool_result', toolUseId: 'toolu_2', content: 'a\nb', isError: true, at: '2026-11-05T12:00:00.000Z', parentToolUseId: null }
    ])
  })

  it('user messages without tool results (prompt echoes) produce nothing', () => {
    const echo = raw({ type: 'user', session_id: 's1', parent_tool_use_id: null, message: { role: 'user', content: 'hi' } })
    expect(translate(echo, undefined, now)).toEqual([])
  })

  it('result success and result error become turn_result', () => {
    expect(translate(resultSuccess('s1', { numTurns: 3, costUsd: 0.5 }), undefined, now)).toEqual([
      { type: 'turn_result', success: true, numTurns: 3, costUsd: 0.5, durationMs: 1200, errors: [], at: '2026-11-05T12:00:00.000Z', tokens: 200 }
    ])
    expect(translate(resultError('s1', ['boom']), undefined, now)).toEqual([
      { type: 'turn_result', success: false, numTurns: 1, costUsd: 0, durationMs: 10, errors: ['boom'], at: '2026-11-05T12:00:00.000Z' }
    ])
  })

  it('unknown message types and subtypes translate to nothing', () => {
    expect(translate(raw({ type: 'system', subtype: 'session_state_changed', state: 'idle', session_id: 's1' }), undefined, now)).toEqual([])
    expect(translate(raw({ type: 'system', subtype: 'status', permissionMode: 'plan', session_id: 's1' }), undefined, now)).toEqual([])
    expect(translate(raw({ type: 'system', subtype: 'something_new', session_id: 's1' }), undefined, now)).toEqual([])
    expect(translate(raw({ type: 'brand_new_type', session_id: 's1' }), undefined, now)).toEqual([])
  })

  it('subagent messages keep parentToolUseId', () => {
    const sub = raw({
      type: 'assistant',
      session_id: 's1',
      parent_tool_use_id: 'toolu_parent',
      message: { id: 'msg_s', model: 'm', content: [{ type: 'text', text: 'inner' }] }
    })
    expect(translate(sub, undefined, now)[0]).toMatchObject({ type: 'assistant_message', parentToolUseId: 'toolu_parent' })
    const subDelta = raw({ type: 'stream_event', session_id: 's1', parent_tool_use_id: 'toolu_parent', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'i' } } })
    expect(translate(subDelta, undefined, now)[0]).toMatchObject({ type: 'text_delta', parentToolUseId: 'toolu_parent' })
    const subResult = raw({ type: 'user', session_id: 's1', parent_tool_use_id: 'toolu_parent', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'r' }] } })
    expect(translate(subResult, undefined, now)[0]).toMatchObject({ type: 'tool_result', parentToolUseId: 'toolu_parent' })
  })

  it('permissionModeOf reads system/status only', () => {
    expect(permissionModeOf(raw({ type: 'system', subtype: 'status', permissionMode: 'plan', session_id: 's' }))).toBe('plan')
    expect(permissionModeOf(raw({ type: 'system', subtype: 'status', session_id: 's' }))).toBeUndefined()
    expect(permissionModeOf(raw({ type: 'system', subtype: 'status', permissionMode: 'nonsense', session_id: 's' }))).toBeUndefined()
    expect(permissionModeOf(textDelta('s', 'x'))).toBeUndefined()
  })
})
