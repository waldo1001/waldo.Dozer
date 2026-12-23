import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryStore } from '../src/main/operators/memory/store'
import { memoryAppend } from '../src/main/operators/memory/prompt'
import { createOperatorMemoryPort } from '../src/main/operators/memory/port'
import { MEMORY_SERVER, MEMORY_TOOLS } from '../src/shared/operatorMemory'
import { keepsMemory, operatorAppend, operatorOfPath } from '../src/shared/operators'
import type { Operator } from '../src/shared/contracts'
import { createHarness, flush, makeAccount, makeProfile, settingsOf } from './fakes/sessionsHarness'

// Slice 211a (B3.5, B5.1, B5.4, B6): what a launch in an operator's folder gets.

const NOW = (): Date => new Date(2026, 11, 22, 14, 5, 9)

function setup(over: Partial<Operator> = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-memory-launch-')))
  const work = join(root, 'tank')
  mkdirSync(work)
  const op: Operator = {
    id: 'o1',
    name: 'Tank',
    icon: null,
    color: null,
    profileId: 'p1',
    homePath: work,
    homeKind: 'dozer',
    keepMemory: true,
    instructions: 'Answer in Dutch.',
    showFiles: false,
    createdAt: '2026-12-23T09:00:00.000Z',
    removedAt: null,
    ...over
  }
  const memoryDir = join(root, 'memory')
  const changed = vi.fn()
  const port = createOperatorMemoryPort({ operators: () => [op], memoryDirOf: () => memoryDir, now: NOW, onChanged: changed })
  const store = createMemoryStore(memoryDir, NOW)
  const h = createHarness(undefined, undefined, { operatorOf: (path) => operatorOfPath([op], path), operatorMemory: port })
  return { root, work, op, memoryDir, store, h, changed, port }
}

const askOptions = { signal: new AbortController().signal, toolUseID: 't', suggestions: [] } as never

describe('a session in the folder of an operator with keepMemory', () => {
  it('appends the 210 text, a blank line and the memory text, read from disk at launch', async () => {
    const { work, op, store, h } = setup()
    store.saveNote({ title: 'Customers', text: 'Acme pays late.' })
    store.addLog('shipped')
    store.addInboxText('call Bob')
    await h.manager.start({ profileId: 'p1', projectPath: work, firstMessage: 'hi' })
    const expected = memoryAppend({
      notes: [{ title: 'Customers', file: 'customers.md', text: 'Acme pays late.', loaded: true }],
      log: ['- 2026-12-22 14:05 shipped'],
      inbox: ['note-20261222-140509.md']
    })
    expect(h.runs[0]!.options.systemPrompt).toEqual({ type: 'preset', preset: 'claude_code', append: `${operatorAppend(op)}\n\n${expected}` })
  })

  it('has the server dozer-memory and the nine tool names in allowedTools', async () => {
    const { work, h } = setup()
    await h.manager.start({ profileId: 'p1', projectPath: work, firstMessage: 'hi' })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[MEMORY_SERVER]).toBeDefined()
    for (const name of MEMORY_TOOLS) expect(options.allowedTools).toContain(`mcp__${MEMORY_SERVER}__${name}`)
  })

  it('also holds for a scheduled run in the folder', async () => {
    const { work, h } = setup()
    const { summary } = await import('./overviewHelpers')
    h.repository.upsert(summary({ id: 'run1', accountId: 'a1', status: 'idle', scheduleId: 'sch1', projectPath: work }))
    await h.manager.send('run1', 'check it')
    await flush()
    expect(h.runs[0]!.options.mcpServers?.[MEMORY_SERVER]).toBeDefined()
    expect((h.runs[0]!.options.systemPrompt as { append: string }).append).toContain('# Your memory')
  })

  it('lets the memory tools through canUseTool with no card', async () => {
    const { work, h } = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: work, firstMessage: 'hi' })
    const result = await h.runs[0]!.options.canUseTool!(`mcp__${MEMORY_SERVER}__save_note`, { title: 'A', text: 'x' }, askOptions)
    expect(result).toMatchObject({ behavior: 'allow' })
    expect(h.requests(s.id)).toHaveLength(0)
  })

  it('allows a Read inside the memory folder without a card and sends a path outside it to the broker', async () => {
    const { work, root, memoryDir, store, h } = setup()
    store.saveNote({ title: 'Customers', text: 'x' })
    const outside = join(root, 'outside.txt')
    writeFileSync(outside, 'secret')
    const s = await h.manager.start({ profileId: 'p1', projectPath: work, firstMessage: 'hi' })
    const canUseTool = h.runs[0]!.options.canUseTool!
    const inside = join(memoryDir, 'notes', 'customers.md')
    expect(await canUseTool('Read', { file_path: inside }, askOptions)).toMatchObject({ behavior: 'allow' })
    expect(h.requests(s.id)).toHaveLength(0)
    void canUseTool('Read', { file_path: outside }, askOptions)
    await flush()
    expect(h.requests(s.id)).toHaveLength(1)
    // A link inside the memory folder that points out of it is not inside.
    symlinkSync(outside, join(memoryDir, 'notes', 'link.md'))
    void canUseTool('Read', { file_path: join(memoryDir, 'notes', 'link.md') }, askOptions)
    await flush()
    expect(h.requests(s.id)).toHaveLength(2)
    // Only Read is let through: a Write in the memory folder follows the permission mode.
    void canUseTool('Write', { file_path: inside }, askOptions)
    await flush()
    expect(h.requests(s.id)).toHaveLength(3)
  })

  it('turns Claude Code\'s own memory off with autoMemoryEnabled false in the settings file (B6.2, probe A1 OFF)', async () => {
    const { work, h } = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: work, firstMessage: 'hi' })
    expect(settingsOf(h.runs[0]!.options)).toMatchObject({ autoMemoryEnabled: false })
    expect(typeof h.runs[0]!.options.settings).toBe('string') // a file, never inline (decision 80)
    expect(h.runFile(s.id, 'settings.json')).toMatchObject({ autoMemoryEnabled: false })
    expect(h.runs[0]!.options.env?.['CLAUDE_CODE_DISABLE_AUTO_MEMORY']).toBeUndefined()
  })
})

describe('without keepMemory, and for a chat', () => {
  it('keepMemory false: the 210 append only, no server, no tool names, settings untouched', async () => {
    const { work, op, h } = setup({ keepMemory: false, homeKind: 'existing' })
    const s = await h.manager.start({ profileId: 'p1', projectPath: work, firstMessage: 'hi' })
    const options = h.runs[0]!.options
    expect(options.systemPrompt).toEqual({ type: 'preset', preset: 'claude_code', append: operatorAppend(op) })
    expect(options.mcpServers?.[MEMORY_SERVER]).toBeUndefined()
    expect(options.allowedTools ?? []).not.toContain(`mcp__${MEMORY_SERVER}__save_note`)
    expect(JSON.stringify(h.runFile(s.id, 'settings.json') ?? {})).not.toContain('autoMemoryEnabled')
  })

  it('a record without keepMemory reads as true for a dozer operator and false for an existing one', () => {
    const base = { homeKind: 'dozer' as const }
    expect(keepsMemory({ ...base })).toBe(true)
    expect(keepsMemory({ homeKind: 'existing' })).toBe(false)
    expect(keepsMemory({ homeKind: 'existing', keepMemory: true })).toBe(true)
    expect(keepsMemory({ homeKind: 'dozer', keepMemory: false })).toBe(false)
  })

  it('a chat gets neither the memory text nor the server', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-memory-chat-')))
    const chat = join(root, 'chat-cwd')
    mkdirSync(chat)
    const { op } = setup()
    const memoryDir = join(root, 'memory')
    const port = createOperatorMemoryPort({ operators: () => [op], memoryDirOf: () => memoryDir, now: NOW, onChanged: () => undefined })
    const h = createHarness([makeProfile()], [makeAccount()], { chatFolder: () => chat, operatorOf: () => op, operatorMemory: port })
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const options = h.runs[0]!.options
    expect(JSON.stringify(options.systemPrompt)).not.toContain('Your memory')
    expect(options.mcpServers?.[MEMORY_SERVER]).toBeUndefined()
  })
})
