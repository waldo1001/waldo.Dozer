import { useMemo, useState } from 'react'
import { PERMISSION_MODES, SHARED_ITEMS, type PermissionMode, type Profile, type SharedItem } from '../../../shared/contracts'
import { ModelPicker } from '../chat/pickers/ModelPicker'
import { useModels } from '../chat/pickers/useModels'
import { isSourceOnly } from '../../../shared/sourceOnly'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { useShell } from '../shell/ShellProvider'
import { shareSources, validateProfileForm, type ProfileFormValues, defaultSharing } from './validation'

export const SWATCHES = ['#d97757', '#c96442', '#b08a3e', '#5b8c5a', '#3f8f8b', '#4f7cac', '#7a6bb0', '#a8577e']

export const MODE_LABELS: Record<PermissionMode, string> = {
  default: 'Ask before edits and commands',
  acceptEdits: 'Accept file edits, ask for commands',
  plan: 'Plan first, change nothing',
  auto: 'Automatic',
  dontAsk: "Don't ask, deny what is not allowed",
  bypassPermissions: 'Bypass permissions'
}

const ITEM_LABELS: Record<SharedItem, string> = {
  skills: 'Skills',
  agents: 'Agents',
  commands: 'Commands',
  'CLAUDE.md': 'CLAUDE.md',
  plugins: 'Plugins',
  'settings.json': 'Settings'
}

function initial(profile: Profile | undefined, profiles: Profile[], prefill?: ProfileFormValues): ProfileFormValues {
  if (!profile && prefill) return prefill
  const sharing = profile ? { shareFromId: profile.shareFromId, sharedItems: profile.sharedItems } : defaultSharing(profiles)
  return {
    name: profile?.name ?? '',
    color: profile?.color ?? SWATCHES[0]!,
    icon: profile?.icon ?? '',
    ...sharing,
    telemetryEnabled: profile?.telemetryEnabled ?? true,
    defaultModel: profile?.defaultModel ?? '',
    defaultPermissionMode: profile?.defaultPermissionMode ?? 'default'
  }
}

/** Create (no `profile`) and edit. Validation mirrors slice 02 for instant feedback; main stays the authority. */
export function ProfileForm({ profile, prefill, onDone, onCancel }: { profile?: Profile; /** Values a new profile starts with (decision 60: the Dynex onboarding). */ prefill?: ProfileFormValues; onDone(saved: Profile): void; onCancel(): void }): React.JSX.Element {
  const { state, refresh } = useShell()
  const [values, setValues] = useState<ProfileFormValues>(() => initial(profile, state.profiles, prefill))
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const editingId = profile?.id ?? null
  const sourceOnly = profile !== undefined && isSourceOnly(profile) // decision 60: no sessions there, so no session defaults to set
  const models = useModels(editingId)
  const errors = useMemo(() => validateProfileForm(values, state.profiles, editingId), [values, state.profiles, editingId])
  const sources = useMemo(() => shareSources(state.profiles, editingId), [state.profiles, editingId])
  const set = <K extends keyof ProfileFormValues>(key: K, value: ProfileFormValues[K]): void => setValues((v) => ({ ...v, [key]: value }))
  const show = (key: keyof typeof errors): string | undefined => (touched ? errors[key] : undefined)

  function chooseSource(id: string): void {
    // Decision 9: sharing everything is the default; items are switched off one by one.
    setValues((v) => ({ ...v, shareFromId: id || null, sharedItems: id ? (v.shareFromId === null || v.sharedItems.length === 0 ? [...SHARED_ITEMS] : v.sharedItems) : [] }))
  }
  function toggleItem(item: SharedItem): void {
    setValues((v) => ({ ...v, sharedItems: v.sharedItems.includes(item) ? v.sharedItems.filter((i) => i !== item) : [...v.sharedItems, item] }))
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    setTouched(true)
    if (Object.keys(errors).length > 0 || saving) return
    setSaving(true)
    setFailure(null)
    const body = {
      name: values.name.trim(),
      color: values.color,
      icon: values.icon,
      shareFromId: values.shareFromId,
      sharedItems: values.shareFromId ? values.sharedItems : [],
      telemetryEnabled: values.telemetryEnabled,
      defaultModel: values.defaultModel.trim() === '' ? null : values.defaultModel.trim(),
      defaultPermissionMode: values.defaultPermissionMode
    }
    try {
      const saved = profile ? await api.profiles.update(profile.id, body) : await api.profiles.create(body)
      await refresh()
      onDone(saved)
    } catch (error) {
      setFailure(friendlyError(error))
      setSaving(false)
    }
  }

  return (
    <form className="form" onSubmit={(e) => void submit(e)} noValidate>
      <label className="field">
        <span className="label">Name</span>
        <input value={values.name} onChange={(e) => set('name', e.target.value)} autoFocus placeholder="Work, Personal, Client X" maxLength={60} />
        {show('name') ? <span className="field-error">{show('name')}</span> : null}
      </label>

      <div className="field">
        <span className="label">Color</span>
        <div className="swatches">
          {SWATCHES.map((color) => (
            <button
              type="button"
              key={color}
              className={values.color.toLowerCase() === color ? 'swatch selected' : 'swatch'}
              style={{ background: color }}
              onClick={() => set('color', color)}
              aria-label={`Color ${color}`}
              aria-pressed={values.color.toLowerCase() === color}
            />
          ))}
          <input type="color" className="swatch-custom" value={/^#[0-9a-fA-F]{6}$/.test(values.color) ? values.color : '#d97757'} onChange={(e) => set('color', e.target.value)} aria-label="Custom color" title="Custom color" />
        </div>
        {show('color') ? <span className="field-error">{show('color')}</span> : null}
      </div>

      <label className="field">
        <span className="label">Icon</span>
        <input className="icon-input" value={values.icon} onChange={(e) => set('icon', e.target.value)} placeholder="A" />
        <span className="hint">One emoji or one letter.</span>
        {show('icon') ? <span className="field-error">{show('icon')}</span> : null}
      </label>

      {profile?.isDefault ? null : (
        <div className="field">
          <label className="label" htmlFor="share-from">
            Share from
          </label>
          <select id="share-from" value={values.shareFromId ?? ''} onChange={(e) => chooseSource(e.target.value)} disabled={sources.length === 0}>
            <option value="">Nothing (own skills, agents and settings)</option>
            {sources.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {show('shareFromId') ? <span className="field-error">{show('shareFromId')}</span> : null}
          {values.shareFromId ? (
            <fieldset className="checks">
              <legend className="hint">Linked items stay in sync with the source; login data is never shared.</legend>
              {SHARED_ITEMS.map((item) => (
                <label key={item} className="check">
                  <input type="checkbox" checked={values.sharedItems.includes(item)} onChange={() => toggleItem(item)} />
                  {ITEM_LABELS[item]}
                </label>
              ))}
            </fieldset>
          ) : null}
        </div>
      )}

      {sourceOnly ? null : (
      <>
      <label className="field row">
        <input type="checkbox" role="switch" checked={values.telemetryEnabled} onChange={(e) => set('telemetryEnabled', e.target.checked)} />
        <span>
          <span className="label inline">Export telemetry</span>
          <span className="hint block">Off passes a session-level override that stops the export of prompts and tool content configured in shared settings.</span>
        </span>
      </label>

      <div className="field">
        <label className="label" htmlFor="default-model">
          Default model
        </label>
        <ModelPicker id="default-model" style="default" list={models} value={values.defaultModel.trim() === '' ? null : values.defaultModel.trim()} onChange={(model) => set('defaultModel', model ?? '')} />
        <span className="hint">Default is Claude Code's own choice. You can change the model of a running session from its header.</span>
      </div>

      <label className="field">
        <span className="label">Default permission mode</span>
        <select value={values.defaultPermissionMode} onChange={(e) => set('defaultPermissionMode', e.target.value as PermissionMode)}>
          {PERMISSION_MODES.filter((m) => m !== 'bypassPermissions').map((mode) => (
            <option key={mode} value={mode}>
              {MODE_LABELS[mode]}
            </option>
          ))}
        </select>
        {show('defaultPermissionMode') ? <span className="field-error">{show('defaultPermissionMode')}</span> : null}
      </label>
      </>
      )}

      {failure ? (
        <p className="form-error" role="alert">
          {failure}
        </p>
      ) : null}
      <div className="form-actions">
        <button type="button" className="button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="button primary" disabled={saving}>
          {saving ? 'Saving…' : profile ? 'Save' : 'Create profile'}
        </button>
      </div>
    </form>
  )
}
