import type { SessionId } from '../../../../../shared/contracts'
import type { NeedsItem } from '../needs/radar'

/** Slice 176 B6: the buttons a held session offers on a train or a card. */
export type HeldButton = 'Allow' | 'Deny' | 'Review' | 'Answer' | 'Hand over…' | 'Open chat'

/**
 * P1: Allow only when the whole command shows there (main sent it and it fits on the line); otherwise Review opens the chat panel. Deny always.
 * A question is answered in the chat (Answer), out of usage is handed over, an error opens the chat (P4).
 */
export function heldButtons(item: Pick<NeedsItem, 'kind'>, whole: string | null, fits: boolean): HeldButton[] {
  switch (item.kind) {
    case 'Permission':
      return whole !== null && fits ? ['Allow', 'Deny'] : ['Review', 'Deny']
    case 'Question':
      return ['Answer']
    case 'Out of usage':
      return ['Hand over…']
    case 'Error':
      return ['Open chat']
  }
}

/** A command fits a line when it has no line break and the measured text is at most `width` wide. */
export function fitsLine(text: string, width: number, measure: (s: string) => number): boolean {
  return !/[\r\n]/.test(text) && measure(text) <= width
}

/** Allow and Deny are disabled while an answer is on its way, and without a request to answer. */
export function heldDisabled(item: Pick<NeedsItem, 'id' | 'requestId'>, button: HeldButton, busy: ReadonlySet<SessionId>): boolean {
  return (button === 'Allow' || button === 'Deny') && (item.requestId === null || busy.has(item.id))
}

const stripIpc = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

export interface HeldDeps {
  answer(sessionId: SessionId, requestId: string, answer: { kind: 'allow_once' | 'deny' }): Promise<unknown>
  /** Opens the chat panel of the session. */
  onOpen(id: SessionId): void
  /** Opens the handover dialog of the session. */
  handOver(id: SessionId): void
}

/**
 * What a button does. Allow sends `allow_once` and Deny `deny` for the item's own request; the others hand the session to the screen.
 * Resolves with the error text to show (`Could not answer: <text>`) or null.
 */
export async function performHeld(item: Pick<NeedsItem, 'id' | 'requestId'>, button: HeldButton, deps: HeldDeps): Promise<string | null> {
  if (button === 'Allow' || button === 'Deny') {
    if (item.requestId === null) return null
    try {
      await deps.answer(item.id, item.requestId, { kind: button === 'Allow' ? 'allow_once' : 'deny' })
      return null
    } catch (e) {
      return `Could not answer: ${stripIpc(e)}`
    }
  }
  if (button === 'Hand over…') deps.handOver(item.id)
  else deps.onOpen(item.id)
  return null
}
