import { describe, expect, it, vi } from 'vitest'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { argvExposure } from '../src/main/setups/argv'
import { reduceEvents, type ChatItem, type ViewBlock } from '../src/renderer/src/chat/model'
import { assistantText, assistantToolUse, messageStart, resultSuccess, textDelta, toolResult } from './fakes/fakeSdk'
import { createDevFakeSdk } from '../src/main/sessions/devFakeSdk'
import { SessionManager } from '../src/main/sessions/manager'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import type { ChatEvent } from '../src/shared/contracts'
import { createHarness, fakeSetupDeps, flush, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

/** Slice 34b: the session options ask the CLI to forward subagent text and thinking (decision 179, probe answers in docs/SDK-FACTS.md). */

async function started(h = createHarness(), message = 'hello') {
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: message })
  return { ...h, id: s.id, run: h.runs[h.runs.length - 1]! }
}

/** A frame as a forwarded subagent sends it: `parent_tool_use_id` is the `Agent` tool_use id (probe answer (a)). */
const sub = (message: SDKMessage, parent: string): SDKMessage => ({ ...(message as unknown as Record<string, unknown>), parent_tool_use_id: parent }) as unknown as SDKMessage

const toolBlocks = (items: ChatItem[]): Extract<ViewBlock, { type: 'tool' }>[] =>
  items.flatMap((i) => (i.kind === 'assistant' ? i.blocks.filter((b): b is Extract<ViewBlock, { type: 'tool' }> => b.type === 'tool') : []))
const textsOf = (items: ChatItem[]): string[] => items.flatMap((i) => (i.kind === 'assistant' ? i.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : []))

describe('forwardSubagentText (slice 34b)', () => {
  it('option set: a new session asks for subagent text and keeps includePartialMessages', async () => {
    const { run } = await started()
    expect(run.options.forwardSubagentText).toBe(true)
    expect(run.options.includePartialMessages).toBe(true)
  })

  it('resume keeps it: a stored session that is resumed still sets the option', async () => {
    const h = createHarness([makeProfile({ id: 'p1', accountId: 'a1' })], undefined, { loadHistory: async () => ({ kind: 'missing' }) })
    h.repository.upsert(summary({ id: 'old', accountId: 'a1', status: 'idle' }))
    await h.manager.send('old', 'carry on')
    await flush()
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options.resume).toBe('old')
    expect(h.runs[0]!.options.forwardSubagentText).toBe(true)
  })

  it('not on the command line: argvExposure knows the option and prints nothing for it', async () => {
    const { run } = await started()
    const args = argvExposure(run.options)
    expect(args.some((a) => a.toLowerCase().includes('forward'))).toBe(false)
    expect(args).toContain('--include-partial-messages')
  })

  it('live nests: a subagent message lands in its Agent card, not at the top level', async () => {
    const h = await started()
    h.run.emit(assistantToolUse(h.id, 't1', 'Agent', { description: 'd', prompt: 'p' }))
    h.run.emit(sub(assistantText(h.id, 'Working on it', 'sm1'), 't1'))
    await flush()
    const view = reduceEvents(h.manager.events(h.id))
    expect(textsOf(view.items)).not.toContain('Working on it')
    const card = toolBlocks(view.items).find((b) => b.id === 't1')!
    expect(textsOf(card.children)).toEqual(['Working on it'])
  })

  it('deltas replaced: a subagent text_delta is dropped when its final message arrives', async () => {
    const h = await started()
    h.run.emit(assistantToolUse(h.id, 't1', 'Agent', { description: 'd', prompt: 'p' }))
    h.run.emit(sub(messageStart(h.id, 'sm1'), 't1'))
    h.run.emit(sub(textDelta(h.id, 'Work'), 't1'))
    await flush()
    expect(h.manager.events(h.id).some((e) => e.type === 'text_delta' && e.parentToolUseId === 't1')).toBe(true)
    h.run.emit(sub(assistantText(h.id, 'Working on it', 'sm1'), 't1'))
    await flush()
    const log = h.manager.events(h.id)
    expect(log.some((e) => e.type === 'text_delta' && e.messageId === 'sm1')).toBe(false)
    expect(log.filter((e) => e.type === 'assistant_message' && e.messageId === 'sm1')).toHaveLength(1)
  })

  it('title ignores it: the first reply handed to the title generator is the main reply', async () => {
    const onTurnFinished = vi.fn()
    const h = await started(createHarness(undefined, undefined, { onTurnFinished }))
    h.run.emit(assistantToolUse(h.id, 't1', 'Agent', { description: 'd', prompt: 'p' }))
    h.run.emit(assistantText(h.id, 'Main answer', 'm1'))
    h.run.emit(sub(assistantText(h.id, 'Subagent chatter', 'sm1'), 't1'))
    h.run.emit(toolResult(h.id, 't1', 'done'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(onTurnFinished).toHaveBeenCalledOnce()
    expect(onTurnFinished.mock.calls[0]![0].firstReply).toBe('Main answer')
  })

  it('prompt not shown: a forwarded subagent prompt (user frame with a text block) adds no user_message', async () => {
    const h = await started()
    h.run.emit(assistantToolUse(h.id, 't1', 'Agent', { description: 'd', prompt: 'p' }))
    const prompt = {
      type: 'user',
      session_id: h.id,
      uuid: 'u-sub',
      parent_tool_use_id: 't1',
      message: { role: 'user', content: [{ type: 'text', text: 'Do the subagent task' }] }
    } as unknown as SDKMessage
    h.run.emit(prompt)
    await flush()
    const log = h.manager.events(h.id)
    expect(log.filter((e) => e.type === 'user_message').map((e) => (e as { text: string }).text)).toEqual(['hello'])
    expect(log.some((e) => JSON.stringify(e).includes('Do the subagent task'))).toBe(false)
  })
})

describe('dev fake SDK: "subagent text" (L3, the smoke script)', () => {
  it('the subagent talks inside its Agent card: streamed text, thinking, text and a Bash step; the top level has none of it', async () => {
    const events: ChatEvent[] = []
    const manager = new SessionManager({
      sdk: createDevFakeSdk({ stepMs: 1 }),
      getProfile: (id) => makeProfile({ id }),
      ...fakeSetupDeps().deps,
      repository: new InMemorySessionRepository(),
      emit: (event, payload) => {
        if (event === 'session:event') events.push((payload as { event: ChatEvent }).event)
      },
      loginShellPath: async () => undefined,
      claudePath: '/never/spawned'
    })
    const s = await manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'run a subagent text script' })
    await vi.waitFor(() => expect(manager.list().find((x) => x.id === s.id)!.status).toBe('idle'), { timeout: 10_000 })
    const view = reduceEvents(manager.events(s.id))
    const card = toolBlocks(view.items).find((b) => b.id === 't-text')!
    expect(textsOf(view.items)).not.toContain('Subagent final text (fake)')
    expect(textsOf(card.children)).toEqual(expect.arrayContaining(['Working on it', 'Subagent final text (fake)']))
    expect(card.children.some((c) => c.kind === 'assistant' && c.blocks.some((b) => b.type === 'thinking'))).toBe(true)
    expect(toolBlocks(card.children).map((b) => b.name)).toEqual(['Bash'])
    expect(card.result?.content).toBe('The subagent is done (fake).')
  })
})
