import type { Account, AccountStatus } from '../../../shared/contracts'
import { isCodexAccount, isCopilotAccount } from '../../../shared/provider'
import { accountSummary } from './summary'

function formatChecked(iso: string | null | undefined): string {
  if (!iso) return 'not yet'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? 'not yet' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export interface AccountCardProps {
  account: Account
  status: AccountStatus | null
  checking: boolean
  error: string | null
  onLogin(): void
  onLogout(): void
  onCheck(): void
  loggingOut: boolean
  /** Slice 122e (P9, P22): the text of `offTitle()` while the window shows a host: Log in and Log out are disabled with it, and `offNote` says where to log in. */
  offTitle?: string | null
  offNote?: string | null
}

export function AccountCard({ account, status, checking, error, onLogin, onLogout, onCheck, loggingOut, offTitle = null, offNote = null }: AccountCardProps): React.JSX.Element {
  const summary = accountSummary(status)
  const loggedIn = status?.state === 'logged_in'
  const copilot = isCopilotAccount(account)
  const checkedAt = status?.checkedAt ?? account.lastAuthCheckedAt
  return (
    <section className="card" aria-label="Login">
      <div className="card-head">
        <h3>Login</h3>
        <div className="card-actions">
          <button className="button" onClick={onCheck} disabled={checking}>
            {checking ? 'Checking…' : 'Check now'}
          </button>
          {loggedIn ? (
            <button className="button" onClick={onLogout} disabled={loggingOut || offTitle !== null} title={offTitle ?? undefined}>
              {loggingOut ? 'Logging out…' : 'Log out'}
            </button>
          ) : (
            <button className="button primary" onClick={onLogin} disabled={offTitle !== null} title={offTitle ?? undefined}>
              Log in
            </button>
          )}
        </div>
      </div>

      {summary.kind === 'details' ? (
        <dl className="facts">
          <dt>{copilot ? 'GitHub login' : 'Email'}</dt>
          <dd>{copilot ? (summary.email ? `@${summary.email}` : <span className="muted">Not reported</span>) : (summary.email ?? <span className="muted">Not reported</span>)}</dd>
          {!copilot && (summary.organization !== null || !isCodexAccount(account)) ? (
            <>
              <dt>Organization</dt>
              <dd>{summary.organization ?? <span className="muted">Not reported</span>}</dd>
            </>
          ) : null}
          {summary.subscription && !copilot ? (
            <>
              <dt>Subscription</dt>
              <dd>{summary.subscription}</dd>
            </>
          ) : null}
        </dl>
      ) : summary.kind === 'not_reported' ? (
        <>
          <p className="account-line">Logged in</p>
          <p className="muted" data-testid="account-not-reported">
            Account details not reported
          </p>
          {summary.subscription ? (
            <dl className="facts">
              <dt>Subscription</dt>
              <dd>{summary.subscription}</dd>
            </dl>
          ) : null}
        </>
      ) : summary.kind === 'signed_out' ? (
        <p className="account-line warn-text">Needs login. Running sessions are not affected; log in to start new ones on this account.</p>
      ) : summary.kind === 'failed' ? (
        <p className="account-line bad-text">The last check failed.</p>
      ) : (
        <p className="muted">{checking ? 'Checking the account…' : 'Not checked yet.'}</p>
      )}

      {offNote !== null ? <p className="muted small">{offNote}</p> : null}
      <p className="muted small">Last checked {formatChecked(checkedAt)}</p>
      {status?.warnings.length ? (
        <ul className="warnings">
          {status.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
