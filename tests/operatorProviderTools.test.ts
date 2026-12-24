import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryStore } from '../src/main/operators/memory/store'
import { memoryServer } from '../src/main/operators/memory/tools'
import { createOperatorProviders } from '../src/main/operators/providers/port'
import { operatorCalls, operatorToolTable } from '../src/main/operators/providers/tools'
import { reachServer } from '../src/main/operators/reach/server'
import { MEMORY_TOOLS } from '../src/shared/operatorMemory'
import { OPERATOR_TOOL_NAMES } from '../src/shared/operatorReach'
import { NOW } from './reachHelpers'
import { makeProviderWorld, type ProviderWorld } from './operatorProviderWorld'

// Slice 214a (B4.1, B4.2, B4.5, B5.2, P3, P11): the twenty tools as a table, and the calls that reach the handlers of the Claude servers.

let pw: ProviderWorld
afterEach(() => pw?.w.close())

interface Registered {
  description: string
  inputSchema: { shape: Record<string, { isOptional(): boolean }> }
}
/** What a Claude server registered, read from the instance of its config. */
const registered = (config: unknown): Record<string, Registered> => (config as { instance: { _registeredTools: Record<string, Registered> } }).instance._registeredTools

const required = (shape: Record<string, { isOptional(): boolean }>): string[] =>
  Object.entries(shape)
    .filter(([, field]) => !field.isOptional())
    .map(([name]) => name)
    .sort()

describe('operatorToolTable (B4.1)', () => {
  it('has the names of MEMORY_TOOLS followed by the bare names of OPERATOR_TOOLS', () => {
    expect(operatorToolTable.map((row) => row.name)).toEqual([...MEMORY_TOOLS, ...OPERATOR_TOOL_NAMES])
    expect(operatorToolTable.filter((row) => row.server === 'memory')).toHaveLength(9)
    expect(operatorToolTable.filter((row) => row.server === 'operator')).toHaveLength(11)
  })

  it('every row is an object schema that takes no other key', () => {
    for (const row of operatorToolTable) {
      expect(row.inputSchema, row.name).toMatchObject({ type: 'object', additionalProperties: false })
      expect(row.description, row.name).not.toBe('')
    }
  })

  it('every row has the description, the keys and the required keys of the tool of the Claude server', async () => {
    pw = await makeProviderWorld()
    const memory = registered(memoryServer(createMemoryStore(pw.memoryDir, () => NOW), () => undefined))
    const reach = registered(reachServer(pw.w.actions, 'conv1'))
    for (const row of operatorToolTable) {
      const claude = (row.server === 'memory' ? memory : reach)[row.name]
      expect(claude, row.name).toBeDefined()
      const schema = row.inputSchema as { properties: Record<string, unknown>; required?: string[] }
      expect([...(schema.required ?? [])].sort(), `${row.name} required`).toEqual(required(claude!.inputSchema.shape))
      expect(Object.keys(schema.properties).sort(), `${row.name} keys`).toEqual(Object.keys(claude!.inputSchema.shape).sort())
      expect(row.description, `${row.name} description`).toBe(claude!.description)
    }
  })
})

describe('operatorCalls (B4.2)', () => {
  it('for an operator without keepMemory has the 11 operator tools; with it 20; for a plain space nothing', async () => {
    pw = await makeProviderWorld({ keepMemory: false })
    const { w, deps } = pw
    const plain = operatorCalls(deps, 'conv1', w.work, 'codex')
    expect(plain?.specs).toHaveLength(11)
    expect(plain?.names).toEqual(OPERATOR_TOOL_NAMES)
    w.store.patch('op1', { keepMemory: true })
    const kept = operatorCalls(deps, 'conv1', w.work, 'codex')
    expect(kept?.specs).toHaveLength(20)
    expect(kept?.names).toEqual([...MEMORY_TOOLS, ...OPERATOR_TOOL_NAMES])
    expect(kept?.specs.map((s) => s.type)).toEqual(Array(20).fill('function'))
    expect(operatorCalls(deps, 'conv1', w.alpha, 'codex')).toBeUndefined()
  })

  it('call(save_note) writes the note and answers Saved A (a.md).; the Memory tab hears about it', async () => {
    pw = await makeProviderWorld()
    const calls = operatorCalls(pw.deps, 'conv1', pw.w.work, 'copilot')!
    expect(await calls.call('save_note', { title: 'A', text: 'b' })).toEqual({ text: 'Saved A (a.md).', isError: false })
    expect(readFileSync(join(pw.memoryDir, 'notes', 'a.md'), 'utf8')).toContain('b')
    expect(pw.memoryChanged).toHaveBeenCalledWith('op1')
  })

  it('call of a tool that is not there answers an error', async () => {
    pw = await makeProviderWorld()
    const calls = operatorCalls(pw.deps, 'conv1', pw.w.work, 'codex')!
    expect(await calls.call('nope', {})).toEqual({ text: 'Dozer has no tool nope.', isError: true })
  })

  it('a memory tool of an operator without keepMemory is not there either', async () => {
    pw = await makeProviderWorld({ keepMemory: false })
    const calls = operatorCalls(pw.deps, 'conv1', pw.w.work, 'codex')!
    expect(await calls.call('save_note', { title: 'A', text: 'b' })).toEqual({ text: 'Dozer has no tool save_note.', isError: true })
    expect(existsSync(join(pw.memoryDir, 'notes'))).toBe(false)
  })

  it('call of an operator tool runs the handler of the reach server', async () => {
    pw = await makeProviderWorld()
    const calls = operatorCalls(pw.deps, 'conv1', pw.w.work, 'codex')!
    expect(await calls.call('rename_operator', { name: 'Tanker' })).toEqual({ text: 'You are now called Tanker.', isError: false })
    expect((await calls.call('get_operator', {})).text).toContain('Name: Tanker')
  })
})

describe('the inbox on Codex (B4.5)', () => {
  it('a file that is not text answers that it cannot be read here; on Copilot the path sentence stays', async () => {
    pw = await makeProviderWorld()
    const store = createMemoryStore(pw.memoryDir, () => NOW)
    expect(store.addInboxFile('pic.bin', new Uint8Array([0, 1, 2]))).toMatchObject({ ok: true })
    expect(store.addInboxText('hello there')).toMatchObject({ ok: true })
    const codex = operatorCalls(pw.deps, 'conv1', pw.w.work, 'codex')!
    expect(await codex.call('read_inbox_item', { name: 'pic.bin' })).toEqual({ text: 'pic.bin is not text and cannot be read here.', isError: false })
    const copilot = operatorCalls(pw.deps, 'conv1', pw.w.work, 'copilot')!
    expect((await copilot.call('read_inbox_item', { name: 'pic.bin' })).text).toContain('Open it with your Read tool at ')
    const text = store.inbox().find((item) => item.name !== 'pic.bin')!.name
    expect((await codex.call('read_inbox_item', { name: text })).text).toBe('hello there')
  })
})

describe('schedule_prompt on these providers (B5.2)', () => {
  it('its description names the modes of the provider', async () => {
    pw = await makeProviderWorld()
    const text = (provider: 'codex' | 'copilot'): string => operatorCalls(pw.deps, 'conv1', pw.w.work, provider)!.specs.find((s) => s.name === 'schedule_prompt')!.description
    expect(text('codex')).toContain('Mode (workspace, readOnly)')
    expect(text('copilot')).toContain('Mode (ask, acceptEdits, autopilot)')
    expect(text('codex')).toContain("In one of your spaces the mode is one of that space's Claude modes (default, acceptEdits, auto, dontAsk).")
  })

  it('without a space, on a Codex operator, stores the provider mode and the default one beside it; a bad mode names the list', async () => {
    pw = await makeProviderWorld()
    await pw.moveTo('px')
    const calls = operatorCalls(pw.deps, 'conv1', pw.w.work, 'codex')!
    expect(await calls.call('schedule_prompt', { name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *', mode: 'plan' })).toEqual({ text: 'The mode must be one of workspace, readOnly.', isError: true })
    const answered = await calls.call('schedule_prompt', { name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *' })
    expect(answered.isError).toBe(false)
    const stored = pw.w.schedules.list()
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatchObject({ name: 'Daily', permissionMode: 'default', providerMode: 'workspace', operatorId: 'op1', profileId: 'px', projectPath: pw.w.work })
    expect(pw.w.asked[0]).toMatchObject({ toolName: 'mcp__dozer-operator__schedule_prompt', input: { mode: 'workspace', profile: 'Test-On-Codex' } })
  })

  it('on a Claude operator nothing changes: the mode of Claude, no provider mode', async () => {
    pw = await makeProviderWorld()
    const calls = operatorCalls(pw.deps, 'conv1', pw.w.work)!
    expect((await calls.call('schedule_prompt', { name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *', mode: 'acceptEdits' })).isError).toBe(false)
    expect(pw.w.schedules.list()[0]).toMatchObject({ permissionMode: 'acceptEdits' })
    expect(pw.w.schedules.list()[0]!.providerMode ?? null).toBeNull()
  })
})

describe('createOperatorProviders (the port of the session manager)', () => {
  it('answers textFor, callsFor, memoryDir and nameOf for the folder of an operator, and nothing elsewhere', async () => {
    pw = await makeProviderWorld()
    const port = createOperatorProviders(pw.deps)
    expect(port.nameOf(pw.w.work)).toBe('Tank')
    expect(port.nameOf(pw.w.alpha)).toBeUndefined()
    expect(port.memoryDir(pw.w.work)).toBe(pw.memoryDir)
    expect(port.memoryDir(pw.w.alpha)).toBeUndefined()
    expect(port.textFor(pw.w.work, 'codex')).toContain('You are Tank')
    expect(port.textFor(pw.w.alpha, 'codex')).toBeUndefined()
    expect(port.callsFor('conv1', pw.w.work, 'codex')?.specs).toHaveLength(20)
    expect(port.callsFor('conv1', pw.w.alpha, 'codex')).toBeUndefined()
  })

  it('an operator without memory has no memory folder to read', async () => {
    pw = await makeProviderWorld({ keepMemory: false })
    expect(createOperatorProviders(pw.deps).memoryDir(pw.w.work)).toBeUndefined()
  })
})
