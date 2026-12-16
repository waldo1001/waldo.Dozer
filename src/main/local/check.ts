import type { Account, AccountStatus } from '../../shared/contracts'
import { fetchTags, type OllamaDeps } from './ollamaApi'

/**
 * Slice 186a (B5): the status check of a local model account: one `GET /api/tags` with the stored address and token. Reachable and the
 * model listed is `logged_in`; everything else is `error` (never `needs_login`: there is no login, P10).
 */
export async function checkLocalAccount(account: Account, deps: OllamaDeps & { now?: () => Date } = {}): Promise<AccountStatus> {
  const checkedAt = (deps.now?.() ?? new Date()).toISOString()
  const base = { email: null, organization: null, subscriptionType: null, checkedAt, accountChanged: false, warnings: [] as string[] }
  const local = account.local
  if (!local) return { ...base, state: 'error', local: 'unreachable' }
  const tags = await fetchTags(local.baseUrl, local.token, deps)
  if (!tags.ok) return { ...base, state: 'error', local: 'unreachable' }
  return tags.names.includes(local.model) ? { ...base, state: 'logged_in', local: 'reachable' } : { ...base, state: 'error', local: 'model_missing' }
}
