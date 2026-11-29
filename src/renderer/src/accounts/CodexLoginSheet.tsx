import { useEffect, useRef, useState } from 'react'
import type { Account, AccountStatus } from '../../../shared/contracts'
import { extractSignInUrl } from '../../../shared/loginUrl'
import { api } from '../lib/api'
import { offTitle } from '../remote/remoteModel'
import { useRemote } from '../remote/useRemote'
import { friendlyError } from '../shell/errors'
import { Sheet } from '../shell/Sheet'
import { useShell } from '../shell/ShellProvider'
import { codexConfirmLine, codexLoginOutcome, type CodexLoginPhase } from './codexLogin'

/**
 * Slice 66b, B10, P9: the three steps of the Claude login sheet (warning, waiting with the address, confirm) for a Codex
 * account, without the code field and the output box. Main opens the browser (B4.5); the address is also shown here.
 */
export function CodexLoginSheet({ account, onClose }: { account: Account; onClose(): void }): React.JSX.Element {
  const { refresh } = useShell()
  // Slice 122e (P9, P22): a login happens on the host itself; while the window shows a host these buttons are off.
  const { status: remoteStatus } = useRemote()
  const offText = offTitle(remoteStatus)
  const [phase, setPhase] = useState<CodexLoginPhase>('intro')
  const [output, setOutput] = useState('')
  const [status, setStatus] = useState<AccountStatus | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  const alive = useRef(true)
  /** True from the click on "Open the sign-in page" until the login settles: one start, one login (main is single flight too). */
  const loginRunning = useRef(false)

  useEffect(() => {
    alive.current = true
    const off = api.on('account:auth-output', ({ accountId, text }) => {
      if (accountId === account.id) setOutput((current) => current + text)
    })
    return () => {
      alive.current = false
      off()
      // Closing the sheet while a login runs cancels it: no login outlives its sheet.
      if (loginRunning.current) {
        loginRunning.current = false
        void api.accounts.cancelLogin(account.id).catch(() => undefined)
      }
    }
  }, [account.id])

  async function start(): Promise<void> {
    if (loginRunning.current) return
    loginRunning.current = true
    setPhase('running')
    setOutput('')
    setCopied(null)
    setMessage(null)
    try {
      const result = await api.accounts.login(account.id)
      loginRunning.current = false
      if (!alive.current) return
      setCancelling(false)
      const outcome = codexLoginOutcome(result)
      if (outcome.phase === 'confirm') setStatus(result)
      setMessage(outcome.message)
      setPhase(outcome.phase)
    } catch (error) {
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
      // The pending login() settles as cancelled and start() moves the sheet back to the intro.
      await api.accounts.cancelLogin(account.id)
    } catch (error) {
      setCancelling(false)
      setMessage(friendlyError(error))
    }
  }

  async function copyUrl(url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url)
      setCopied('yes')
    } catch {
      setCopied('failed')
    }
  }

  async function confirmRight(): Promise<void> {
    setBusy(true)
    try {
      // The user has looked at the account: a pending "account changed" warning is answered by this too.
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

  const signInUrl = extractSignInUrl(output)
  const confirmLine = status ? codexConfirmLine(status) : null

  return (
    <Sheet title={`Log in to ${account.label}`} onClose={onClose} wide>
      {offText !== null ? <p className="muted">Log in on {remoteStatus.name ?? 'the host'} itself.</p> : null}
      {phase === 'intro' || phase === 'signed_out' ? (
        <>
          {phase === 'signed_out' ? <p>Logged out of that account.</p> : null}
          {phase === 'intro' && message ? <p className="muted">{message}</p> : null}
          <p>
            The browser decides which account is used. <strong>Sign out of chatgpt.com in your browser, or use a private window,</strong> if the wrong account is
            signed in there.
          </p>
          <p className="muted">Close any sign-in window of the ChatGPT app first: Codex logins share one port and cancel each other.</p>
          <div className="form-actions">
            <button className="button" onClick={onClose}>
              Cancel
            </button>
            <button className="button primary" disabled={offText !== null} title={offText ?? undefined} onClick={() => void start()}>
              Open the sign-in page
            </button>
          </div>
        </>
      ) : null}

      {phase === 'running' ? (
        <>
          <p>Waiting for the sign-in to finish in your browser…</p>
          {signInUrl ? (
            <div className="signin-url-row">
              <span className="hint">Sign-in address, to open in another browser:</span>
              <div className="signin-url">
                <code aria-label="Sign-in address">{signInUrl}</code>
                <button type="button" className="button" onClick={() => void copyUrl(signInUrl)}>
                  {copied === 'yes' ? 'Copied' : 'Copy'}
                </button>
              </div>
              {copied === 'failed' ? <span className="field-error">Could not copy. Select the address and copy it yourself.</span> : null}
            </div>
          ) : null}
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
            <strong>{confirmLine.email}</strong>
            {confirmLine.detail ? <span className="muted">{confirmLine.detail}</span> : null}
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
            <button className="button primary" disabled={offText !== null} title={offText ?? undefined} onClick={() => void start()}>
              Try again
            </button>
          </div>
        </>
      ) : null}
    </Sheet>
  )
}
