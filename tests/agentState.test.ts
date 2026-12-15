import { describe, expect, it } from 'vitest'
import { agentState, stateNote } from '../src/renderer/src/brain/lenses/agentState'
import type { BrainNeuron } from '../src/renderer/src/brain/model'

// Slice 176 B6: the eight states of an agent, in the order the spec gives them, and the note under a name.
const NOW = Date.parse('2026-12-15T12:00:00.000Z')
const neuron = (over: Partial<BrainNeuron> = {}): BrainNeuron => ({
  id: 's1', title: 'A session', runtime: 'claude', accountId: 'a1', accountLabel: 'Test-a1', look: 'idle', needsMe: false, unread: false, tasks: 0, tokens: null, r: 9, parentId: null, doneAt: null,
  kind: 'Last output', text: '', requestId: null, stateWords: 'idle', aria: 'A session', whole: null, quietSince: null, ...over
})

describe('agentState', () => {
  it('one case per state', () => {
    expect(agentState(neuron({ look: 'done' }))).toBe('done')
    expect(agentState(neuron({ look: 'waiting', kind: 'Out of usage', needsMe: true }))).toBe('limit')
    expect(agentState(neuron({ look: 'waiting', kind: 'Pending permission', needsMe: true }))).toBe('waiting')
    expect(agentState(neuron({ look: 'waiting', kind: 'Question', needsMe: true }))).toBe('waiting')
    expect(agentState(neuron({ look: 'error', needsMe: true }))).toBe('error')
    expect(agentState(neuron({ look: 'interrupted' }))).toBe('stopped')
    expect(agentState(neuron({ look: 'working', quietSince: NOW - 700_000 }))).toBe('quiet')
    expect(agentState(neuron({ look: 'working' }))).toBe('working')
    expect(agentState(neuron({ look: 'idle' }))).toBe('idle')
  })
  it('limit wins over waiting', () => {
    expect(agentState(neuron({ look: 'waiting', kind: 'Out of usage' }))).toBe('limit')
  })
  it('done wins over everything, also a stale quiet mark', () => {
    expect(agentState(neuron({ look: 'done', quietSince: NOW - 700_000 }))).toBe('done')
  })
  it('quiet needs no running task: a working session with tasks is working', () => {
    expect(agentState(neuron({ look: 'working', tasks: 2, quietSince: NOW - 700_000 }))).toBe('working')
  })
  it('a quiet mark on a session that is not working does not make it quiet', () => {
    expect(agentState(neuron({ look: 'idle', quietSince: NOW - 700_000 }))).toBe('idle')
    expect(agentState(neuron({ look: 'waiting', kind: 'Pending permission', quietSince: NOW - 700_000 }))).toBe('waiting')
  })
})

describe('stateNote', () => {
  it('working: the short token count', () => {
    expect(stateNote(neuron({ look: 'working', tokens: 412_300 }), NOW)).toBe('412k')
    expect(stateNote(neuron({ look: 'working', tokens: null }), NOW)).toBe('n/a')
  })
  it('quiet: the whole minutes', () => {
    expect(stateNote(neuron({ look: 'working', quietSince: NOW - 14 * 60_000 - 59_000 }), NOW)).toBe('14m')
    expect(stateNote(neuron({ look: 'working', quietSince: NOW - 10 * 60_000 }), NOW)).toBe('10m')
  })
  it('idle, done and stopped say the word', () => {
    expect(stateNote(neuron({ look: 'idle' }), NOW)).toBe('idle')
    expect(stateNote(neuron({ look: 'done' }), NOW)).toBe('done')
    expect(stateNote(neuron({ look: 'interrupted' }), NOW)).toBe('stopped')
  })
})
