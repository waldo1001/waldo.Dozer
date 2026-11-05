import { useEffect, useState } from 'react'
import type { Account, ChatEvent, PermissionAnswer, Profile, SessionSummary } from '../../../shared/contracts'
import { ChatPane } from '../chat/ChatPane'
import { useAccountUsage } from '../chat/useAccountUsage'
import { visibleUsage } from '../chat/usageBand'
import { ModelPicker } from '../chat/pickers/ModelPicker'
import { ModePicker } from '../chat/pickers/ModePicker'
import { useModels } from '../chat/pickers/useModels'
import { HandoverDialog } from '../handover/HandoverDialog'
import { bannerText, handoverButtonState, successorOf } from '../handover/model'
import { api } from '../lib/api'
import { accountOfSummary } from '../accounts/labels'
import { useOverview } from './OverviewProvider'
import { projectName, statusBadge } from './sessionTree'

export interface SessionViewProps {
  summary: SessionSummary
  profile: Profile | undefined
  /** The account the session runs under (decision 62), shown next to the profile. */
  account: Account | undefined
}

const DONE_FROM: ReadonlySet<SessionSummary['status']> = new Set(['idle', 'error', 'interrupted'])

/** Chat feed of one session: the log from `sessions.events` plus live `session:event`s (slice 08, behaviours 2 and 4). */
export function SessionView({ summary, profile, account }: SessionViewProps): React.JSX.Element {
  const id = summary.id
  const [events, setEvents] = useState<ChatEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [handoverOpen, setHandoverOpen] = useState(false)
  const { summaries, profiles, accounts, authByAccount, spaces, selectSession } = useOverview()
  // Slice 12: the SDK's own model list shows up after the first turn, so reload it when the turn count changes.
  const models = useModels(summary.profileId, summary.turns)
  // Slice 27: the account's plan limits, shown only while this session's own process runs.
  const usage = visibleUsage(useAccountUsage(summary.accountId ?? null), id)

  useEffect(() => {
    // Events that reach the renderer before the snapshot's answer were emitted before the snapshot was taken (one ordered
    // pipe), so they are already inside it. Everything after is appended.
    let ready = false
    setEvents([])
    const off = api.on('session:event', ({ sessionId, event }) => {
      if (sessionId === id && ready) setEvents((current) => [...current, event])
    })
    void api.sessions.events(id).then((snapshot) => {
      setEvents(snapshot)
      ready = true
    })
    return off
  }, [id])

  // Behaviour 2: opening marks read and reports the session as viewed; a background window views nothing (decision 23).
  useEffect(() => {
    const view = (): void => void api.sessions.setViewed(document.hasFocus() ? id : null)
    void api.sessions.markRead(id)
    view()
    window.addEventListener('focus', view)
    window.addEventListener('blur', view)
    return () => {
      window.removeEventListener('focus', view)
      window.removeEventListener('blur', view)
      void api.sessions.setViewed(null)
    }
  }, [id])
  useEffect(() => {
    if (summary.unread) void api.sessions.markRead(id)
  }, [id, summary.unread])

  const report = (e: unknown): void => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
  const canDone = DONE_FROM.has(summary.status)
  const emptySession = summary.started === false // decision 76: created empty, nothing sent yet
  // Decision 90 (slice 22b): continue on another account; links both ways; the banner while out of usage.
  const handover = handoverButtonState(summary)
  const showHandover = summary.origin === 'claunes'
  const origin = summary.continuedFromId ? summaries.find((s) => s.id === summary.continuedFromId) : undefined
  const successor = successorOf(summaries, id)
  const successorAccount = successor ? accountOfSummary(successor, profiles, accounts) : undefined
  const spacePin = spaces.find((sp) => sp.path === summary.projectPath)?.defaultProfileId ?? null

  return (
    <div className="session-view">
      <header className="sv-header">
        <span className="tr-dot" style={{ background: profile?.color ?? '#8a8780' }} aria-hidden />
        <div className="sv-heading">
          <div className="sv-title">
            {statusBadge(summary.status)} {summary.title || 'Untitled'}
          </div>
          <div className="sv-sub">
            <span className="sv-chip" title="Profile">
              {profile?.name ?? 'Unknown profile'}
            </span>{' '}
            · <span title="Account">{account?.label ?? 'Unknown account'}</span> · <span title={summary.projectPath}>{projectName(summary.projectPath)}</span>
            {summary.continuedFromId && (
              <>
                {' '}
                · Continued from{' '}
                <button className="sv-link" onClick={() => selectSession(summary.continuedFromId as string)}>
                  “{origin?.title ?? 'Unknown session'}”
                </button>
              </>
            )}
            {successor && (
              <>
                {' '}
                ·{' '}
                <button className="sv-link" onClick={() => selectSession(successor.id)}>
                  Continued on {successorAccount?.label ?? 'another account'} →
                </button>
              </>
            )}
          </div>
          <div className="sv-pickers">
            {summary.permissionMode === 'plan' && <span className="plan-chip">Plan</span>}
            <ModelPicker list={models} value={summary.model} onChange={(model) => void api.sessions.setModel(id, model).catch(report)} />
            <ModePicker mode={summary.permissionMode} onChange={(mode) => void api.sessions.setPermissionMode(id, mode).catch(report)} />
          </div>
        </div>
        {showHandover && (
          <button className="ov-button" disabled={!handover.enabled} title={handover.title} onClick={() => setHandoverOpen(true)}>
            Continue on another account…
          </button>
        )}
        <button className="ov-button" disabled={!canDone} title={canDone ? 'Hide from the list; it stays in the archive' : 'Only a session that is not working can be marked done'} onClick={() => void api.sessions.markDone(id).catch(report)}>
          Done
        </button>
      </header>
      {summary.usageLimit && summary.status !== 'done' && (
        <div className="ho-banner" role="status">
          <span>{bannerText(summary.usageLimit, account?.label ?? 'Unknown account', new Date())}</span>
          <button className="ov-button" disabled={!handover.enabled} title={handover.title} onClick={() => setHandoverOpen(true)}>
            Continue on another account…
          </button>
        </div>
      )}
      {error && (
        <div className="sv-error" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      <div className="sv-chat">
        <ChatPane
          key={id}
          events={events}
          composerPlaceholder={emptySession ? 'What should Claude do?' : undefined}
          autoFocusComposer={emptySession}
          usage={usage}
          onSend={(text, attachments) => void api.sessions.send(id, text, attachments).catch(report)}
          onAnswer={(requestId, answer: PermissionAnswer) => void api.sessions.answer(id, requestId, answer).catch(report)}
          onStop={() => void api.sessions.stop(id).catch(report)}
        />
      </div>
      {handoverOpen && (
        <HandoverDialog
          summary={summary}
          profiles={profiles}
          accounts={accounts}
          authByAccount={authByAccount}
          spacePin={spacePin}
          onContinued={(next) => {
            setHandoverOpen(false)
            selectSession(next.id)
          }}
          onClose={() => setHandoverOpen(false)}
        />
      )}
    </div>
  )
}
