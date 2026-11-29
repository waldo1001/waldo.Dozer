import { useEffect, useRef, useState } from 'react'
import type { Account, AccountStatus } from '../../../shared/contracts'
import { extractSignInUrl } from '../../../shared/loginUrl'
import { api } from '../lib/api'
import { offTitle } from '../remote/remoteModel'
import { useRemote } from '../remote/useRemote'
import { friendlyError } from '../shell/errors'
import { Sheet } from '../shell/Sheet'
import { useShell } from '../shell/ShellProvider'
import { accountSummary } from './summary'

const LOGIN_CODE_MAX = 512

type Phase = 'intro' | 'running' | 'confirm' | 'failed' | 'signed_out'

/** Decision 17: browser hint first, streamed CLI output, then the resulting account to confirm or reject. */
export function LoginSheet({ account, onClose }: { account: Account; onClose(): void }): React.JSX.Element {
  const { refresh } = useShell()
  // Slice 122e (P9, P22): a login happens on the host itself; while the window shows a host these buttons are off.
  const { status: remoteStatus } = useRemote()
  const offText = offTitle(remoteStatus)
  const [phase, setPhase] = useState<Phase>('intro')
  const [output, setOutput] = useState('')
  const [status, setStatus] = useState<AccountStatus | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const [codeNote, setCodeNote] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  const alive = useRef(true)
  /** True from the click on "Open the sign-in page" until the login settles: one start, one process (main is single flight too). */
  const loginRunning = useRef(false)
  const outputRef = useRef<HTMLPreElement>(null)

  useEffect(() => {
    alive.current = true
    const off = api.on('account:auth-output', ({ accountId, text }) => {
      if (accountId === account.id) setOutput((current) => current + text)
    })
    return () => {
      alive.current = false
      off()
      // Closing the sheet (Escape, backdrop, another account's login) while a login runs cancels it: no login outlives its sheet.
      if (loginRunning.current) {
        loginRunning.current = false
        void api.accounts.cancelLogin(account.id).catch(() => undefined)
      }
    }
  }, [account.id])

  useEffect(() => {
    outputRef.current?.scrollTo({ top: outputRef.current.scrollHeight })
  }, [output])

  async function start(): Promise<void> {
    if (loginRunning.current) return
    loginRunning.current = true
    setPhase('running')
    setOutput('')
    setCode('')
    setCodeNote(null)
    setCopied(null)
    setMessage(null)
    try {
      const result = await api.accounts.login(account.id)
      loginRunning.current = false
      if (!alive.current) return
      setCancelling(false)
      if (result.cancelled) {
        setMessage('Login cancelled.')
        setPhase('intro')
        return
      }
      setStatus(result)
      if (result.state === 'logged_in') setPhase('confirm')
      else {
        setMessage(result.warnings[0] ?? 'The login did not finish.')
        setPhase('failed')
      }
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
      setCodeNote(friendlyError(error))
    }
  }

  async function submitCode(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    setCodeNote(null)
    try {
      await api.accounts.submitLoginCode(account.id, code)
      setCode('')
      setCodeNote('Code sent. Waiting for the sign-in to finish…')
    } catch (error) {
      setCodeNote(friendlyError(error))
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

  const summary = accountSummary(status)
  const signInUrl = extractSignInUrl(output)

  return (
    <Sheet title={`Log in to ${account.label}`} onClose={onClose} wide>
      {offText !== null ? <p className="muted">Log in on {remoteStatus.name ?? 'the host'} itself.</p> : null}
      {phase === 'intro' || phase === 'signed_out' ? (
        <>
          {phase === 'signed_out' ? <p>Logged out of that account.</p> : null}
          {phase === 'intro' && message ? <p className="muted">{message}</p> : null}
          <p>
            The browser decides which account is used. <strong>Sign out of claude.ai in your browser, or use a private window,</strong> if the wrong account is
            signed in there.
          </p>
          <p className="muted">Claude Code opens the sign-in page. When it is done, you confirm which account it is.</p>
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
          <pre className="cli-output" ref={outputRef} aria-label="Sign-in output">
            {output || 'Starting…'}
          </pre>
          <form className="field" onSubmit={(e) => void submitCode(e)}>
            <label className="label" htmlFor="login-code">
              Paste code
            </label>
            <div className="signin-url">
              <input
                id="login-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Code from the browser"
                autoComplete="off"
                spellCheck={false}
                maxLength={LOGIN_CODE_MAX + 40}
                disabled={cancelling}
              />
              <button type="submit" className="button" disabled={cancelling || code.trim().length === 0}>
                Send code
              </button>
            </div>
            <span className="hint">Only needed if the browser shows a code instead of returning here.</span>
            {codeNote ? <span className="hint">{codeNote}</span> : null}
          </form>
          <div className="form-actions">
            <button className="button" onClick={() => void cancel()} disabled={cancelling}>
              {cancelling ? 'Cancelling…' : 'Cancel'}
            </button>
          </div>
        </>
      ) : null}

      {phase === 'confirm' ? (
        <>
          <p>Signed in as:</p>
          <div className="account-confirm">
            {summary.kind === 'details' ? (
              <>
                <strong>{summary.email ?? 'Email not reported'}</strong>
                <span className="muted">{[summary.organization, summary.subscription].filter(Boolean).join(' · ') || 'No organization reported'}</span>
              </>
            ) : summary.kind === 'not_reported' ? (
              <>
                <strong>Account details not reported</strong>
                <span className="muted">{summary.subscription ?? 'Logged in'}</span>
              </>
            ) : null}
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
          {output ? (
            <pre className="cli-output" aria-label="Sign-in output">
              {output}
            </pre>
          ) : null}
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
