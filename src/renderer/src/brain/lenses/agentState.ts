import type { BrainNeuron } from '../model'
import { shortTokens } from './format'

/** Slice 176 B6: the eight states of an agent on the Lines and Planets pictures. */
export type AgentState = 'working' | 'quiet' | 'waiting' | 'error' | 'limit' | 'idle' | 'stopped' | 'done'

/**
 * In this order: done; out of usage (it also reads as waiting, and wins); waiting; error; stopped (P3: an interrupted session looks idle
 * and does not need you); quiet (working, no running task, nothing done for 10 minutes, P2); working; idle.
 */
export function agentState(n: BrainNeuron): AgentState {
  if (n.look === 'done') return 'done'
  if (n.kind === 'Out of usage') return 'limit'
  if (n.look === 'waiting') return 'waiting'
  if (n.look === 'error') return 'error'
  if (n.look === 'interrupted') return 'stopped'
  if (n.look === 'working') return n.tasks === 0 && n.quietSince !== null ? 'quiet' : 'working'
  return 'idle'
}

/** The small text next to a name: tokens while working, the whole quiet minutes (`14m`), else the word of the state. */
export function stateNote(n: BrainNeuron, now: number): string {
  const state = agentState(n)
  switch (state) {
    case 'working':
      return shortTokens(n.tokens)
    case 'quiet':
      return `${Math.max(0, Math.floor((now - n.quietSince!) / 60_000))}m`
    case 'limit':
      return 'out of usage'
    default:
      return state
  }
}
