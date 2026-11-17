import type { SessionSummary } from '../../../shared/contracts'
import type { CopilotRunMode } from './modes'

/**
 * Slice 74b, B11.1 (decision 337, P4): a plain chat on a Copilot account runs in the shared chat folder (the manager's `projectPath` for a
 * chat) in run mode `chat` (reads in the folder and web addresses allowed, writes and commands denied with a note), with model and effort as a
 * session has them and no mode picker. A session runs in its own mode, `ask` when it has none.
 */
export function copilotRunMode(summary: Pick<SessionSummary, 'copilotMode'>, chat: boolean): CopilotRunMode {
  return chat ? 'chat' : (summary.copilotMode ?? 'ask')
}
