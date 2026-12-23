import type { CodexMode, CopilotMode, ScheduleDetail, SchedulePatch, ScheduleRunMode, ScheduleView } from '../../../shared/contracts'
import { codexModeLabel } from '../chat/codex/codexModes'
import { copilotModeLabel } from '../chat/copilot/copilotModes'

/** Slice 88c (B9.3, B9.4): the state of the schedule screen, kept as a reducer so every rule is testable without a window. */

export interface Draft {
  name: string
  prompt: string
  cron: string
  permissionMode: ScheduleRunMode
  model: string | null
  /** Slice 213b: the run mode of a Codex or Copilot schedule; null for any other (nothing is sent then). */
  providerMode: string | null
}

export const RUN_MODES: readonly ScheduleRunMode[] = ['default', 'acceptEdits', 'auto', 'dontAsk']

/** Slice 213b (B4.2, P3): the run modes of a Codex and a Copilot schedule, as `CODEX_RUN_MODES` and `COPILOT_RUN_MODES` of main (no plan, decision 1013); kept here so the window does not bundle main's tools. */
const CODEX_RUN_MODES: readonly CodexMode[] = ['workspace', 'readOnly']
const COPILOT_RUN_MODES: readonly CopilotMode[] = ['ask', 'acceptEdits', 'autopilot']

/** The label of a provider mode of either list (a disabled picker does not know the provider); any other value as it is. */
export function knownModeLabel(mode: string): string {
  const found = [...runModesFor('codex'), ...runModesFor('copilot')].find((m) => m.value === mode)
  return found?.label ?? mode
}

/** B4.2: the picker of the Mode field. Claude and Local list the four Claude modes by value; Codex and Copilot by the labels of their own mode menus. */
export function runModesFor(provider: 'claude' | 'local' | 'codex' | 'copilot'): readonly { value: string; label: string }[] {
  if (provider === 'codex') return CODEX_RUN_MODES.map((value) => ({ value, label: codexModeLabel(value) }))
  if (provider === 'copilot') return COPILOT_RUN_MODES.map((value) => ({ value, label: copilotModeLabel(value) }))
  return RUN_MODES.map((value) => ({ value, label: value }))
}

export interface ScreenState {
  detail: ScheduleDetail | null
  draft: Draft | null
  /** The B3 error of the last Save, shown under the form. */
  error: string | null
  /** Why Run now was refused, shown under the buttons. */
  runNowReason: string | null
  confirmingDelete: boolean
  busy: boolean
  /** The schedule could not be loaded. */
  failed: string | null
}

export const initialScreen: ScreenState = { detail: null, draft: null, error: null, runNowReason: null, confirmingDelete: false, busy: false, failed: null }

export type ScreenAction =
  | { type: 'loaded'; detail: ScheduleDetail }
  | { type: 'failed'; message: string }
  | { type: 'draft'; draft: Draft }
  | { type: 'saved'; schedule: ScheduleView }
  | { type: 'saveFailed'; error: string }
  | { type: 'paused'; schedule: ScheduleView }
  | { type: 'runNowRefused'; reason: string }
  | { type: 'runNowStarted' }
  | { type: 'confirmDelete'; on: boolean }
  | { type: 'removed' }
  | { type: 'busy'; on: boolean }
  | { type: 'actionFailed'; message: string }

export function draftOf(s: ScheduleView): Draft {
  return { name: s.name, prompt: s.prompt, cron: s.cron, permissionMode: s.permissionMode, model: s.model, providerMode: s.providerMode ?? null }
}

const sameDraft = (a: Draft, b: Draft): boolean => a.name === b.name && a.prompt === b.prompt && a.cron === b.cron && a.permissionMode === b.permissionMode && a.model === b.model && a.providerMode === b.providerMode

/** Save is enabled when a field differs from the stored schedule. */
export function isDirty(state: ScreenState): boolean {
  return state.detail !== null && state.draft !== null && !sameDraft(draftOf(state.detail.schedule), state.draft)
}

/** Only the fields that changed (main validates the merged record, B3). */
export function patchOf(schedule: ScheduleView, draft: Draft): SchedulePatch {
  const patch: SchedulePatch = {}
  if (draft.name !== schedule.name) patch.name = draft.name
  if (draft.prompt !== schedule.prompt) patch.prompt = draft.prompt
  if (draft.cron !== schedule.cron) patch.cron = draft.cron
  if (draft.permissionMode !== schedule.permissionMode) patch.permissionMode = draft.permissionMode
  if (draft.model !== schedule.model) patch.model = draft.model
  if (draft.providerMode !== null && draft.providerMode !== (schedule.providerMode ?? null)) patch.providerMode = draft.providerMode
  return patch
}

export function deleteQuestion(name: string): string {
  return `Delete the schedule "${name}"? Its runs stay in the Archive.`
}

export function screenReducer(state: ScreenState, action: ScreenAction): ScreenState {
  switch (action.type) {
    case 'loaded': {
      // A reload (an event, a finished action) never overwrites what the user is typing.
      const keep = isDirty(state) && !action.detail.schedule.deleted
      return { ...state, detail: action.detail, draft: keep ? state.draft : draftOf(action.detail.schedule), failed: null }
    }
    case 'failed':
      return { ...state, failed: action.message }
    case 'draft':
      return { ...state, draft: action.draft, error: null }
    case 'saved':
      return { ...state, detail: state.detail ? { ...state.detail, schedule: action.schedule } : state.detail, draft: draftOf(action.schedule), error: null, busy: false }
    case 'saveFailed':
      return { ...state, error: action.error, busy: false }
    case 'paused':
      return { ...state, detail: state.detail ? { ...state.detail, schedule: action.schedule } : state.detail, runNowReason: null, busy: false }
    case 'runNowRefused':
      return { ...state, runNowReason: action.reason, busy: false }
    case 'runNowStarted':
      return { ...state, runNowReason: null, busy: false }
    case 'confirmDelete':
      return { ...state, confirmingDelete: action.on }
    case 'removed':
      return { ...state, confirmingDelete: false, busy: false }
    case 'busy':
      return { ...state, busy: action.on }
    case 'actionFailed':
      return { ...state, error: action.message, busy: false, confirmingDelete: false }
  }
}
