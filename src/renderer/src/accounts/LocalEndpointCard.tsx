import { useEffect, useState } from 'react'
import type { Account, AccountStatus, LocalCheck } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { useShell } from '../shell/ShellProvider'
import { CONTEXT_WINDOW_ERROR, CONTEXT_WINDOW_HINT, localChanges } from './localAdd'
import { TokenField } from './TokenField'
import './provider.css'

export { tokenInputType } from './TokenField'

const two = (n: number): string => String(n).padStart(2, '0')

/** `HH:MM` in the local time zone; empty for a time that does not parse. */
function clock(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : `${two(date.getHours())}:${two(date.getMinutes())}`
}

/** B10.2: the status line of the Endpoint card. */
export function localStatusLine(check: LocalCheck | null | undefined, checkedAt: string | null | undefined): string {
  const time = clock(checkedAt)
  const checked = time === '' ? '' : ` · checked ${time}`
  if (check === 'reachable') return `Reachable${checked}`
  if (check === 'model_missing') return 'The server no longer has this model.'
  if (check === 'unreachable') return `No answer from the server${checked}`
  return 'Not checked yet.'
}

export interface LocalEndpointCardViewProps {
  model: string
  address: string
  token: string
  contextWindow: string
  showContext: boolean
  contextError: string | null
  check: LocalCheck | null | undefined
  checkedAt: string | null | undefined
  checking: boolean
  saving: boolean
  dirty: boolean
  error: string | null
  onAddress(next: string): void
  onToken(next: string): void
  onContext(next: string): void
  onCheck(): void
  onSave(): void
}

/** B10.2: Model (read only, P11), Address, Token, Context window, the status line, Check now and Save. */
export function LocalEndpointCardView(props: LocalEndpointCardViewProps): React.JSX.Element {
  const tone = props.check === 'reachable' ? 'ok-text' : props.check === undefined || props.check === null ? 'muted' : 'warn-text'
  return (
    <section className="card" aria-label="Server">
      <div className="card-head">
        <h3>Server</h3>
        <div className="card-actions">
          <button className="button" onClick={props.onCheck} disabled={props.checking}>
            {props.checking ? 'Checking…' : 'Check now'}
          </button>
          <button className="button primary" onClick={props.onSave} disabled={!props.dirty || props.saving}>
            {props.saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
      <dl className="facts">
        <dt>Model</dt>
        <dd>
          <code>{props.model}</code> <span className="muted small">fixed for this account; add another account for another model</span>
        </dd>
      </dl>
      <label className="field">
        <span className="label">Address</span>
        <input value={props.address} onChange={(e) => props.onAddress(e.target.value)} placeholder="http://waldomacmini2:11434" spellCheck={false} />
      </label>
      <div className="field">
        <span className="label">Token</span>
        <TokenField value={props.token} onChange={props.onToken} />
      </div>
      {props.showContext ? (
        <label className="field">
          <span className="label">Context window (tokens)</span>
          <input className="number-input" value={props.contextWindow} onChange={(e) => props.onContext(e.target.value)} inputMode="numeric" />
          <span className="hint">{CONTEXT_WINDOW_HINT}</span>
          {props.contextError ? <span className="field-error">{props.contextError}</span> : null}
        </label>
      ) : null}
      <p className={`account-line ${tone}`}>{localStatusLine(props.check, props.checkedAt)}</p>
      <p className="muted small">Running sessions keep their old values until they restart.</p>
      {props.error ? (
        <p className="form-error" role="alert">
          {props.error}
        </p>
      ) : null}
    </section>
  )
}

/** The Endpoint card of the account screen of a local model account (B10.1, B10.2). */
export function LocalEndpointCard({ account, status, checking, error, onCheck }: { account: Account; status: AccountStatus | null; checking: boolean; error: string | null; onCheck(): void }): React.JSX.Element {
  const { refresh } = useShell()
  const saved = account.local
  const [address, setAddress] = useState(saved?.baseUrl ?? '')
  const [token, setToken] = useState(saved?.token ?? '')
  const [contextWindow, setContextWindow] = useState(String(saved?.contextWindow ?? ''))
  const [showContext, setShowContext] = useState(true)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [contextError, setContextError] = useState<string | null>(null)

  // A saved change (or a change from another window) refills the fields.
  useEffect(() => {
    setAddress(saved?.baseUrl ?? '')
    setToken(saved?.token ?? '')
    setContextWindow(String(saved?.contextWindow ?? ''))
  }, [saved?.baseUrl, saved?.token, saved?.contextWindow, account.id])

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

  const changes = saved ? localChanges(saved, { address, token, contextWindow }) : {}
  const dirty = changes !== null && Object.keys(changes).length > 0

  async function save(): Promise<void> {
    if (!saved || saving) return
    if (changes === null) {
      setContextError(CONTEXT_WINDOW_ERROR)
      return
    }
    setContextError(null)
    setSaving(true)
    setFailure(null)
    try {
      await api.accounts.updateLocal(account.id, changes)
      await refresh()
      onCheck() // updateLocal ran one check; the live status of the window follows
    } catch (e) {
      setFailure(friendlyError(e))
    }
    setSaving(false)
  }

  return (
    <LocalEndpointCardView
      model={saved?.model ?? ''}
      address={address}
      token={token}
      contextWindow={contextWindow}
      showContext={showContext}
      contextError={changes === null && contextWindow !== '' ? CONTEXT_WINDOW_ERROR : contextError}
      check={status?.local ?? account.lastLocalCheck}
      checkedAt={status?.checkedAt ?? account.lastAuthCheckedAt}
      checking={checking}
      saving={saving}
      dirty={dirty}
      error={failure ?? error}
      onAddress={setAddress}
      onToken={setToken}
      onContext={setContextWindow}
      onCheck={onCheck}
      onSave={() => void save()}
    />
  )
}
