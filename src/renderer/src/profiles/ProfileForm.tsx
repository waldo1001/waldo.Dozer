import { useEffect, useMemo, useState } from 'react'
import { BROWSER_MODES, PERMISSION_MODES, SHARED_ITEMS, type Account, type AccountProvider, type BrowserMode, type CodexMode, type CopilotMode, type McpServerOption, type PermissionMode, type Profile, type SharedItem } from '../../../shared/contracts'
import { ACCOUNT_LABEL_MAX, validateAccountLabel } from '../accounts/labels'
import { LocalAddForm } from '../accounts/LocalAddForm'
import { BLANK_CODEX_DEFAULTS, BLANK_COPILOT_DEFAULTS, AUTO_WITHOUT_ASKING_HINT, AUTO_WITHOUT_ASKING_LABEL, DOZER_TOOLS_HINT, PROVIDER_CHOICES, accountOptionText, formModelsRequest, hiddenProfileFields, profileSaveBody, providerMoveNote, resetForProviderChange, showsAutoWithoutAsking, showsDozerTools, type CodexDefaults, type CopilotDefaults } from '../accounts/provider'
import { BROWSER_MODE_LABELS } from '../../../shared/browser'
import { providerOf } from '../../../shared/provider'
import { CODEX_MODE_OPTIONS } from '../chat/codex/codexModes'
import { COPILOT_MODE_OPTIONS } from '../chat/copilot/copilotModes'
import { EffortPicker } from '../chat/codex/EffortPicker'
import { ModelPicker } from '../chat/pickers/ModelPicker'
import { useModels } from '../chat/pickers/useModels'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { useShell } from '../shell/ShellProvider'
import { sortedAccounts } from '../shell/store'
import { BROWSER_HINT, SWATCHES, blankProfileValues, mcpChoices, toggleInList, validateProfileForm, type ProfileFormValues } from './validation'

export const MODE_LABELS: Record<PermissionMode, string> = {
  default: 'Ask before edits and commands',
  acceptEdits: 'Accept file edits, ask for commands',
  plan: 'Plan first, change nothing',
  auto: 'Automatic',
  dontAsk: "Don't ask, deny what is not allowed",
  bypassPermissions: 'Bypass permissions'
}

export const ITEM_LABELS: Record<SharedItem, string> = {
  skills: 'Skills',
  agents: 'Agents',
  commands: 'Commands',
  'CLAUDE.md': 'CLAUDE.md',
  plugins: 'Plugins',
  'settings.json': 'Settings'
}

const ADD_ACCOUNT = '__add__'

/** Slice 74c (B12.6): the Copilot defaults a profile has, else the blank ones. */
function initialCopilot(profile: Profile | undefined): CopilotDefaults {
  return { defaultEffort: profile?.defaultEffort ?? null, defaultCopilotMode: profile?.defaultCopilotMode ?? BLANK_COPILOT_DEFAULTS.defaultCopilotMode }
}

/** Slice 68c (B12.6): the Codex defaults a profile has, else the blank ones. */
function initialCodex(profile: Profile | undefined): CodexDefaults {
  return { defaultEffort: profile?.defaultEffort ?? null, defaultCodexMode: profile?.defaultCodexMode ?? BLANK_CODEX_DEFAULTS.defaultCodexMode }
}

function initial(profile: Profile | undefined, accounts: readonly Account[], prefill?: ProfileFormValues): ProfileFormValues {
  if (!profile && prefill) return prefill
  if (!profile) {
    const only = accounts.length === 1 ? accounts[0]! : null
    return blankProfileValues(only?.id ?? null, providerOf(only)) // slice 186c: the only account may be a local one
  }
  return {
    name: profile.name,
    color: profile.color,
    icon: profile.icon,
    accountId: profile.accountId ?? null,
    sharedItems: profile.sharedItems,
    mcpServerNames: profile.mcpServerNames ?? [],
    telemetryEnabled: profile.telemetryEnabled,
    chromeEnabled: profile.chromeEnabled ?? false,
    browserMode: profile.browserMode ?? 'standard',
    defaultModel: profile.defaultModel ?? '',
    defaultPermissionMode: profile.defaultPermissionMode,
    dozerTools: profile.dozerTools ?? true, // slice 186c (B11.1): absent = on
    autoWithoutAsking: profile.autoWithoutAsking ?? false // slice 201: absent = off
  }
}

/** The MCP checklist: user-scope servers from `~/.claude.json`, by name. Values never reach the renderer (decision 63). */
function McpChecklist({ selected, onToggle }: { selected: string[]; onToggle(name: string): void }): React.JSX.Element {
  const [options, setOptions] = useState<McpServerOption[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    api.accounts.mcpServers().then(
      (list) => live && setOptions(list),
      (e) => live && setError(friendlyError(e))
    )
    return () => {
      live = false
    }
  }, [])
  const rows = useMemo(() => mcpChoices(options ?? [], selected), [options, selected])
  return (
    <fieldset className="checks" aria-label="MCP servers">
      <legend className="label">MCP servers</legend>
      <span className="hint">User-level servers from ~/.claude.json. A session gets only the ones ticked here, read when it starts; nothing is copied.</span>
      {error ? <span className="field-error">{error}</span> : null}
      {options === null && !error ? <span className="muted small">Looking for servers…</span> : null}
      {options !== null && rows.length === 0 ? <span className="muted small">No user-level MCP servers are configured.</span> : null}
      {rows.map((row) => (
        <label key={row.name} className="check mcp-check">
          <input type="checkbox" checked={row.selected} onChange={() => onToggle(row.name)} />
          <code>{row.name}</code>
          {row.missing ? (
            <span className="muted small">not configured any more</span>
          ) : (
            <span className="muted small">{row.transport}</span>
          )}
          {row.hasSecrets ? (
            <span className="secret-flag" title="Its settings contain secrets (tokens or keys). They are given to the session in a file only you can read, which is removed when the session ends, and are never shown or copied." aria-label="Contains secrets">
              ⚠ secrets
            </span>
          ) : null}
        </label>
      ))}
    </fieldset>
  )
}

/** Create (no `profile`) and edit. Validation mirrors the store for instant feedback; main stays the authority. */
export function ProfileForm({
  profile,
  prefill,
  onDone,
  onCancel
}: {
  profile?: Profile
  /** Values a new profile starts with (the first-profile onboarding, or a profile created from an account screen). */
  prefill?: ProfileFormValues
  onDone(saved: Profile): void
  onCancel(): void
}): React.JSX.Element {
  const { state, refresh } = useShell()
  const accounts = useMemo(() => sortedAccounts(state.accounts), [state.accounts])
  const [values, setValues] = useState<ProfileFormValues>(() => initial(profile, accounts, prefill))
  const [codex, setCodex] = useState<CodexDefaults>(() => initialCodex(profile))
  const [copilot, setCopilot] = useState<CopilotDefaults>(() => initialCopilot(profile))
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [newLabel, setNewLabel] = useState<string | null>(null)
  const [newProvider, setNewProvider] = useState<AccountProvider>('claude')
  const [newLabelBusy, setNewLabelBusy] = useState(false)
  const [newLabelError, setNewLabelError] = useState<string | null>(null)
  const editingId = profile?.id ?? null
  // Slice 66 (B13): the provider of the form is the provider of the account selected in the dropdown.
  const providerOfForm = providerOf(accounts.find((a) => a.id === values.accountId))
  const providerSaved = providerOf(accounts.find((a) => a.id === profile?.accountId))
  const hidden = hiddenProfileFields(providerOfForm)
  const moveNote = providerMoveNote(providerSaved, providerOfForm, profile !== undefined)
  // Slice 68c (FIX 1): the list is that of the account selected in the form, saved or not, never that of the saved profile's account.
  const codexForm = providerOfForm === 'codex'
  const copilotForm = providerOfForm === 'copilot'
  const modelsAsk = formModelsRequest(values.accountId, editingId)
  const models = useModels(modelsAsk.profileId, null, modelsAsk.chatAccountId)
  const errors = useMemo(() => validateProfileForm(values, state.profiles, state.accounts, editingId), [values, state.profiles, state.accounts, editingId])
  const set = <K extends keyof ProfileFormValues>(key: K, value: ProfileFormValues[K]): void => setValues((v) => ({ ...v, [key]: value }))
  const show = (key: keyof typeof errors): string | undefined => (touched ? errors[key] : undefined)

  /** Slice 68c (decision 698): choosing an account of the other provider starts the model, effort and modes again. */
  function selectAccount(accountId: string | null, provider: AccountProvider): void {
    const next = resetForProviderChange(providerOfForm, provider, { ...values, accountId }, codex, copilot, profile === undefined)
    setValues(next.values)
    setCodex(next.codex)
    setCopilot(next.copilot)
  }

  async function addAccount(): Promise<void> {
    if (newLabel === null) return
    const problem = validateAccountLabel(newLabel, state.accounts, null)
    if (problem) {
      setNewLabelError(problem)
      return
    }
    setNewLabelBusy(true)
    setNewLabelError(null)
    try {
      const created = await api.accounts.create({ label: newLabel.trim(), provider: newProvider })
      await refresh()
      selectAccount(created.id, newProvider)
      setNewLabel(null)
      setNewProvider('claude')
    } catch (error) {
      setNewLabelError(friendlyError(error))
    }
    setNewLabelBusy(false)
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    setTouched(true)
    if (Object.keys(errors).length > 0 || saving) return
    setSaving(true)
    setFailure(null)
    const body = profileSaveBody(values, codexForm ? codex : undefined, providerOfForm, copilot)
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

      <div className="field">
        <label className="label" htmlFor="profile-account">
          Account
        </label>
        <select
          id="profile-account"
          value={newLabel !== null ? ADD_ACCOUNT : (values.accountId ?? '')}
          onChange={(e) => {
            if (e.target.value === ADD_ACCOUNT) {
              setNewLabel('')
              setNewProvider('claude')
              setNewLabelError(null)
            } else {
              setNewLabel(null)
              selectAccount(e.target.value || null, providerOf(accounts.find((a) => a.id === e.target.value)))
            }
          }}
        >
          <option value="" disabled>
            Choose an account…
          </option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {accountOptionText(a)}
            </option>
          ))}
          <option value={ADD_ACCOUNT}>Add account…</option>
        </select>
        <span className="hint">The login every session of this profile uses. Several profiles can share one account.</span>
        {newLabel !== null && newProvider === 'local' ? (
          <div className="inline-add local-inline" role="group" aria-label="Add account">
            <select value={newProvider} onChange={(e) => setNewProvider(e.target.value as AccountProvider)} aria-label="Type of the new account">
              {PROVIDER_CHOICES.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.text}
                </option>
              ))}
            </select>
            {/* Slice 186c (B9.5): the same fields as the Add account sheet, in place, so this form keeps what was typed; the first new account is selected. */}
            <LocalAddForm
              onCancel={() => {
                setNewLabel(null)
                setNewProvider('claude')
              }}
              onDone={(created) => {
                const first = created[0]
                void refresh().then(() => {
                  if (first) selectAccount(first.id, 'local')
                  setNewLabel(null)
                  setNewProvider('claude')
                })
              }}
            />
          </div>
        ) : newLabel !== null ? (
          <div className="inline-add" role="group" aria-label="Add account">
            <input
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void addAccount()
                }
              }}
              autoFocus
              placeholder="Label of the new account"
              maxLength={ACCOUNT_LABEL_MAX + 20}
              aria-label="Label of the new account"
            />
            <select value={newProvider} onChange={(e) => setNewProvider(e.target.value as AccountProvider)} aria-label="Type of the new account" disabled={newLabelBusy}>
              {PROVIDER_CHOICES.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.text}
                </option>
              ))}
            </select>
            <button type="button" className="button" onClick={() => void addAccount()} disabled={newLabelBusy}>
              {newLabelBusy ? 'Adding…' : 'Add'}
            </button>
            <button type="button" className="button" onClick={() => setNewLabel(null)} disabled={newLabelBusy}>
              Cancel
            </button>
          </div>
        ) : null}
        {newLabelError ? <span className="field-error">{newLabelError}</span> : null}
        {newLabel !== null && newProvider !== 'local' && !newLabelError ? <span className="hint">You log in to it from its own screen afterwards.</span> : null}
        {moveNote ? <span className="hint">{moveNote}</span> : null}
        {show('accountId') ? <span className="field-error">{show('accountId')}</span> : null}
      </div>

      <fieldset className="checks" aria-label="Shared from ~/.claude">
        <legend className="label">Shared from ~/.claude</legend>
        <span className="hint">Taken into every session of this profile when it starts; nothing is linked or copied, and login data is never shared.</span>
        {SHARED_ITEMS.map((item) => (
          <label key={item} className="check">
            <input type="checkbox" checked={values.sharedItems.includes(item)} onChange={() => set('sharedItems', toggleInList(values.sharedItems, item))} />
            {ITEM_LABELS[item]}
          </label>
        ))}
      </fieldset>

      <McpChecklist selected={values.mcpServerNames} onToggle={(name) => set('mcpServerNames', toggleInList(values.mcpServerNames, name))} />

      {!hidden.includes('telemetryEnabled') ? (
        <label className="field row">
          <input type="checkbox" role="switch" checked={values.telemetryEnabled} onChange={(e) => set('telemetryEnabled', e.target.checked)} />
          <span>
            <span className="label inline">Export telemetry</span>
            <span className="hint block">Off passes a session-level override that stops the export of prompts and tool content configured in shared settings.</span>
          </span>
        </label>
      ) : null}

      {!hidden.includes('chromeEnabled') ? (
        <label className="field row">
          <input type="checkbox" role="switch" checked={values.chromeEnabled} onChange={(e) => set('chromeEnabled', e.target.checked)} />
          <span>
            <span className="label inline">Claude in Chrome</span>
            <span className="hint block">Sessions of this profile start with --chrome and can use the browser tools of the Claude in Chrome extension. Takes effect when a session starts, and only in the app in /Applications.</span>
          </span>
        </label>
      ) : null}

      {!hidden.includes('browserMode') ? (
        <label className="field" htmlFor="profile-browser">
          <span className="label">Built-in browser</span>
          <select id="profile-browser" value={values.browserMode} onChange={(e) => set('browserMode', e.target.value as BrowserMode)}>
            {BROWSER_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {BROWSER_MODE_LABELS[mode]}
              </option>
            ))}
          </select>
          <span className="hint">{BROWSER_HINT}</span>
        </label>
      ) : null}

      {showsDozerTools(providerOfForm) ? (
        <label className="field row">
          <input type="checkbox" role="switch" checked={values.dozerTools ?? true} onChange={(e) => set('dozerTools', e.target.checked)} />
          <span>
            <span className="label inline">Dozer tools</span>
            <span className="hint block">{DOZER_TOOLS_HINT}</span>
          </span>
        </label>
      ) : null}

      {!hidden.includes('defaultModel') ? (
        <div className="field">
          <label className="label" htmlFor="default-model">
            Default model
          </label>
          <ModelPicker
            id="default-model"
            style="default"
            list={models}
            value={values.defaultModel.trim() === '' ? null : values.defaultModel.trim()}
            defaultHint={codexForm ? "Codex's own default model" : copilotForm ? "Copilot's own default model" : undefined}
            onChange={(model) => {
              set('defaultModel', model ?? '')
              if (codexForm) setCodex((c) => ({ ...c, defaultEffort: null })) // the effort belongs to the model
              if (copilotForm) setCopilot((c) => ({ ...c, defaultEffort: null }))
            }}
          />
          <span className="hint">
            {codexForm
              ? "Default is Codex's own choice for this account. You can change the model of a running session from its header."
              : copilotForm
                ? "Default is Copilot's own choice for this account. You can change the model of a running session from its header."
                : "Default is Claude Code's own choice. You can change the model of a running session from its header."}
          </span>
        </div>
      ) : null}

      {codexForm ? (
        <>
          <div className="field">
            <label className="label" htmlFor="default-effort">
              Default effort
            </label>
            <EffortPicker id="default-effort" style="default" list={models} model={values.defaultModel.trim() === '' ? null : values.defaultModel.trim()} value={codex.defaultEffort} onChange={(effort) => setCodex((c) => ({ ...c, defaultEffort: effort }))} />
            <span className="hint">How much Codex thinks before it answers. Default is the model's own choice.</span>
          </div>
          <label className="field">
            <span className="label">Default mode</span>
            <select value={codex.defaultCodexMode} onChange={(e) => setCodex((c) => ({ ...c, defaultCodexMode: e.target.value as CodexMode }))}>
              {CODEX_MODE_OPTIONS.map((mode) => (
                <option key={mode.value} value={mode.value} title={mode.hint}>
                  {mode.label}
                </option>
              ))}
            </select>
            <span className="hint">{CODEX_MODE_OPTIONS.find((m) => m.value === codex.defaultCodexMode)?.hint}</span>
          </label>
        </>
      ) : copilotForm ? (
        <>
          <div className="field">
            <label className="label" htmlFor="default-effort">
              Default effort
            </label>
            <EffortPicker id="default-effort" style="default" list={models} model={values.defaultModel.trim() === '' ? null : values.defaultModel.trim()} value={copilot.defaultEffort} onChange={(effort) => setCopilot((c) => ({ ...c, defaultEffort: effort }))} />
            <span className="hint">How much Copilot thinks before it answers. Default is the model's own choice.</span>
          </div>
          <label className="field">
            <span className="label">Default mode</span>
            <select value={copilot.defaultCopilotMode} onChange={(e) => setCopilot((c) => ({ ...c, defaultCopilotMode: e.target.value as CopilotMode }))}>
              {COPILOT_MODE_OPTIONS.map((mode) => (
                <option key={mode.value} value={mode.value} title={mode.hint}>
                  {mode.label}
                </option>
              ))}
            </select>
            <span className="hint">{COPILOT_MODE_OPTIONS.find((m) => m.value === copilot.defaultCopilotMode)?.hint}</span>
          </label>
        </>
      ) : !hidden.includes('defaultPermissionMode') ? (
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
      ) : null}

      {showsAutoWithoutAsking(providerOfForm) ? (
        <label className="field row">
          <input type="checkbox" role="switch" checked={values.autoWithoutAsking ?? false} onChange={(e) => set('autoWithoutAsking', e.target.checked)} />
          <span>
            <span className="label inline">{AUTO_WITHOUT_ASKING_LABEL}</span>
            <span className="hint block">{AUTO_WITHOUT_ASKING_HINT}</span>
          </span>
        </label>
      ) : null}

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
