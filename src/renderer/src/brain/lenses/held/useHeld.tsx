import { useCallback, useMemo, useState } from 'react'
import type { SessionId, SessionSummary } from '../../../../../shared/contracts'
import { isChatPath } from '../../../../../shared/chat'
import { isCopilotAccount } from '../../../../../shared/provider'
import { accountOfSummary } from '../../../accounts/labels'
import { HandoverDialog } from '../../../handover/HandoverDialog'
import { api } from '../../../lib/api'
import type { LensProps } from '../lens'
import { toNeeds, type NeedsItem } from '../needs/radar'
import { useNeedsHistory } from '../needs/useNeedsHistory'
import { heldDisabled, performHeld, type HeldButton } from './held'

export interface Held {
  /** The sessions that need you, the oldest wait first. */
  items: NeedsItem[]
  /** The whole command of an item's request, when main said it is safe to show whole. */
  wholeOf(id: SessionId): string | null
  act(id: SessionId, button: HeldButton): void
  isDisabled(item: NeedsItem, button: HeldButton): boolean
  busy: ReadonlySet<SessionId>
  /** `Could not answer: <text>` per session after a failed answer; cleared by `clearError` or the next try. */
  errors: Record<SessionId, string>
  clearError(id: SessionId): void
  /** The handover dialog while one is open, else null; render it once. */
  dialog: React.ReactNode
}

/** Slice 176 B6: what the held-session buttons of the Lines and Planets pictures need, from the same items as the Needs me tab. */
export function useHeld(props: LensProps): Held {
  const { model, summaries, accounts, profiles, authByAccount, spaces, chatFolder, now, onOpen, onOpenSession } = props
  const changes = useNeedsHistory(now)
  const items = useMemo(() => toNeeds({ model, summaries, changes, now }), [model, summaries, changes, now])
  const [busy, setBusy] = useState<ReadonlySet<SessionId>>(new Set())
  const [errors, setErrors] = useState<Record<SessionId, string>>({})
  const [handover, setHandover] = useState<SessionSummary | null>(null)

  const wholeOf = useCallback((id: SessionId): string | null => model.neurons.find((n) => n.id === id)?.whole ?? null, [model])
  const clearError = useCallback((id: SessionId): void => setErrors((m) => (id in m ? Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)) : m)), [])
  const act = useCallback(
    (id: SessionId, button: HeldButton): void => {
      const item = items.find((i) => i.id === id)
      if (!item || heldDisabled(item, button, busy)) return
      const answering = button === 'Allow' || button === 'Deny'
      if (answering) {
        setBusy((b) => new Set(b).add(id))
        clearError(id)
      }
      void performHeld(item, button, {
        answer: (sessionId, requestId, answer) => api.sessions.answer(sessionId, requestId, answer),
        onOpen,
        handOver: (sid) => setHandover(summaries.find((s) => s.id === sid) ?? null)
      }).then((error) => {
        if (error !== null) setErrors((m) => ({ ...m, [id]: error }))
        if (answering)
          setBusy((b) => {
            const next = new Set(b)
            next.delete(id)
            return next
          })
      })
    },
    [items, busy, summaries, onOpen, clearError]
  )
  const isDisabled = useCallback((item: NeedsItem, button: HeldButton): boolean => heldDisabled(item, button, busy) || (button === 'Hand over…' && !summaries.some((s) => s.id === item.id)), [busy, summaries])

  const dialog = handover ? (
    <HandoverDialog
      summary={handover}
      profiles={profiles}
      accounts={accounts}
      authByAccount={authByAccount}
      spacePin={spaces.find((sp) => sp.path === handover.projectPath)?.defaultProfileId ?? null}
      chat={isChatPath(handover.projectPath, chatFolder)}
      copilot={isCopilotAccount(accountOfSummary(handover, profiles, accounts))}
      onContinued={(next) => {
        setHandover(null)
        onOpenSession(next.id)
      }}
      onClose={() => setHandover(null)}
    />
  ) : null

  return { items, wholeOf, act, isDisabled, busy, errors, clearError, dialog }
}
