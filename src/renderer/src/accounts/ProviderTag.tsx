import type { Account } from '../../../shared/contracts'
import { CODEX_TAG, COPILOT_TAG, isCodexAccount, isCopilotAccount } from '../../../shared/provider'
import './provider.css'

/** Decision 645: the muted tag `Codex` after the name of a Codex account or of a profile on one. Nothing for a Claude account. */
export function ProviderTag({ account }: { account: Pick<Account, 'provider'> | null | undefined }): React.JSX.Element | null {
  if (isCopilotAccount(account)) return <span className="muted small provider-tag">{COPILOT_TAG}</span>
  return isCodexAccount(account) ? <span className="muted small provider-tag">{CODEX_TAG}</span> : null
}
