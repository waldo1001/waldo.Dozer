import type { SessionSummary } from '../../shared/contracts'

/** What `startOperatorConversationOnHost` needs; the `remote` IPC group wires the start dialog's methods in (slice 135). */
export interface StartOperatorDeps {
  /** True while the window shows another Mac (then every `operators` call already goes there). */
  showsHost(): boolean
  open(hostId: string): Promise<void>
  call(hostId: string, channel: string, args: unknown[]): Promise<unknown>
  end(): void
}

/**
 * Slice 215 (B4): `remote.startOperatorConversation`. Validates the arguments, holds the full connection of the start dialog to that Mac,
 * runs `operators:startConversation` there and always lets go of the hold. Resolves with the host's summary; rejects with the host's text.
 */
export async function startOperatorConversationOnHost(deps: StartOperatorDeps, hostId: unknown, operatorId: unknown, request: unknown): Promise<SessionSummary> {
  if (typeof hostId !== 'string' || hostId === '') throw new Error('Unknown host.')
  if (typeof operatorId !== 'string' || operatorId === '') throw new Error('Unknown operator.')
  if (request !== undefined && request !== null && (typeof request !== 'object' || Array.isArray(request) || ((request as { firstMessage?: unknown }).firstMessage !== undefined && typeof (request as { firstMessage?: unknown }).firstMessage !== 'string'))) {
    throw new Error('Unknown request.')
  }
  if (deps.showsHost()) throw new Error('Switch back to this Mac first.')
  const firstMessage = (request as { firstMessage?: string } | null | undefined)?.firstMessage
  try {
    await deps.open(hostId)
    return (await deps.call(hostId, 'operators:startConversation', [operatorId, firstMessage === undefined ? {} : { firstMessage }])) as SessionSummary
  } finally {
    deps.end()
  }
}
