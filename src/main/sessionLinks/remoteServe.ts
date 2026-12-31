import type { TargetDeps } from '../assistant/targets'
import type { SessionManager } from '../sessions/manager'

/**
 * Slice 258b (B4): what this computer answers to the link calls of another one. `from` is the caller's name here, taken from the connection,
 * never from the payload; the payload is another computer's and is read field by field.
 */
export function createRemoteServe(deps: { manager(): SessionManager; targets(): TargetDeps | undefined }): (from: string, method: string, payload: unknown) => Promise<unknown> {
  return async (from, method, payload) => {
    const input = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<string, unknown>
    const text = (key: string): string => (typeof input[key] === 'string' ? (input[key] as string) : '')
    switch (method) {
      case 'list':
        return deps.manager().listSessionsForRemote()
      case 'peek':
        return deps.manager().peekForRemote(text('id'))
      case 'send':
        return deps.manager().receiveFromRemote(from, { id: text('id'), senderId: text('senderId'), senderTitle: text('senderTitle'), message: text('message') })
      default:
        // `notices` too until 258c: an answer without `taken`, so the other computer keeps them.
        return { text: 'Not available yet.', isError: true }
    }
  }
}
