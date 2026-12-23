import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { ModelChoice, ScheduleRunMode, ScheduleRunRow } from '../../../shared/contracts'
import { describeCron } from '../../../main/schedules/cron'
import { formatSlot } from '../../../main/schedules/format'
import { modelOptions, selectedModelValue } from '../chat/pickers/models'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { friendlyError } from '../shell/errors'
import { useShell } from '../shell/ShellProvider'
import { useOperators } from '../operators/useOperators'
import { sessionLinkTarget } from '../sessionLinks/openSessionLink'
import { openSchedule, pauseAction, removeAction, runNowAction, saveAction } from './actions'
import { useSessionRowMenu } from '../sessionLinks/useSessionRowMenu'
import { runLabel } from './model'
import { providerOf } from '../../../shared/provider'
import { deleteQuestion, initialScreen, isDirty, knownModeLabel, runModesFor, screenReducer, type Draft, type ScreenAction, type ScreenState } from './screenState'
import './schedules.css'

export interface ScreenHandlers {
  onDraft(draft: Draft): void
  onSave(): void
  onTogglePause(): void
  onRunNow(): void
  onAskDelete(): void
  onCancelDelete(): void
  onDelete(): void
  onOpenRun(row: ScheduleRunRow): void
  /** Right-click on a run with a session: the session menu with "Copy link to session" (slice 48b). */
  onRunMenu(event: React.MouseEvent, row: ScheduleRunRow): void
  onOpenSource(): void
}

export interface ScheduleScreenViewProps {
  state: ScreenState
  profileName: string
  /** Title of the source session when it is known; null shows the bare link text. */
  sourceTitle: string | null
  models: ModelChoice[]
  /** Slice 221 (B3): the list is a Claude list of follow rows and fixed versions (slice 207). */
  modelFamilies?: boolean
  handlers: ScreenHandlers
  /** Slice 213b (B4.2): the provider of the schedule's profile's account; default Claude; null = the profile is gone. */
  provider?: SchedulePickerProvider | null
  /** Slice 212b (B9.4): the name of the operator the schedule belongs to (one that is not removed); a facts line `Operator` shows when set. */
  operatorName?: string | null
}

export type SchedulePickerProvider = 'claude' | 'local' | 'codex' | 'copilot'

function RunList({ runs, onOpenRun, onRunMenu }: { runs: ScheduleRunRow[]; onOpenRun(row: ScheduleRunRow): void; onRunMenu(event: React.MouseEvent, row: ScheduleRunRow): void }): React.JSX.Element {
  if (runs.length === 0) return <p className="muted">No runs yet.</p>
  return (
    <ul className="sch-runs">
      {runs.map((row) => {
        const when = formatSlot(new Date(row.slotAt))
        return (
          <li key={row.id}>
            {row.sessionId !== null ? (
              <button className="sch-run-link" onClick={() => onOpenRun(row)} onContextMenu={(e) => onRunMenu(e, row)} title="Open this run">
                {when}
              </button>
            ) : (
              <span>{when}</span>
            )}
            <span className="sch-run-label">{runLabel(row)}</span>
            {row.summary ? <span className="muted">{row.summary}</span> : null}
          </li>
        )
      })}
    </ul>
  )
}

/** B9.3 to B9.5: the schedule screen. Pure: every value and every action comes in through the props. */
export function ScheduleScreenView({ state, profileName, sourceTitle, models, modelFamilies = false, handlers, provider = 'claude', operatorName = null }: ScheduleScreenViewProps): React.JSX.Element {
  const { detail, draft } = state
  if (!detail || !draft) return <div className="screen sch-screen">{state.failed ? <p className="form-error">{state.failed}</p> : <p className="muted">Loading…</p>}</div>
  const { schedule, runs } = detail
  const readOnly = schedule.deleted
  const dirty = isDirty(state)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => handlers.onDraft({ ...draft, [key]: value })
  // Slice 221 (B3, P8): the labels, the default hint and the Local rule of the other model menus.
  const modelList = { models, source: 'sdk' as const, note: null, families: modelFamilies }
  const defaultHint = provider === 'copilot' ? "Copilot's own default model" : provider === 'codex' ? "Codex's own default model" : undefined
  const modelEntries = modelOptions(modelList, draft.model, defaultHint, provider === 'local' && draft.model !== null)
  // B4.3 (213b P6): the screen has no separate facts line for the mode, so the labels of the picker are where the provider mode's label shows.
  // B4.2: a Codex or Copilot schedule picks its provider mode; a schedule of a deleted profile that has one shows it, disabled (its list is not known).
  const modes = provider === 'codex' || provider === 'copilot' ? runModesFor(provider) : null
  const modePicker =
    modes !== null ? (
      <select value={draft.providerMode ?? ''} disabled={readOnly} onChange={(e) => set('providerMode', e.target.value)}>
        {draft.providerMode === null && <option value="">Profile default</option>}
        {draft.providerMode !== null && !modes.some((m) => m.value === draft.providerMode) && <option value={draft.providerMode}>{draft.providerMode}</option>}
        {modes.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </select>
    ) : provider === null && draft.providerMode !== null ? (
      <select value={draft.providerMode} disabled>
        <option value={draft.providerMode}>{knownModeLabel(draft.providerMode)}</option>
      </select>
    ) : (
      <select value={draft.permissionMode} disabled={readOnly} onChange={(e) => set('permissionMode', e.target.value as ScheduleRunMode)}>
        {runModesFor('claude').map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </select>
    )
  const next = schedule.paused ? 'Paused' : schedule.nextRunAt !== null && !readOnly ? `Next run ${formatSlot(new Date(schedule.nextRunAt))}` : null
  return (
    <div className="screen sch-screen">
      <div className="screen-head">
        <div className="screen-title">
          <h1>{schedule.deleted ? `${schedule.name} (deleted)` : schedule.name}</h1>
        </div>
      </div>
      {readOnly ? <p className="sch-deleted-note">This schedule was deleted.</p> : null}
      <section className="card" aria-label="Schedule">
        <form className="form" onSubmit={(e) => e.preventDefault()} noValidate>
          <label className="field">
            <span className="label">Name</span>
            <input type="text" value={draft.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} />
          </label>
          <label className="field">
            <span className="label">Prompt</span>
            <textarea value={draft.prompt} disabled={readOnly} onChange={(e) => set('prompt', e.target.value)} />
          </label>
          <label className="field">
            <span className="label">Timing</span>
            <input type="text" value={draft.cron} disabled={readOnly} spellCheck={false} onChange={(e) => set('cron', e.target.value)} />
            <span className="hint">
              {describeCron(draft.cron)}
              {next !== null ? ` · ${next}` : ''}
            </span>
          </label>
          <label className="field">
            <span className="label">Mode</span>
            {modePicker}
          </label>
          <label className="field">
            <span className="label">Model</span>
            <select value={selectedModelValue(modelList, draft.model) ?? ''} disabled={readOnly} onChange={(e) => set('model', e.target.value === '' ? null : e.target.value)}>
              {modelEntries.map((o) => (
                <option key={o.value ?? ''} value={o.value ?? ''} title={o.hint}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <dl className="facts">
            <dt>Runs on</dt>
            <dd>
              {profileName} · {schedule.projectPath}
            </dd>
            {operatorName !== null && (
              <>
                <dt>Operator</dt>
                <dd>{operatorName}</dd>
              </>
            )}
            {schedule.sourceSessionId !== null && (
              <>
                <dt>Created from</dt>
                <dd>
                  {sourceTitle !== null ? (
                    <button type="button" className="sch-link" onClick={handlers.onOpenSource}>
                      {sourceTitle}
                    </button>
                  ) : (
                    <code>{`dozer://session/${schedule.sourceSessionId}`}</code>
                  )}
                </dd>
              </>
            )}
          </dl>
          {state.error !== null ? <p className="form-error">{state.error}</p> : null}
          {readOnly ? null : state.confirmingDelete ? (
            <div className="sch-confirm">
              <span>{deleteQuestion(schedule.name)}</span>
              <button type="button" className="button destructive" disabled={state.busy} onClick={handlers.onDelete}>
                Delete
              </button>
              <button type="button" className="button" onClick={handlers.onCancelDelete}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="form-actions left">
              <button type="button" className="button primary" disabled={!dirty || state.busy} onClick={handlers.onSave}>
                Save
              </button>
              <button type="button" className="button" disabled={state.busy} onClick={handlers.onTogglePause}>
                {schedule.paused ? 'Resume' : 'Pause'}
              </button>
              <button type="button" className="button" disabled={state.busy} onClick={handlers.onRunNow}>
                Run now
              </button>
              <button type="button" className="button destructive-outline" disabled={state.busy} onClick={handlers.onAskDelete}>
                Delete
              </button>
            </div>
          )}
          {state.runNowReason !== null ? <p className="form-error">{state.runNowReason}</p> : null}
        </form>
      </section>
      <section className="card" aria-label="Last runs">
        <div className="card-head">
          <h3>Last runs</h3>
        </div>
        <RunList runs={runs} onOpenRun={handlers.onOpenRun} onRunMenu={handlers.onRunMenu} />
      </section>
    </div>
  )
}

/** Detail route `{ kind: 'schedule', scheduleId }` (B9.3). */
export function ScheduleScreen({ scheduleId }: { scheduleId: string }): React.JSX.Element {
  const { state: shell, select, accountById: shellAccountById } = useShell()
  const { summaries } = useOverview()
  const { operators } = useOperators()
  const [state, dispatch] = useReducer(screenReducer, initialScreen)
  const rowMenu = useSessionRowMenu()
  const [models, setModels] = useState<ModelChoice[]>([])
  const [families, setFamilies] = useState(false)
  const live = useRef(true)
  const stateRef = useRef(state)
  stateRef.current = state

  const reload = useCallback(() => {
    api.schedules.get(scheduleId).then(
      (detail) => live.current && dispatch({ type: 'loaded', detail }),
      (error) => live.current && dispatch({ type: 'failed', message: friendlyError(error) })
    )
  }, [scheduleId])

  useEffect(() => {
    live.current = true
    openSchedule(api.schedules, scheduleId).then(
      (detail) => live.current && dispatch({ type: 'loaded', detail }),
      (error) => live.current && dispatch({ type: 'failed', message: friendlyError(error) })
    )
    const offChanged = api.on('schedules:changed', () => reload())
    // A run that reports or closes changes its row (News / No change / Closed).
    const offSummary = api.on('session:summary', (s) => {
      if (s.scheduleId === scheduleId) reload()
    })
    return () => {
      live.current = false
      offChanged()
      offSummary()
    }
  }, [scheduleId, reload])

  const profileId = state.detail?.schedule.profileId ?? null
  useEffect(() => {
    if (profileId === null) return
    let current = true
    api.sessions.models(profileId).then(
      (list) => {
        if (!current) return
        setModels(list.models)
        setFamilies(list.families === true)
      },
      () => undefined
    )
    return () => {
      current = false
    }
  }, [profileId])

  const run = (action: Promise<ScreenAction>): void => {
    dispatch({ type: 'busy', on: true })
    void action.then((a) => {
      if (!live.current) return
      dispatch(a)
      reload()
    })
  }
  const open = (sessionId: string): void => {
    const target = sessionLinkTarget(summaries, sessionId)
    if (target) select(target)
  }
  const sourceId = state.detail?.schedule.sourceSessionId ?? null
  const profile = shell.profiles.find((p) => p.id === profileId)
  const profileName = profile?.name ?? 'Unknown profile'
  const provider: SchedulePickerProvider | null = profile === undefined ? null : providerOf(shellAccountById(profile.accountId))
  const handlers: ScreenHandlers = {
    onDraft: (draft) => dispatch({ type: 'draft', draft }),
    onSave: () => run(saveAction(api.schedules, stateRef.current)),
    onTogglePause: () => run(pauseAction(api.schedules, stateRef.current)),
    onRunNow: () => run(runNowAction(api.schedules, scheduleId)),
    onAskDelete: () => dispatch({ type: 'confirmDelete', on: true }),
    onCancelDelete: () => dispatch({ type: 'confirmDelete', on: false }),
    onDelete: () => run(removeAction(api.schedules, scheduleId)),
    onOpenRun: (row) => row.sessionId !== null && open(row.sessionId),
    onRunMenu: (event, row) => {
      if (row.sessionId !== null) rowMenu.open(event, { id: row.sessionId, origin: 'dozer' })
    },
    onOpenSource: () => sourceId !== null && open(sourceId)
  }
  return (
    <>
      <ScheduleScreenView
        state={state}
        profileName={profileName}
        sourceTitle={sourceId === null ? null : (summaries.find((s) => s.id === sourceId)?.title ?? null)}
        models={models}
        modelFamilies={families}
        handlers={handlers}
        provider={provider}
        operatorName={operators.find((o) => o.removedAt === null && o.id === state.detail?.schedule.operatorId)?.name ?? null}
      />
      {rowMenu.element}
    </>
  )
}
