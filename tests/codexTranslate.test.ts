import { describe, expect, it } from 'vitest'
import { paramsForMode } from '../src/main/sessions/codex/threadParams'
import { translateItem, translateNotification, type CodexItem } from '../src/main/sessions/codex/translate'

// Slice 68a, B3.1 and B11: pure functions, no process.
const AT = '2026-11-14T10:00:00.000Z'
const ctx = { model: 'm1' as string | null, at: AT }
const now = (): Date => new Date(AT)

describe('translateNotification', () => {
  it('an agent message delta is a text delta of that item', () => {
    expect(translateNotification('item/agentMessage/delta', { threadId: 't', turnId: 'u', itemId: 'i1', delta: 'Hi' }, { model: null, now })).toEqual([
      { type: 'text_delta', messageId: 'i1', blockIndex: 0, text: 'Hi' }
    ])
  })

  it('plan and reasoning deltas are text and thinking deltas', () => {
    expect(translateNotification('item/plan/delta', { threadId: 't', turnId: 'u', itemId: 'p1', delta: 'Step' }, { model: null, now })).toEqual([{ type: 'text_delta', messageId: 'p1', blockIndex: 0, text: 'Step' }])
    expect(translateNotification('item/reasoning/summaryTextDelta', { threadId: 't', turnId: 'u', itemId: 'r1', delta: 'Hmm', summaryIndex: 0 }, { model: null, now })).toEqual([
      { type: 'thinking_delta', messageId: 'r1', blockIndex: 0, text: 'Hmm' }
    ])
  })

  it('item/started and item/completed go through translateItem with the time of now()', () => {
    const events = translateNotification('item/completed', { threadId: 't', turnId: 'u', completedAtMs: 1, item: { type: 'agentMessage', id: 'a1', text: 'Done' } }, { model: 'm1', now })
    expect(events).toEqual([{ type: 'assistant_message', messageId: 'a1', blocks: [{ type: 'text', text: 'Done' }], model: 'm1', at: AT }])
  })

  it('the output of a running command is a tool output delta of that item', () => {
    expect(translateNotification('item/commandExecution/outputDelta', { threadId: 't', turnId: 'u', itemId: 'c1', delta: '1\n' }, { model: null, now })).toEqual([
      { type: 'tool_output_delta', toolUseId: 'c1', text: '1\n', at: AT }
    ])
    expect(translateNotification('item/commandExecution/outputDelta', { threadId: 't', turnId: 'u', itemId: 'c1', delta: '' }, { model: null, now })).toEqual([])
  })

  it('everything that is not shown gives nothing', () => {
    for (const method of ['turn/plan/updated', 'turn/diff/updated', 'thread/tokenUsage/updated', 'account/rateLimits/updated', 'mcpServer/startupStatus/updated', 'turn/moderationMetadata', 'warning', 'thread/started', 'nonsense']) {
      expect(translateNotification(method, {}, { model: null, now })).toEqual([])
    }
  })
})

describe('translateItem', () => {
  it('a finished command is a tool result, an error when the exit code is not 0', () => {
    const item = { type: 'commandExecution', id: 'c1', command: 'ls', status: 'completed', exitCode: 1, aggregatedOutput: 'x' } as CodexItem
    expect(translateItem(item, 'completed', ctx)).toEqual([{ type: 'tool_result', toolUseId: 'c1', content: 'x', isError: true, at: AT }])
    expect(translateItem({ ...item, exitCode: 0 } as CodexItem, 'completed', ctx)).toMatchObject([{ isError: false }])
    expect(translateItem({ ...item, exitCode: null, status: 'failed' } as CodexItem, 'completed', ctx)).toMatchObject([{ isError: true }])
  })

  it('a command output is cut to 20,000 characters', () => {
    const item = { type: 'commandExecution', id: 'c1', command: 'ls', status: 'completed', exitCode: 0, aggregatedOutput: 'y'.repeat(30_000) } as CodexItem
    const [event] = translateItem(item, 'completed', ctx)
    expect(event).toMatchObject({ type: 'tool_result' })
    expect((event as { content: string }).content).toHaveLength(20_000)
  })

  it('a started command is a Bash tool use', () => {
    expect(translateItem({ type: 'commandExecution', id: 'c1', command: 'ls -la', status: 'inProgress' } as CodexItem, 'started', ctx)).toEqual([
      { type: 'assistant_message', messageId: 'c1', blocks: [{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'ls -la' } }], model: 'm1', at: AT }
    ])
  })

  it('file changes: a tool use with the paths and kinds, a tool result with a line per file and the status', () => {
    const changes = [
      { path: '/p/a.txt', kind: { type: 'add' }, diff: '+x' },
      { path: '/p/b.txt', kind: { type: 'update', move_path: null }, diff: '-a\n+b' }
    ]
    const started = translateItem({ type: 'fileChange', id: 'f1', changes, status: 'inProgress' } as CodexItem, 'started', ctx)
    expect(started).toMatchObject([{ type: 'assistant_message', blocks: [{ type: 'tool_use', id: 'f1', name: 'CodexFileChange', input: { changes: [{ path: '/p/a.txt', kind: 'add' }, { path: '/p/b.txt', kind: 'update' }] } }] }])
    expect(translateItem({ type: 'fileChange', id: 'f1', changes, status: 'completed' } as CodexItem, 'completed', ctx)).toEqual([
      { type: 'tool_result', toolUseId: 'f1', content: 'add /p/a.txt\nupdate /p/b.txt\n(completed)', isError: false, at: AT }
    ])
    expect(translateItem({ type: 'fileChange', id: 'f1', changes, status: 'failed' } as CodexItem, 'completed', ctx)).toMatchObject([{ isError: true }])
  })

  it('web search and MCP tool calls', () => {
    expect(translateItem({ type: 'webSearch', id: 'w1', query: 'dozer' } as CodexItem, 'started', ctx)).toMatchObject([{ blocks: [{ type: 'tool_use', id: 'w1', name: 'WebSearch', input: { query: 'dozer' } }] }])
    // At completion the card is announced again with the query (the runner drops it when the search started with its query), then the result.
    expect(translateItem({ type: 'webSearch', id: 'w1', query: 'dozer' } as CodexItem, 'completed', ctx)).toMatchObject([{ type: 'assistant_message' }, { type: 'tool_result', toolUseId: 'w1', content: 'dozer', isError: false }])
    expect(translateItem({ type: 'mcpToolCall', id: 'm1', server: 'fx', tool: 'fx_echo', status: 'inProgress' } as CodexItem, 'started', ctx)).toMatchObject([{ blocks: [{ type: 'tool_use', name: 'CodexMcpCall', input: { server: 'fx', tool: 'fx_echo' } }] }])
    expect(translateItem({ type: 'mcpToolCall', id: 'm1', server: 'fx', tool: 'fx_echo', status: 'failed' } as CodexItem, 'completed', ctx)).toMatchObject([{ type: 'tool_result', toolUseId: 'm1', isError: true }])
  })

  it('a web search card appears with the first query Codex has: nothing while it is empty, the query at completion', () => {
    expect(translateItem({ type: 'webSearch', id: 'w2', query: '' } as CodexItem, 'started', ctx)).toEqual([])
    expect(translateItem({ type: 'webSearch', id: 'w2', query: 'latest node lts' } as CodexItem, 'completed', ctx)).toMatchObject([
      { type: 'assistant_message', messageId: 'w2', blocks: [{ type: 'tool_use', id: 'w2', name: 'WebSearch', input: { query: 'latest node lts' } }] },
      { type: 'tool_result', toolUseId: 'w2', content: 'latest node lts', isError: false }
    ])
  })

  it('reasoning: the summary as a thinking block, nothing when it is empty', () => {
    expect(translateItem({ type: 'reasoning', id: 'r1', summary: ['a', 'b'], content: [] } as CodexItem, 'completed', ctx)).toMatchObject([{ type: 'assistant_message', messageId: 'r1', blocks: [{ type: 'thinking', text: 'a\nb' }] }])
    expect(translateItem({ type: 'reasoning', id: 'r1', summary: [], content: [] } as CodexItem, 'completed', ctx)).toEqual([])
  })

  it('a plan item is text', () => {
    expect(translateItem({ type: 'plan', id: 'p1', text: '1. Do it' } as CodexItem, 'completed', ctx)).toMatchObject([{ type: 'assistant_message', messageId: 'p1', blocks: [{ type: 'text', text: '1. Do it' }] }])
  })

  it('a userMessage item gives nothing, a contextCompaction item is a notice', () => {
    expect(translateItem({ type: 'userMessage', id: 'u1', content: [] } as CodexItem, 'completed', ctx)).toEqual([])
    expect(translateItem({ type: 'userMessage', id: 'u1', content: [] } as CodexItem, 'started', ctx)).toEqual([])
    expect(translateItem({ type: 'contextCompaction', id: 'k1' } as CodexItem, 'completed', ctx)).toEqual([{ type: 'notice', level: 'info', text: 'Codex compacted the conversation.', at: AT }])
  })
})

// Slice 75a, B1 (decision 790): a picture is an event with an id, a size and a prompt; the bytes never travel.
describe('translateItem: imageGeneration', () => {
  const BASE64 = 'QUJDREVGRw=='.repeat(500)
  const picture = { type: 'imageGeneration', id: 'g1', status: 'completed', revisedPrompt: 'A red fox', result: BASE64, savedPath: '/h/generated_images/t/g1.png' } as CodexItem

  it('a completed picture with a savedPath is one codex_picture with its prompt and the size of the file, and no result anywhere', () => {
    const recorded: Array<[string, string]> = []
    const pictures = { record: (itemId: string, path: string) => (recorded.push([itemId, path]), { bytes: 70, width: 16, height: 16 }) }
    const events = translateItem(picture, 'completed', { ...ctx, pictures })
    expect(events).toEqual([{ type: 'codex_picture', itemId: 'g1', bytes: 70, width: 16, height: 16, prompt: 'A red fox', at: AT }])
    expect(JSON.stringify(events)).not.toContain('QUJDREVGRw')
    expect(JSON.stringify(events)).not.toContain('result')
    expect(recorded).toEqual([['g1', '/h/generated_images/t/g1.png']])
    expect(translateItem(picture, 'started', { ...ctx, pictures })).toEqual([])
  })

  it('without a way to read the file the event still comes, with no size; a missing revisedPrompt is null', () => {
    const { revisedPrompt: _drop, ...bare } = picture as CodexItem & { revisedPrompt?: string }
    expect(translateItem(bare as CodexItem, 'completed', ctx)).toEqual([{ type: 'codex_picture', itemId: 'g1', bytes: 0, width: null, height: null, prompt: null, at: AT }])
    expect(translateItem({ ...picture, revisedPrompt: null } as CodexItem, 'completed', ctx)).toMatchObject([{ prompt: null }])
  })

  it('without a savedPath, or with a status other than completed, it is a warning notice with the reason', () => {
    const notice = (text: string) => [{ type: 'notice', level: 'warning', text, at: AT }]
    expect(translateItem({ type: 'imageGeneration', id: 'g2', status: 'completed', result: BASE64 } as CodexItem, 'completed', ctx)).toEqual(notice('Codex could not make the picture: no file was saved.'))
    expect(translateItem({ type: 'imageGeneration', id: 'g2', status: 'failed', error: { message: 'The prompt was refused.' } } as CodexItem, 'completed', ctx)).toEqual(notice('Codex could not make the picture: The prompt was refused.'))
    expect(translateItem({ type: 'imageGeneration', id: 'g2', status: 'failed' } as CodexItem, 'completed', ctx)).toEqual(notice('Codex could not make the picture: failed.'))
    expect(translateItem({ ...picture, status: 'failed' } as CodexItem, 'completed', ctx)).toEqual(notice('Codex could not make the picture: failed.'))
    expect(JSON.stringify(translateItem({ type: 'imageGeneration', id: 'g2', status: 'failed', result: BASE64 } as CodexItem, 'completed', ctx))).not.toContain('QUJDREVGRw')
    expect(translateItem({ type: 'imageGeneration', id: 'g2' } as CodexItem, 'started', ctx)).toEqual([])
  })

  it('the old "later update" notice is gone', () => {
    expect(JSON.stringify(translateItem({ type: 'imageGeneration', id: 'g3' } as CodexItem, 'completed', ctx))).not.toContain('later update')
  })
})

describe('paramsForMode', () => {
  it('commands never get the network, in any mode', () => {
    for (const mode of ['workspace', 'readOnly', 'plan', 'chat'] as const) {
      const { sandboxPolicy } = paramsForMode(mode, 'm', null)
      expect(sandboxPolicy).toMatchObject({ networkAccess: false })
    }
    expect(paramsForMode('workspace', 'm', null).sandboxPolicy).toEqual({ type: 'workspaceWrite', writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false })
    expect(paramsForMode('readOnly', 'm', null).sandboxPolicy).toEqual({ type: 'readOnly', networkAccess: false })
  })

  it('plan is a collaboration mode with the model and effort in its settings', () => {
    expect(paramsForMode('plan', 'm', 'low').collaborationMode).toEqual({ mode: 'plan', settings: { model: 'm', reasoning_effort: 'low', developer_instructions: null } })
    expect(paramsForMode('workspace', 'm', null).collaborationMode).toEqual({ mode: 'default', settings: { model: 'm', reasoning_effort: null, developer_instructions: null } })
    expect(paramsForMode('plan', 'm', null).sandboxPolicy).toEqual({ type: 'readOnly', networkAccess: false })
  })

  it('only a chat never asks; every other mode asks on request', () => {
    expect(paramsForMode('chat', 'm', null).approvalPolicy).toBe('never')
    for (const mode of ['workspace', 'readOnly', 'plan'] as const) expect(paramsForMode(mode, 'm', null).approvalPolicy).toBe('on-request')
  })
})

// Slice 258h (B11.1): the chat line of a link tool call names the space and the computer, as the Copilot line does.
describe('a dynamicToolCall that reaches another computer', () => {
  const call = (tool: string, args: Record<string, unknown>): unknown => {
    const [event] = translateItem({ type: 'dynamicToolCall', id: 'd1', tool, arguments: args, status: 'inProgress' } as CodexItem, 'started', ctx)
    return (event as { blocks: Array<{ input: unknown }> }).blocks[0]!.input
  }

  it('a start shows its title, space and computer, never the prompt', () => {
    expect(call('start_session', { title: 'T', prompt: 'secret', space: '/p', computer: 'Mini' })).toEqual({ tool: 'start_session', title: 'T', space: '/p', computer: 'Mini' })
    expect(call('start_session', { title: 'T', prompt: 'p' })).toEqual({ tool: 'start_session', title: 'T' })
  })

  it('the space and profile lists show their computer', () => {
    expect(call('list_spaces', { computer: 'Mini' })).toEqual({ tool: 'list_spaces', computer: 'Mini' })
    expect(call('list_profiles', { computer: 'x'.repeat(900) })).toEqual({ tool: 'list_profiles', computer: 'x'.repeat(300) })
    expect(call('list_spaces', { computer: '' })).toEqual({ tool: 'list_spaces' })
  })
})
