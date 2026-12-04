import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readAssistantAccount, writeAssistantAccount } from '../src/main/assistant/store'

// Slice 152c (C5): <CLAUNES_HOME>/assistant.json holds the account of the Assistant.
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-assistant-store-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('the Assistant account file', () => {
  it('a missing file reads as no account', () => {
    expect(readAssistantAccount(join(dir, 'assistant.json'))).toBeNull()
  })

  it('writes, then reads', () => {
    const file = join(dir, 'sub', 'assistant.json')
    writeAssistantAccount(file, 'acc-1')
    expect(readAssistantAccount(file)).toBe('acc-1')
    writeAssistantAccount(file, 'acc-2')
    expect(readAssistantAccount(file)).toBe('acc-2')
  })

  it('a corrupt or foreign file reads as no account', () => {
    const file = join(dir, 'assistant.json')
    writeFileSync(file, '{not json')
    expect(readAssistantAccount(file)).toBeNull()
    writeFileSync(file, JSON.stringify({ accountId: 5 }))
    expect(readAssistantAccount(file)).toBeNull()
    writeFileSync(file, 'null')
    expect(readAssistantAccount(file)).toBeNull()
  })
})
