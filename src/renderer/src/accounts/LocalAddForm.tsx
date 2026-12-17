import { useEffect, useState } from 'react'
import type { Account, LocalModelsResult } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { CONTEXT_WINDOW_ERROR, CONTEXT_WINDOW_HINT, DEFAULT_CONTEXT_WINDOW, DEFAULT_LOCAL_TOKEN, addButton, canAskServer, enterBlocked, modelRows, parseContextWindow, toggleChecked } from './localAdd'
import { TokenField } from './TokenField'
import './provider.css'

export interface LocalAddViewProps {
  address: string
  token: string
  contextWindow: string
  /** False when `localCompact()` says no variable sets the window: the field is hidden (B9.2). */
  showContext: boolean
  contextError: string | null
  asking: boolean
  result: LocalModelsResult | null
  checked: string[]
  busy: boolean
  failure: string | null
  onAddress(next: string): void
  onToken(next: string): void
  onContext(next: string): void
  onGetModels(): void
  onToggle(name: string): void
  onSubmit(): void
  onCancel(): void
}

/** B9.2, B9.3, B9.4: the fields of the Local model type of the Add account sheet. No `<form>` element: the profile form holds one too. */
export function LocalAddFormView(props: LocalAddViewProps): React.JSX.Element {
  const { address, token, contextWindow, showContext, contextError, asking, result, checked, busy, failure } = props
  const rows = result?.ok ? modelRows(result.models, checked) : []
  const button = addButton(rows.filter((r) => r.checked).length)
  return (
    <div
      className="local-add"
      onKeyDown={(e) => {
        if (enterBlocked(e.key, (e.target as HTMLElement).tagName)) e.preventDefault() // inside the profile form (B9.5), Enter would submit it
      }}
    >
      <label className="field">
        <span className="label">Address</span>
        <input
          value={address}
          onChange={(e) => props.onAddress(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              props.onGetModels()
            }
          }}
          autoFocus
          placeholder="http://waldomacmini2:11434"
          spellCheck={false}
        />
        {result && !result.ok ? <span className="field-error">{result.message}</span> : null}
      </label>

      <div className="field">
        <span className="label">Token</span>
        <TokenField value={token} onChange={props.onToken} />
        <span className="hint">Sent to your server as a bearer token. Ollama accepts any text; the default is {DEFAULT_LOCAL_TOKEN}.</span>
      </div>

      {showContext ? (
        <label className="field">
          <span className="label">Context window (tokens)</span>
          <input className="number-input" value={contextWindow} onChange={(e) => props.onContext(e.target.value)} inputMode="numeric" />
          <span className="hint">{CONTEXT_WINDOW_HINT}</span>
          {contextError ? <span className="field-error">{contextError}</span> : null}
        </label>
      ) : null}

      <div className="field">
        <button type="button" className="button" onClick={props.onGetModels} disabled={asking || busy || !canAskServer(address, token)}>
          Get models
        </button>
        {asking ? <span className="muted small">Asking the server…</span> : null}
      </div>

      {result?.ok ? (
        <fieldset className="checks" aria-label="Models">
          <legend className="label">Models on {result.host}</legend>
          {rows.length === 0 ? <span className="muted small">The server lists no models.</span> : null}
          {rows.map((row) => (
            <label key={row.name} className="check local-model-row" title={row.note ?? undefined}>
              <input type="checkbox" checked={row.checked} disabled={row.disabled || busy} onChange={() => props.onToggle(row.name)} />
              <code>{row.name}</code>
              {row.note ? <span className="muted small">{row.note}</span> : null}
            </label>
          ))}
          <span className="hint">One account per checked model.</span>
        </fieldset>
      ) : null}

      {failure ? (
        <p className="form-error" role="alert">
          {failure}
        </p>
      ) : null}
      <div className="form-actions">
        <button type="button" className="button" onClick={props.onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="button primary" onClick={props.onSubmit} disabled={button.disabled || busy}>
          {busy ? 'Adding…' : button.text}
        </button>
      </div>
    </div>
  )
}

/**
 * The Local model part of the Add account sheet and of the inline Add account of the profile form (B9, B9.5). Get models asks the server
 * (`accounts.localModels`); the submit button creates one account per checked model (`accounts.createLocal`) and hands them to `onDone`.
 */
export function LocalAddForm({ onDone, onCancel }: { onDone(created: Account[]): void; onCancel(): void }): React.JSX.Element {
  const [address, setAddress] = useState('')
  const [token, setToken] = useState(DEFAULT_LOCAL_TOKEN)
  const [contextWindow, setContextWindow] = useState(String(DEFAULT_CONTEXT_WINDOW))
  const [showContext, setShowContext] = useState(true)
  const [asking, setAsking] = useState(false)
  const [result, setResult] = useState<LocalModelsResult | null>(null)
  const [checked, setChecked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [contextError, setContextError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    api.accounts.localCompact().then(
      (shown) => live && setShowContext(shown),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])

  async function getModels(): Promise<void> {
    if (asking || !canAskServer(address, token)) return
    setAsking(true)
    setResult(null)
    setChecked([])
    setFailure(null)
    try {
      setResult(await api.accounts.localModels({ baseUrl: address.trim(), token }))
    } catch (error) {
      setFailure(friendlyError(error))
    }
    setAsking(false)
  }

  async function submit(): Promise<void> {
    if (busy || !result?.ok) return
    const tokens = showContext ? parseContextWindow(contextWindow) : DEFAULT_CONTEXT_WINDOW
    if (tokens === null) {
      setContextError(CONTEXT_WINDOW_ERROR)
      return
    }
    setContextError(null)
    setBusy(true)
    setFailure(null)
    try {
      const created = await api.accounts.createLocal({ baseUrl: address.trim(), token, contextWindow: tokens, models: checked })
      onDone(created)
    } catch (error) {
      setFailure(friendlyError(error))
      setBusy(false)
    }
  }

  return (
    <LocalAddFormView
      address={address}
      token={token}
      contextWindow={contextWindow}
      showContext={showContext}
      contextError={contextError}
      asking={asking}
      result={result}
      checked={checked}
      busy={busy}
      failure={failure}
      onAddress={(next) => {
        setAddress(next)
        setResult(null) // an answer belongs to the address it was asked for
        setChecked([])
      }}
      onToken={(next) => {
        setToken(next)
        setResult(null)
        setChecked([])
      }}
      onContext={setContextWindow}
      onGetModels={() => void getModels()}
      onToggle={(name) => {
        if (result?.ok) setChecked((current) => toggleChecked(result.models, current, name))
      }}
      onSubmit={() => void submit()}
      onCancel={onCancel}
    />
  )
}
