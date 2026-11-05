import type { AccountStatus, Profile } from '../../../shared/contracts'
import { accountSummary } from './account'

function formatChecked(iso: string | null | undefined): string {
  if (!iso) return 'not yet'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? 'not yet' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export interface AccountCardProps {
  profile: Profile
  status: AccountStatus | null
  checking: boolean
  error: string | null
  onLogin(): void
  onLogout(): void
  onCheck(): void
  loggingOut: boolean
}

export function AccountCard({ profile, status, checking, error, onLogin, onLogout, onCheck, loggingOut }: AccountCardProps): React.JSX.Element {
  const summary = accountSummary(status)
  const loggedIn = status?.state === 'logged_in'
  const checkedAt = status?.checkedAt ?? profile.lastAuthCheckedAt
  return (
    <section className="card" aria-label="Account">
      <div className="card-head">
        <h3>Account</h3>
        <div className="card-actions">
          <button className="button" onClick={onCheck} disabled={checking}>
            {checking ? 'Checking…' : 'Check now'}
          </button>
          {loggedIn ? (
            <button className="button" onClick={onLogout} disabled={loggingOut}>
              {loggingOut ? 'Logging out…' : 'Log out'}
            </button>
          ) : (
            <button className="button primary" onClick={onLogin}>
              Log in
            </button>
          )}
        </div>
      </div>

      {summary.kind === 'details' ? (
        <dl className="facts">
          <dt>Email</dt>
          <dd>{summary.email ?? <span className="muted">Not reported</span>}</dd>
          <dt>Organization</dt>
          <dd>{summary.organization ?? <span className="muted">Not reported</span>}</dd>
          {summary.subscription ? (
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
        <p className="account-line warn-text">Needs login. Running sessions are not affected, new ones cannot start until you log in.</p>
      ) : summary.kind === 'failed' ? (
        <p className="account-line bad-text">The last check failed.</p>
      ) : (
        <p className="muted">{checking ? 'Checking the account…' : 'Not checked yet.'}</p>
      )}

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
