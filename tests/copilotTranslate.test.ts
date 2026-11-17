import { describe, expect, it } from 'vitest'
import { translateCopilotEvent } from '../src/main/sessions/copilot/translate'

// Slice 74a, B7: each row of the table, from a literal event to the chat events.
const NOW = new Date('2026-11-16T10:00:00.000Z')
const ctx = { model: 'gpt-x', now: () => NOW }
const at = NOW.toISOString()
const run = (type: string, data?: unknown) => translateCopilotEvent({ type, data }, ctx)

describe('translateCopilotEvent (B7)', () => {
  it('a message delta is a text delta', () => {
    expect(run('assistant.message_delta', { messageId: 'm1', deltaContent: 'Hel' })).toEqual([{ type: 'text_delta', messageId: 'm1', blockIndex: 0, text: 'Hel' }])
  })

  it('a message is an assistant message with the summary model, and nothing when empty', () => {
    expect(run('assistant.message', { messageId: 'm1', content: 'Hello' })).toEqual([{ type: 'assistant_message', messageId: 'm1', blocks: [{ type: 'text', text: 'Hello' }], model: 'gpt-x', at }])
    expect(run('assistant.message', { messageId: 'm1', content: '' })).toEqual([])
    expect(translateCopilotEvent({ type: 'assistant.message', data: { messageId: 'm', content: 'x' } }, { model: null, now: () => NOW })[0]).toMatchObject({ model: '' })
  })

  it('reasoning is a thinking delta and a thinking block', () => {
    expect(run('assistant.reasoning_delta', { reasoningId: 'r1', deltaContent: 'hm' })).toEqual([{ type: 'thinking_delta', messageId: 'r1', blockIndex: 0, text: 'hm' }])
    expect(run('assistant.reasoning', { reasoningId: 'r1', content: 'hmm' })).toEqual([{ type: 'assistant_message', messageId: 'r1', blocks: [{ type: 'thinking', text: 'hmm' }], model: 'gpt-x', at }])
  })

  it('the shell tool is a Bash tool use with its command', () => {
    expect(run('tool.execution_start', { toolCallId: 't1', toolName: 'bash', arguments: { command: 'ls -la' }, shellToolInfo: { displayCommand: 'ls -la', hasWriteFileRedirection: false, possiblePaths: [] } })).toEqual([
      { type: 'assistant_message', messageId: 'tool:t1', blocks: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls -la' } }], model: 'gpt-x', at }
    ])
  })

  it('an MCP tool is a CopilotMcpCall, any other tool keeps its name and arguments', () => {
    expect(run('tool.execution_start', { toolCallId: 't2', toolName: 'fx-fx_echo', mcpServerName: 'fx', mcpToolName: 'fx_echo', arguments: { a: 1 } })[0]).toMatchObject({
      blocks: [{ type: 'tool_use', id: 't2', name: 'CopilotMcpCall', input: { server: 'fx', tool: 'fx_echo' } }]
    })
    expect(run('tool.execution_start', { toolCallId: 't3', toolName: 'view', arguments: { path: '/p/a' } })[0]).toMatchObject({ blocks: [{ type: 'tool_use', id: 't3', name: 'view', input: { path: '/p/a' } }] })
  })

  it('shell output and a partial result are tool output deltas', () => {
    expect(run('tool.shell_output', { toolCallId: 't1', text: 'line\n', stream: 'stdout', sequence: 1 })).toEqual([{ type: 'tool_output_delta', toolUseId: 't1', text: 'line\n', at }])
    expect(run('tool.execution_partial_result', { toolCallId: 't1', partialOutput: 'x' })).toEqual([{ type: 'tool_output_delta', toolUseId: 't1', text: 'x', at }])
  })

  it('a completed tool is a result, an error when it failed, cut to 20,000 characters', () => {
    expect(run('tool.execution_complete', { toolCallId: 't1', success: true, result: { content: 'done' } })).toEqual([{ type: 'tool_result', toolUseId: 't1', content: 'done', isError: false, at }])
    expect(run('tool.execution_complete', { toolCallId: 't1', success: false, error: { message: 'boom' } })).toEqual([{ type: 'tool_result', toolUseId: 't1', content: 'boom', isError: true, at }])
    const long = run('tool.execution_complete', { toolCallId: 't1', success: true, result: { content: 'x'.repeat(25_000) } })[0]
    expect(long).toMatchObject({ type: 'tool_result' })
    expect((long as { content: string }).content).toHaveLength(20_000)
  })

  it('compaction and a picture are notices', () => {
    expect(run('session.compaction_complete', {})).toEqual([{ type: 'notice', level: 'info', text: 'Copilot compacted the conversation.', at }])
    expect(run('session.binary_asset', {})).toEqual([{ type: 'notice', level: 'info', text: 'Copilot made a picture. Pictures are shown with a later update.', at }])
  })

  it('the title, errors, idle and every other type give nothing (the runner reads them)', () => {
    for (const type of ['session.title_changed', 'session.error', 'session.idle', 'assistant.usage', 'model.call_start', 'session.usage_checkpoint', 'pending_messages.modified', 'session.mcp_servers_loaded', 'unknown.thing']) {
      expect(run(type, { title: 'x', message: 'y' })).toEqual([])
    }
  })

  it('a malformed event gives nothing instead of throwing', () => {
    expect(run('assistant.message_delta', undefined)).toEqual([])
    expect(run('tool.execution_start', 'text')).toEqual([])
  })
})

describe('the link tools of Claunes (slice 83a, B2.7)', () => {
  it('read_session and wait_for_session become a ClaunesLink tool use with the link cut to 300 characters', () => {
    expect(run('tool.execution_start', { toolCallId: 't1', toolName: 'read_session', arguments: { link: 'claunes://session/a', before: 3 } })[0]).toMatchObject({
      messageId: 'tool:t1',
      blocks: [{ type: 'tool_use', id: 't1', name: 'ClaunesLink', input: { tool: 'read_session', link: 'claunes://session/a' } }]
    })
    const long = `claunes://session/${'a'.repeat(400)}`
    const out = run('tool.execution_start', { toolCallId: 't2', toolName: 'wait_for_session', arguments: { link: long } })[0] as unknown as { blocks: Array<{ input: { link: string } }> }
    expect(out.blocks[0]!.input.link).toHaveLength(300)
  })

  it('start_session shows its title and never the prompt', () => {
    const out = run('tool.execution_start', { toolCallId: 't3', toolName: 'start_session', arguments: { title: 'fix tests', prompt: 'run them' } })[0]
    expect(out).toMatchObject({ blocks: [{ type: 'tool_use', id: 't3', name: 'ClaunesLink', input: { tool: 'start_session', title: 'fix tests' } }] })
    expect(JSON.stringify(out)).not.toContain('run them')
  })

  it('an MCP tool or a shell that happens to carry the name is not a link tool', () => {
    expect(run('tool.execution_start', { toolCallId: 't4', toolName: 'read_session', mcpServerName: 'fx', mcpToolName: 'read_session', arguments: {} })[0]).toMatchObject({ blocks: [{ name: 'CopilotMcpCall' }] })
    expect(run('tool.execution_start', { toolCallId: 't5', toolName: 'view', arguments: { path: '/p' } })[0]).toMatchObject({ blocks: [{ name: 'view' }] })
  })
})
