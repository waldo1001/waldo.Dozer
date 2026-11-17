import type { ChatEvent, PermissionAnswer, PermissionRequest, SessionSummary } from '../../../shared/contracts'
import type { SessionEvent } from '../../../shared/sessionState'

/**
 * Slice 74a, B2: what a Copilot runner may ask of its session. The manager builds one per Copilot session; the runner never touches the
 * live session or the repository itself. The same shape as `CodexHost`, with the Copilot fields in `update`.
 */
export interface CopilotHost {
  /** The live summary (read only; the runner changes it through `update` and `apply`). */
  summary(): SessionSummary
  /** `manager.append`. */
  append(event: ChatEvent): void
  /** `manager.onTurnResult`: the end of a turn, success or failure. */
  turnResult(event: Extract<ChatEvent, { type: 'turn_result' }>): void
  /** `manager.apply`, then publish. An event the state table does not allow from the current status is ignored. */
  apply(event: SessionEvent): void
  notice(level: 'info' | 'warn' | 'error', text: string): void
  /** The summary fields the runner owns, then publish. */
  update(changes: Partial<Pick<SessionSummary, 'copilotSessionId' | 'model' | 'effort' | 'copilotMode' | 'usageLimit'>>): void
  /** The card path of the broker: resolves with what the user answered. */
  requestPermission(request: Omit<PermissionRequest, 'id' | 'sessionId' | 'createdAt'>): Promise<PermissionAnswer>
  /** `deps.onAuthFailure(profileId, sessionId)` (decision 654): triggers the account check. */
  authFailed(): void
  /** B7: a title from Copilot; applied only while the title still is the first message. */
  setTitle(title: string): void
}
