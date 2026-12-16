import { describe, expect, it } from 'vitest'
import type { LocalModel } from '../src/shared/contracts'
import {
  CONTEXT_WINDOW_ERROR,
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_LOCAL_TOKEN,
  NO_TOOLS_TEXT,
  addButton,
  canAskServer,
  localChanges,
  modelRows,
  parseContextWindow,
  toggleChecked
} from '../src/renderer/src/accounts/localAdd'

// Slice 186c (B9.3, B9.4, P19, P22, P24): the model of the Local model part of the Add account sheet, as pure functions.
const models: LocalModel[] = [
  { name: 'test-tools:1b', tools: true },
  { name: 'test-plain:1b', tools: false },
  { name: 'test-more:3b', tools: true }
]

describe('the checklist of models (B9.3)', () => {
  it('a model without tool support is disabled with the literal text, never checked, and the others stay in server order', () => {
    const rows = modelRows(models, ['test-tools:1b', 'test-plain:1b'])
    expect(rows.map((r) => r.name)).toEqual(['test-tools:1b', 'test-plain:1b', 'test-more:3b'])
    expect(NO_TOOLS_TEXT).toBe('No tool support: Claude Code cannot use it.')
    expect(rows[1]).toMatchObject({ disabled: true, checked: false, note: 'No tool support: Claude Code cannot use it.' })
    expect(rows[0]).toMatchObject({ disabled: false, checked: true, note: null })
    expect(rows[2]).toMatchObject({ disabled: false, checked: false, note: null })
  })

  it('toggling checks and unchecks a model in server order and ignores one without tools or one the server does not list', () => {
    expect(toggleChecked(models, [], 'test-more:3b')).toEqual(['test-more:3b'])
    expect(toggleChecked(models, ['test-more:3b'], 'test-tools:1b')).toEqual(['test-tools:1b', 'test-more:3b'])
    expect(toggleChecked(models, ['test-tools:1b', 'test-more:3b'], 'test-tools:1b')).toEqual(['test-more:3b'])
    expect(toggleChecked(models, [], 'test-plain:1b')).toEqual([])
    expect(toggleChecked(models, [], 'unknown')).toEqual([])
  })
})

describe('the submit button (B9.4)', () => {
  it('reads Add 1 account and Add 2 accounts, and is disabled with none checked', () => {
    expect(addButton(2)).toEqual({ text: 'Add 2 accounts', disabled: false })
    expect(addButton(1)).toEqual({ text: 'Add 1 account', disabled: false })
    expect(addButton(0)).toEqual({ text: 'Add accounts', disabled: true })
  })
})

describe('the fields (B9.2, P6, P22, P24)', () => {
  it('starts with the token ollama and the context window 65536', () => {
    expect(DEFAULT_LOCAL_TOKEN).toBe('ollama')
    expect(DEFAULT_CONTEXT_WINDOW).toBe(65536)
  })

  it('the context window is an integer from 4096 to 2000000, else the store text', () => {
    expect(parseContextWindow('65536')).toBe(65536)
    expect(parseContextWindow(' 4096 ')).toBe(4096)
    expect(parseContextWindow('2000000')).toBe(2000000)
    expect(parseContextWindow('4095')).toBeNull()
    expect(parseContextWindow('2000001')).toBeNull()
    expect(parseContextWindow('65.5')).toBeNull()
    expect(parseContextWindow('')).toBeNull()
    expect(CONTEXT_WINDOW_ERROR).toBe('The context window must be between 4096 and 2000000 tokens.')
  })

  it('Get models needs an address and a token; the button waits while asking', () => {
    expect(canAskServer('http://127.0.0.1:11500', 'ollama')).toBe(true)
    expect(canAskServer('  ', 'ollama')).toBe(false)
    expect(canAskServer('http://127.0.0.1:11500', '')).toBe(false)
  })

  it('an edit sends only what changed (address, token, context window), the address trimmed', () => {
    const saved = { baseUrl: 'http://h:11434', model: 'm', token: 'ollama', contextWindow: 65536 }
    expect(localChanges(saved, { address: ' http://h:11434 ', token: 'ollama', contextWindow: '65536' })).toEqual({})
    expect(localChanges(saved, { address: 'http://other:11434', token: 'secret', contextWindow: '32768' })).toEqual({ baseUrl: 'http://other:11434', token: 'secret', contextWindow: 32768 })
    expect(localChanges(saved, { address: 'http://h:11434', token: 'ollama', contextWindow: '12' })).toBeNull()
  })
})
