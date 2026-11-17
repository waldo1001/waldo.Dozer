import type { CopilotMode } from '../../../shared/contracts'

/** Slice 74a (B3.1): what a Copilot turn runs as: one of the four modes of a session, or `chat` (a plain chat has no mode). */
export type CopilotRunMode = CopilotMode | 'chat'

/** B3.1: the `agentMode` of `session.send` for a mode. */
export function agentModeFor(mode: CopilotRunMode): 'interactive' | 'plan' | 'autopilot' {
  switch (mode) {
    case 'plan':
      return 'plan'
    case 'autopilot':
      return 'autopilot'
    default:
      return 'interactive' // ask, acceptEdits and chat
  }
}
