import { useEffect, useMemo, useRef, useState } from 'react'
import type { Account, Profile, SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { isAbsoluteFolder } from '../overview/pinDefault'
import { SWATCHES } from '../profiles/validation'
import { useRemote } from '../remote/useRemote'
import { useShell } from '../shell/ShellProvider'
import { buildNewOperator, operatorProfileLabel, operatorProfiles, preselectedProfileId, problemWithIcon, problemWithInstructions, problemWithName, type NewOperatorValues } from './model'

export interface NewOperatorDialogViewProps {
  /** Every profile that is not deleted (`operatorProfiles`, slice 214b). */
  options: Profile[]
  /** The accounts, for the provider tag after each profile name. */
  accounts?: Account[]
  values: NewOperatorValues
  advancedOpen: boolean
  busy: boolean
  error: string | null
  /** Slice 215b (B2.2): the name of the Mac the window shows, null on this Mac. An existing folder is not offered on another Mac. */
  hostName?: string | null
  onChange(patch: Partial<NewOperatorValues>): void
  onBrowse(): void
  onToggleAdvanced(): void
  onSubmit(): void
  onClose(): void
}

/** Why `Create` is not offered yet, null when it is. The texts are main's (B2), so what the dialog shows is what main would answer. */
function blocker(options: readonly Profile[], v: NewOperatorValues): string | null {
  return problemWithName(v.name) ?? problemWithIcon(v.icon) ?? problemWithInstructions(v.instructions) ?? (options.some((p) => p.id === v.profileId) ? null : 'Pick a profile.')
}

/** Slice 210b (B6): the New operator dialog as a view of its props; the container below holds the state and the calls. */
export function NewOperatorDialogView({ options, accounts = [], values, advancedOpen, busy, error, hostName = null, onChange, onBrowse, onToggleAdvanced, onSubmit, onClose }: NewOperatorDialogViewProps): React.JSX.Element {
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => nameRef.current?.focus(), [])
  const folder = values.folder.trim()
  const folderOk = !values.useExisting || isAbsoluteFolder(folder)
  const problem = blocker(options, values)
  // An empty name is not an error to shout about yet: Create just waits. Every other problem is told.
  // With no profile at all the line below says it; `Pick a profile.` would be a second error for the same thing.
  const shown = values.name.trim() === '' || options.length === 0 ? null : problem
  const ready = options.length > 0 && problem === null && folderOk && !busy
  const instructionsProblem = problemWithInstructions(values.instructions)
  return (
    <div className="ov-overlay" onMouseDown={onClose}>
      <form
        className="ov-dialog new-session new-operator"
        aria-label="New operator"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) onSubmit()
        }}
      >
        <h2>New operator</h2>
        <label className="ns-field">
          <span>Name</span>
          <input ref={nameRef} value={values.name} onChange={(e) => onChange({ name: e.target.value })} />
        </label>
        <label className="ns-field">
          <span>Profile</span>
          <select value={values.profileId} onChange={(e) => onChange({ profileId: e.target.value })}>
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {operatorProfileLabel(p, accounts)}
              </option>
            ))}
          </select>
        </label>
        <label className="ns-field">
          <span>Icon</span>
          <input className="icon-input" value={values.icon} onChange={(e) => onChange({ icon: e.target.value })} placeholder="A" />
        </label>
        <div className="ns-field">
          <span>Colour</span>
          <div className="swatches">
            <button type="button" className={values.color === null ? 'ov-button selected' : 'ov-button'} aria-pressed={values.color === null} onClick={() => onChange({ color: null })}>
              As the profile
            </button>
            {SWATCHES.map((color) => (
              <button type="button" key={color} className={values.color?.toLowerCase() === color ? 'swatch selected' : 'swatch'} style={{ background: color }} onClick={() => onChange({ color })} aria-label={`Color ${color}`} aria-pressed={values.color?.toLowerCase() === color} />
            ))}
          </div>
        </div>
        <label className="ns-field">
          <span>Instructions</span>
          <textarea rows={5} value={values.instructions} onChange={(e) => onChange({ instructions: e.target.value })} />
        </label>
        <button type="button" className="sp-done-toggle" aria-expanded={advancedOpen} onClick={onToggleAdvanced}>
          <span className="sp-caret" aria-hidden>
            {advancedOpen ? '▾' : '▸'}
          </span>
          Advanced
        </button>
        {advancedOpen && (
          <>
            <label className="ns-check" title={hostName !== null ? `Not available on ${hostName}.` : undefined}>
              <input type="checkbox" checked={values.useExisting} disabled={hostName !== null} onChange={(e) => onChange({ useExisting: e.target.checked })} />
              <span>Use an existing folder</span>
            </label>
            <p className="muted small">Leave this off and Dozer keeps the operator&apos;s files itself.</p>
            {values.useExisting && (
              <div className="ns-field">
                <div className="ns-path">
                  <input value={values.folder} placeholder="/Users/you/folder" aria-label="Folder" onChange={(e) => onChange({ folder: e.target.value })} />
                  <button type="button" className="ov-button" onClick={onBrowse}>
                    Browse…
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        {options.length === 0 && <p className="ns-error">Make a profile first.</p>}
        {shown !== null && instructionsProblem === null && <p className="ns-error">{shown}</p>}
        {instructionsProblem !== null && <p className="ns-error">{instructionsProblem}</p>}
        {error !== null && <p className="form-error">{error}</p>}
        <div className="ov-actions">
          <button type="button" className="ov-button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="ov-button primary" disabled={!ready}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
    </div>
  )
}

/** Slice 210b (B6): the container. Create calls main; on success the dialog closes and the first conversation opens (B6.3). */
export function NewOperatorDialog({ onClose, onCreated }: { onClose(): void; onCreated(summary: SessionSummary): void }): React.JSX.Element {
  const { state } = useShell()
  const { status } = useRemote()
  const hostName = status.showsHost ? (status.name ?? 'this Mac') : null
  const options = useMemo(() => operatorProfiles(state.profiles, state.accounts), [state.profiles, state.accounts])
  const [values, setValues] = useState<NewOperatorValues>(() => ({ name: '', profileId: preselectedProfileId(options), icon: '', color: null, instructions: '', useExisting: false, folder: '' }))
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The profile list can arrive or change after the dialog opened: keep the selection valid.
  const profileId = options.some((p) => p.id === values.profileId) ? values.profileId : preselectedProfileId(options)
  const current = { ...values, profileId, useExisting: hostName === null && values.useExisting }

  async function submit(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const result = await api.operators.create(buildNewOperator(current))
      if (!result.ok) {
        setError(result.error)
        setBusy(false)
        return
      }
      // The operator exists from here on; if its first conversation does not start, it is in the sidebar with its own `New conversation`.
      onClose()
      void api.operators.startConversation(result.operator.id).then(onCreated, () => undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
      setBusy(false)
    }
  }

  return (
    <NewOperatorDialogView
      options={options}
      accounts={state.accounts}
      values={current}
      advancedOpen={advancedOpen}
      busy={busy}
      error={error}
      hostName={hostName}
      onChange={(patch) => setValues((v) => ({ ...v, ...patch }))}
      onBrowse={() =>
        void api.sessions.pickFolder().then((picked) => {
          if (picked) setValues((v) => ({ ...v, folder: picked }))
        })
      }
      onToggleAdvanced={() => setAdvancedOpen((open) => !open)}
      onSubmit={() => void submit()}
      onClose={onClose}
    />
  )
}
