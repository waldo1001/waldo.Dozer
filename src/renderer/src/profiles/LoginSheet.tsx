import { useEffect, useRef, useState } from 'react'
import type { AccountStatus, Profile } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { Sheet } from '../shell/Sheet'
import { useShell } from '../shell/ShellProvider'
import { accountSummary } from './account'

type Phase = 'intro' | 'running' | 'confirm' | 'failed' | 'signed_out'

/** Decision 17: browser hint first, streamed CLI output, then the resulting account to confirm or reject. */
export function LoginSheet({ profile, onClose }: { profile: Profile; onClose(): void }): React.JSX.Element {
  const { refresh } = useShell()
  const [phase, setPhase] = useState<Phase>('intro')
  const [output, setOutput] = useState('')
  const [status, setStatus] = useState<AccountStatus | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  const outputRef = useRef<HTMLPreElement>(null)

  useEffect(() => {
    alive.current = true
    const off = api.on('profile:auth-output', ({ profileId, text }) => {
      if (profileId === profile.id) setOutput((current) => current + text)
    })
    return () => {
      alive.current = false
      off()
    }
  }, [profile.id])

  useEffect(() => {
    outputRef.current?.scrollTo({ top: outputRef.current.scrollHeight })
  }, [output])

  async function start(): Promise<void> {
    setPhase('running')
    setOutput('')
    setMessage(null)
    try {
      const result = await api.auth.login(profile.id)
      if (!alive.current) return
      setStatus(result)
      if (result.state === 'logged_in') setPhase('confirm')
      else {
        setMessage(result.warnings[0] ?? 'The login did not finish.')
        setPhase('failed')
      }
    } catch (error) {
      if (!alive.current) return
      setMessage(friendlyError(error))
      setPhase('failed')
    }
  }

  async function confirmRight(): Promise<void> {
    setBusy(true)
    try {
      // The user has looked at the account: a pending "account changed" warning is answered by this too.
      if (status?.accountChanged) await api.auth.acknowledgeAccountChange(profile.id)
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
      await api.auth.logout(profile.id)
      await refresh()
      setPhase('signed_out')
    } catch (error) {
      setMessage(friendlyError(error))
    }
    setBusy(false)
  }

  const summary = accountSummary(status)

  return (
    <Sheet title={`Log in to ${profile.name}`} onClose={onClose} wide>
      {phase === 'intro' || phase === 'signed_out' ? (
        <>
          {phase === 'signed_out' ? <p>Logged out of that account.</p> : null}
          <p>
            The browser decides which account is used. <strong>Sign out of claude.ai in your browser, or use a private window,</strong> if the wrong account is
            signed in there.
          </p>
          <p className="muted">Claude Code opens the sign-in page. When it is done, you confirm which account it is.</p>
          <div className="form-actions">
            <button className="button" onClick={onClose}>
              Cancel
            </button>
            <button className="button primary" onClick={() => void start()}>
              Open the sign-in page
            </button>
          </div>
        </>
      ) : null}

      {phase === 'running' ? (
        <>
          <p>Waiting for the sign-in to finish in your browser…</p>
          <pre className="cli-output" ref={outputRef} aria-label="Sign-in output">
            {output || 'Starting…'}
          </pre>
          <div className="form-actions">
            <button className="button" onClick={onClose}>
              Hide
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
          {status?.accountChanged ? <p className="banner warn">This is a different account than this profile used before.</p> : null}
          <p className="muted">Is that the account you meant for {profile.name}?</p>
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
            <button className="button primary" onClick={() => void start()}>
              Try again
            </button>
          </div>
        </>
      ) : null}
    </Sheet>
  )
}
