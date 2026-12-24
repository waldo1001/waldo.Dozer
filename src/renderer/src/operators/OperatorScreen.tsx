import { useMemo, useState } from 'react'
import type { Account, Operator, Profile } from '../../../shared/contracts'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { SWATCHES } from '../profiles/validation'
import { friendlyError } from '../shell/errors'
import { useShell } from '../shell/ShellProvider'
import { changesOf, draftOf, openConversationCount, openConversationsText, operatorProfileLabel, operatorProfiles, isCodexProfile, problemWithIcon, problemWithInstructions, problemWithName, type OperatorDraft } from './model'
import { MemoryTab } from './memory/MemoryTab'
import { OperatorSchedulesTab } from './reach/OperatorSchedulesTab'
import { SpacesList } from './reach/SpacesList'
import { keepsMemory } from './memory/model'
import { useOperators } from './useOperators'
import './operators.css'

/** Slice 211b (B7.1): the two tabs of the screen. */
export type OperatorScreenTab = 'settings' | 'memory' | 'schedules'
const TABS: { id: OperatorScreenTab; label: string }[] = [
  { id: 'settings', label: 'Settings' },
  { id: 'memory', label: 'Memory' },
  { id: 'schedules', label: 'Schedules' }
]

export interface OperatorScreenViewProps {
  /** Undefined for an unknown id. */
  operator: Operator | undefined
  draft: OperatorDraft | null
  /** Every profile that is not deleted (slice 214b). */
  options: Profile[]
  /** The accounts, for the provider tag after each profile name and the Codex note. */
  accounts?: Account[]
  /** True when the operator's profile is gone: the select is empty and `Pick a profile.` shows. */
  profileMissing: boolean
  openCount: number
  dirty: boolean
  busy: boolean
  error: string | null
  confirming: boolean
  /** Why `New conversation` is not offered, if it is not. */
  startDisabledReason?: string | null
  /** Slice 211b: the tab shown; `settings` when absent. */
  tab?: OperatorScreenTab
  onTab?(tab: OperatorScreenTab): void
  /** Slice 211b (B7.2): the switch `Keep memory` acts at once; it is not part of the draft. */
  onKeepMemory?(on: boolean): void
  /** Slice 212b (B8.1): the block `Spaces` under Instructions; the container passes `SpacesList`. */
  spaces?: React.ReactNode
  /** Slice 212b (B8.2): the body of the tab `Schedules`; the container passes `OperatorSchedulesTab`. */
  schedules?: React.ReactNode
  onChange(patch: Partial<OperatorDraft>): void
  onSave(): void
  onNewConversation(): void
  onAskRemove(): void
  onConfirmRemove(): void
  onCancelRemove(): void
}

/** Slice 210b (B7): the operator's screen as a view of its props. An unknown or removed operator reads `This operator was removed.` (B7.5). */
export function OperatorScreenView({ operator, draft, options, accounts = [], profileMissing, openCount, dirty, busy, error, confirming, startDisabledReason = null, tab = 'settings', onTab, onKeepMemory, spaces, schedules, onChange, onSave, onNewConversation, onAskRemove, onConfirmRemove, onCancelRemove }: OperatorScreenViewProps): React.JSX.Element {
  if (operator === undefined || operator.removedAt !== null || draft === null) {
    return (
      <div className="screen op-screen">
        <p className="muted">This operator was removed.</p>
      </div>
    )
  }
  const blocked = openCount > 0
  const tabs = (
    <div className="op-tabs" role="tablist" aria-label="Operator">
      {TABS.map((t) => (
        <button key={t.id} type="button" role="tab" id={`op-tab-${t.id}`} aria-selected={t.id === tab} className={t.id === tab ? 'op-tab on' : 'op-tab'} onClick={() => onTab?.(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
  const head = (
    <div className="screen-head">
      <div className="screen-title">
        <h1>{operator.name}</h1>
      </div>
    </div>
  )
  if (tab === 'memory') {
    return (
      <div className="screen op-screen">
        {head}
        {tabs}
        <section className="card" aria-label="Memory">
          <MemoryTab operator={operator} />
        </section>
      </div>
    )
  }
  if (tab === 'schedules') {
    return (
      <div className="screen op-screen">
        {head}
        {tabs}
        <section className="card" aria-label="Schedules">
          {schedules}
        </section>
      </div>
    )
  }
  return (
    <div className="screen op-screen">
      {head}
      {tabs}
      <section className="card" aria-label="Operator">
        <form className="form" onSubmit={(e) => e.preventDefault()} noValidate>
          <label className="field">
            <span className="label">Name</span>
            <input value={draft.name} onChange={(e) => onChange({ name: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">Profile</span>
            <select value={draft.profileId} onChange={(e) => onChange({ profileId: e.target.value })}>
              {profileMissing && <option value="" disabled />}
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {operatorProfileLabel(p, accounts)}
                </option>
              ))}
            </select>
            {profileMissing && <span className="field-error">Pick a profile.</span>}
            {isCodexProfile(draft.profileId, options, accounts) && <span className="hint">On Codex a reopened conversation has no operator tools.</span>}
          </label>
          <label className="field">
            <span className="label">Icon</span>
            <input className="icon-input" value={draft.icon} onChange={(e) => onChange({ icon: e.target.value })} placeholder="A" />
          </label>
          <div className="field">
            <span className="label">Colour</span>
            <div className="swatches">
              <button type="button" className={draft.color === null ? 'button selected' : 'button'} aria-pressed={draft.color === null} onClick={() => onChange({ color: null })}>
                As the profile
              </button>
              {SWATCHES.map((color) => (
                <button type="button" key={color} className={draft.color?.toLowerCase() === color ? 'swatch selected' : 'swatch'} style={{ background: color }} onClick={() => onChange({ color })} aria-label={`Color ${color}`} aria-pressed={draft.color?.toLowerCase() === color} />
              ))}
            </div>
          </div>
          <label className="field">
            <span className="label">Instructions</span>
            <textarea rows={8} value={draft.instructions} onChange={(e) => onChange({ instructions: e.target.value })} />
            <span className="hint">New conversations use these instructions. A conversation that is already open keeps the ones it started with.</span>
          </label>
          {spaces}
          <label className="field op-switch">
            <input type="checkbox" checked={draft.showFiles} onChange={(e) => onChange({ showFiles: e.target.checked })} />
            <span>Show Files and Terminal</span>
          </label>
          <label className="field op-switch">
            <input type="checkbox" checked={keepsMemory(operator)} disabled={busy || operator.homeKind === 'dozer'} onChange={(e) => onKeepMemory?.(e.target.checked)} />
            <span>Keep memory</span>
          </label>
          <span className="hint block">{operator.homeKind === 'dozer' ? "Dozer keeps this operator's memory." : "Memory is kept by Dozer, not in the operator's folder."}</span>
          <dl className="facts">
            <dt>Folder</dt>
            <dd>{operator.homeKind === 'dozer' ? 'Files kept by Dozer' : operator.homePath}</dd>
          </dl>
          {error !== null ? <p className="form-error">{error}</p> : null}
          {confirming ? (
            <div className="sch-confirm">
              <span>{`Remove ${operator.name}? Its conversations and files are kept and its schedules are paused; you can bring it back in Settings.`}</span>
              <button type="button" className="button destructive" disabled={busy} onClick={onConfirmRemove}>
                Remove
              </button>
              <button type="button" className="button" onClick={onCancelRemove}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="form-actions left">
              <button type="button" className="button primary" disabled={!dirty || busy} onClick={onSave}>
                Save
              </button>
              <button type="button" className="button" title={startDisabledReason ?? undefined} disabled={busy || startDisabledReason !== null} onClick={onNewConversation}>
                New conversation
              </button>
              <button type="button" className="button destructive-outline" disabled={blocked || busy} onClick={onAskRemove}>
                Remove
              </button>
              {blocked && <span className="muted small">{openConversationsText(openCount)}</span>}
            </div>
          )}
        </form>
      </section>
    </div>
  )
}

/** Slice 210b (B7): the container: the draft, the calls and the route. */
export function OperatorScreen({ operatorId }: { operatorId: string }): React.JSX.Element {
  const { operators } = useOperators()
  const { summaries, profiles, accounts, selectSession } = useOverview()
  const { select } = useShell()
  const operator = operators.find((o) => o.id === operatorId)
  const options = useMemo(() => operatorProfiles(profiles, accounts), [profiles, accounts])
  const profileExists = operator !== undefined && options.some((p) => p.id === operator.profileId)
  const base = useMemo(() => (operator === undefined ? null : draftOf(operator, profileExists)), [operator, profileExists])
  const [edited, setEdited] = useState<OperatorDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [tab, setTab] = useState<OperatorScreenTab>('settings')
  const draft = edited ?? base
  const changes = operator !== undefined && draft !== null ? changesOf(operator, draft) : {}
  const dirty = Object.keys(changes).length > 0
  const problem = draft === null ? null : problemWithName(draft.name) ?? problemWithIcon(draft.icon) ?? problemWithInstructions(draft.instructions)
  const startDisabledReason = !profileExists ? 'Pick a profile.' : null

  const fail = (e: unknown): void => {
    setError(friendlyError(e))
    setBusy(false)
  }

  return (
    <OperatorScreenView
      operator={operator}
      draft={draft}
      options={options}
      accounts={accounts}
      profileMissing={draft !== null && draft.profileId === ''}
      openCount={operator === undefined ? 0 : openConversationCount(operator, summaries)}
      dirty={dirty && problem === null}
      busy={busy}
      error={error ?? (dirty ? problem : null)}
      confirming={confirming}
      startDisabledReason={startDisabledReason}
      tab={tab}
      onTab={setTab}
      spaces={operator === undefined ? undefined : <SpacesList operator={operator} />}
      schedules={operator === undefined ? undefined : <OperatorSchedulesTab operator={operator} />}
      onKeepMemory={(on) => {
        if (operator === undefined) return
        setBusy(true)
        setError(null)
        api.operators.update(operator.id, { keepMemory: on }).then((result) => {
          if (!result.ok) setError(result.error)
          setBusy(false)
        }, fail)
      }}
      onChange={(patch) => {
        setError(null)
        if (draft !== null) setEdited({ ...draft, ...patch })
      }}
      onSave={() => {
        if (operator === undefined || !dirty || problem !== null) return
        setBusy(true)
        setError(null)
        api.operators.update(operator.id, changes).then((result) => {
          if (result.ok) setEdited(null)
          else setError(result.error)
          setBusy(false)
        }, fail)
      }}
      onNewConversation={() => {
        if (operator === undefined) return
        setError(null)
        api.operators.startConversation(operator.id).then((summary) => selectSession(summary.id), fail)
      }}
      onAskRemove={() => setConfirming(true)}
      onCancelRemove={() => setConfirming(false)}
      onConfirmRemove={() => {
        if (operator === undefined) return
        setBusy(true)
        setError(null)
        api.operators.remove(operator.id).then((result) => {
          setBusy(false)
          if (result.ok) select({ kind: 'home' })
          else {
            setConfirming(false)
            setError(result.error)
          }
        }, fail)
      }}
    />
  )
}
