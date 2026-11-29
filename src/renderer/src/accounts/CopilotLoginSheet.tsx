import { useEffect, useRef, useState } from 'react'
import type { Account, AccountStatus } from '../../../shared/contracts'
import { extractSignInUrl } from '../../../shared/loginUrl'
import { api } from '../lib/api'
import { offTitle } from '../remote/remoteModel'
import { useRemote } from '../remote/useRemote'
import { friendlyError } from '../shell/errors'
import { Sheet } from '../shell/Sheet'
import { useShell } from '../shell/ShellProvider'
import { copilotConfirmLine, copilotLoginOutcome, deviceCodeOf, type CopilotLoginPhase } from './copilotLogin'
import './provider.css'

const DEVICE_PAGE = 'https://github.com/login/device'

/**
 * Slice 70b, B10, P5, P8: the sheet of the Codex login (warning, waiting with the address, confirm) for a Copilot account, plus
 * `Use a code instead`: main cancels a running browser login and starts the device-code login; the code arrives as `account:auth-output`.
 */
export function CopilotLoginSheet({ account, onClose }: { account: Account; onClose(): void }): React.JSX.Element {
  const { refresh } = useShell()
  // Slice 122e (P9, P22): a login happens on the host itself; while the window shows a host these buttons are off.
  const { status: remoteStatus } = useRemote()
  const offText = offTitle(remoteStatus)
  const [phase, setPhase] = useState<CopilotLoginPhase>('intro')
  const [mode, setMode] = useState<'browser' | 'code'>('browser')
  const [output, setOutput] = useState('')
  const [status, setStatus] = useState<AccountStatus | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [copied, setCopied] = useState<'url' | 'code' | 'failed' | null>(null)
  const alive = useRef(true)
  /** True from a click on a start button until its login settles: no login outlives its sheet. */
  const loginRunning = useRef(false)
  /** Counts the logins this sheet started; the result of one that a newer call replaced (browser -> code) is ignored. */
  const generation = useRef(0)

  useEffect(() => {
    alive.current = true
    const off = api.on('account:auth-output', ({ accountId, text }) => {
      if (accountId === account.id) setOutput((current) => current + text)
    })
    return () => {
      alive.current = false
      off()
      if (loginRunning.current) {
        loginRunning.current = false
        void api.accounts.cancelLogin(account.id).catch(() => undefined)
      }
    }
  }, [account.id])

  /** B10.1: `Open the sign-in page` and `Try again` start the browser login; `Use a code instead` the device-code login. */
  async function start(next: 'browser' | 'code'): Promise<void> {
    if (loginRunning.current && next === 'browser') return
    const mine = ++generation.current
    loginRunning.current = true
    setMode(next)
    setPhase('running')
    setOutput('')
    setCopied(null)
    setMessage(null)
    try {
      const result = next === 'code' ? await api.accounts.loginWithCode(account.id) : await api.accounts.login(account.id)
      if (mine !== generation.current) return // replaced by a newer login: that call owns the sheet now
      loginRunning.current = false
      if (!alive.current) return
      setCancelling(false)
      const outcome = copilotLoginOutcome(result)
      if (outcome.phase === 'confirm') setStatus(result)
      setMessage(outcome.message)
      setPhase(outcome.phase)
    } catch (error) {
      if (mine !== generation.current) return
      loginRunning.current = false
      if (!alive.current) return
      setCancelling(false)
      setMessage(friendlyError(error))
      setPhase('failed')
    }
  }

  async function cancel(): Promise<void> {
    setCancelling(true)
    try {
      // The pending call settles as cancelled and start() moves the sheet back to the intro.
      await api.accounts.cancelLogin(account.id)
    } catch (error) {
      setCancelling(false)
      setMessage(friendlyError(error))
    }
  }

  async function copy(text: string, what: 'url' | 'code'): Promise<void> {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
    } catch {
      setCopied('failed')
    }
  }

  async function confirmRight(): Promise<void> {
    setBusy(true)
    try {
      if (status?.accountChanged) await api.accounts.acknowledgeAccountChange(account.id)
      await refresh()
      onClose()
    } catch (error) {
      setMessage(friendlyError(error))
      setBusy(false)
    }
  }

  async function wrongAccount(): Promise<void> {
    setBusy(true)
    setMessage(null)
    try {
      await api.accounts.logout(account.id)
      await refresh()
      setPhase('signed_out')
    } catch (error) {
      setMessage(friendlyError(error))
    }
    setBusy(false)
  }

  const signInUrl = extractSignInUrl(mode === 'browser' ? output : '')
  const code = mode === 'code' ? deviceCodeOf(output) : null
  const confirmLine = status ? copilotConfirmLine(status) : null

  const intro = (
    <>
      <p>
        The browser decides which GitHub account is used. <strong>Sign out of github.com in your browser, or use a private window,</strong> if the wrong account is
        signed in there.
      </p>
      <p className="muted">Only one Copilot login runs at a time.</p>
    </>
  )

  return (
    <Sheet title={`Log in to ${account.label}`} onClose={onClose} wide>
      {offText !== null ? <p className="muted">Log in on {remoteStatus.name ?? 'the host'} itself.</p> : null}
      {phase === 'intro' || phase === 'signed_out' ? (
        <>
          {phase === 'signed_out' ? <p>Logged out of that account.</p> : null}
          {phase === 'intro' && message ? <p className="muted">{message}</p> : null}
          {intro}
          <div className="form-actions">
            <button className="button" onClick={onClose}>
              Cancel
            </button>
            <button className="button" disabled={offText !== null} title={offText ?? undefined} onClick={() => void start('code')}>
              Use a code instead
            </button>
            <button className="button primary" disabled={offText !== null} title={offText ?? undefined} onClick={() => void start('browser')}>
              Open the sign-in page
            </button>
          </div>
        </>
      ) : null}

      {phase === 'running' && mode === 'browser' ? (
        <>
          <p>Waiting for the sign-in to finish in your browser…</p>
          {signInUrl ? (
            <div className="signin-url-row">
              <span className="hint">Sign-in address, to open in another browser:</span>
              <div className="signin-url">
                <code aria-label="Sign-in address">{signInUrl}</code>
                <button type="button" className="button" onClick={() => void copy(signInUrl, 'url')}>
                  {copied === 'url' ? 'Copied' : 'Copy'}
                </button>
              </div>
              {copied === 'failed' ? <span className="field-error">Could not copy. Select the address and copy it yourself.</span> : null}
            </div>
          ) : null}
          {message ? <p className="hint">{message}</p> : null}
          <div className="form-actions">
            <button className="button" onClick={() => void start('code')} disabled={cancelling}>
              Use a code instead
            </button>
            <button className="button" onClick={() => void cancel()} disabled={cancelling}>
              {cancelling ? 'Cancelling…' : 'Cancel'}
            </button>
          </div>
        </>
      ) : null}

      {phase === 'running' && mode === 'code' ? (
        <>
          {code ? (
            <>
              <p>Enter this code at github.com/login/device:</p>
              <div className="signin-url">
                <code aria-label="Device code" className="device-code">
                  {code}
                </code>
                <button type="button" className="button" onClick={() => void copy(code, 'code')}>
                  {copied === 'code' ? 'Copied' : 'Copy'}
                </button>
                <a className="button" href={DEVICE_PAGE} target="_blank" rel="noreferrer noopener">
                  Open github.com/login/device
                </a>
              </div>
              {copied === 'failed' ? <span className="field-error">Could not copy. Select the code and copy it yourself.</span> : null}
            </>
          ) : (
            <p>Getting a code from GitHub…</p>
          )}
          <p className="muted">Waiting for GitHub…</p>
          {message ? <p className="hint">{message}</p> : null}
          <div className="form-actions">
            <button className="button" onClick={() => void cancel()} disabled={cancelling}>
              {cancelling ? 'Cancelling…' : 'Cancel'}
            </button>
          </div>
        </>
      ) : null}

      {phase === 'confirm' && confirmLine ? (
        <>
          <p>Signed in as:</p>
          <div className="account-confirm">
            <strong>{confirmLine.login}</strong>
            <span className="muted">{confirmLine.detail}</span>
          </div>
          {status?.accountChanged ? <p className="banner warn">This is a different login than this account used before.</p> : null}
          <p className="muted">Is that the login you meant for {account.label}?</p>
          {message ? (
            <p className="form-error" role="alert">
              {message}
            </p>
          ) : null}
          <div className="form-actions">
            <button className="button" onClick={() => void wrongAccount()} disabled={busy}>
              Wrong account, log out
            </button>
            <button className="button primary" onClick={() => void confirmRight()} disabled={busy}>
              That's right
            </button>
          </div>
        </>
      ) : null}

      {phase === 'failed' ? (
        <>
          <p className="form-error" role="alert">
            {message}
          </p>
          <div className="form-actions">
            <button className="button" onClick={onClose}>
              Close
            </button>
            <button className="button" disabled={offText !== null} title={offText ?? undefined} onClick={() => void start('code')}>
              Use a code instead
            </button>
            <button className="button primary" disabled={offText !== null} title={offText ?? undefined} onClick={() => void start('browser')}>
              Try again
            </button>
          </div>
        </>
      ) : null}
    </Sheet>
  )
}
