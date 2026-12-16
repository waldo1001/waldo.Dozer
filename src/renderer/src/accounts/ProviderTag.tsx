import type { Account } from '../../../shared/contracts'
import { CODEX_TAG, COPILOT_TAG, LOCAL_TAG, isCodexAccount, isCopilotAccount, isLocalAccount } from '../../../shared/provider'
import './provider.css'

/** Decision 645: the muted tag `Codex` (`Copilot`, slice 186: `Local`) after the name of a Codex account or of a profile on one. Nothing for a Claude account. */
export function ProviderTag({ account }: { account: Pick<Account, 'provider'> | null | undefined }): React.JSX.Element | null {
  if (isCopilotAccount(account)) return <span className="muted small provider-tag">{COPILOT_TAG}</span>
  if (isLocalAccount(account)) return <span className="muted small provider-tag">{LOCAL_TAG}</span>
  return isCodexAccount(account) ? <span className="muted small provider-tag">{CODEX_TAG}</span> : null
}
