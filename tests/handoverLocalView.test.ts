import { describe, expect, it } from 'vitest'
import { dialogTexts, targetWarning } from '../src/renderer/src/handover/model'
import type { LocalEndpoint } from '../src/shared/contracts'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 186e, B8.12: the warning of the dialog for the chosen target.
const LOCAL: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'tok', contextWindow: 65536 }
const claude = makeAccount({ id: 'a1', label: 'Alpha' })
const claude2 = makeAccount({ id: 'b1', label: 'Beta' })
const local = makeAccount({ id: 'l1', label: 'Local one', provider: 'local', local: LOCAL })
const local2 = makeAccount({ id: 'l2', label: 'Local two', provider: 'local', local: { ...LOCAL, contextWindow: 1000000 } })
const TODAY = dialogTexts(false, false).warning
const ANTHROPIC = 'The whole conversation goes to Anthropic with your first message there.'

describe('targetWarning (B8.12)', () => {
  it('a local target: the literal text with the context window, for a session', () => {
    expect(targetWarning(claude, local, false, TODAY)).toEqual(['Local one runs a local model with a context window of 65,536 tokens. A long conversation may not fit. This session stays as it is.'])
  })

  it('a local target: the same for a chat, saying chat', () => {
    expect(targetWarning(claude, local, true, TODAY)).toEqual(['Local one runs a local model with a context window of 65,536 tokens. A long conversation may not fit. This chat stays as it is.'])
  })

  it('local to local says the same and formats a larger window with commas', () => {
    expect(targetWarning(local, local2, false, TODAY)).toEqual(['Local two runs a local model with a context window of 1,000,000 tokens. A long conversation may not fit. This session stays as it is.'])
  })

  it('local to Claude: two lines, today and the one about Anthropic', () => {
    expect(targetWarning(local, claude, false, TODAY)).toEqual([TODAY, ANTHROPIC])
    expect(targetWarning(local, claude, true, TODAY)).toEqual([TODAY, ANTHROPIC])
  })

  it('Claude to Claude: one line, today\'s text', () => {
    expect(targetWarning(claude, claude2, false, TODAY)).toEqual([TODAY])
    expect(targetWarning(claude, claude2, true, TODAY)).toEqual([TODAY])
  })

  it('no target chosen yet: today\'s text', () => {
    expect(targetWarning(claude, undefined, false, TODAY)).toEqual([TODAY])
    expect(targetWarning(local, undefined, true, TODAY)).toEqual([TODAY])
  })
})
