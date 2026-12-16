import { randomUUID } from 'node:crypto'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import type { Account, AccountId, UsageWindow } from '../../shared/contracts'
import { isCodexAccount, isCopilotAccount, isLocalAccount } from '../../shared/provider'
import type { CodexConnection } from '../codex/connection'
import type { CopilotAccountClient } from '../copilot/connection'
import { log } from '../platform/log'
import { chatFolder } from '../sessions/chat'
import { askCodexUsage } from '../sessions/codex/usage'
import { askCopilotUsage, COPILOT_USAGE_TIMEOUT_MS } from '../sessions/copilot/usage'
import { PromptQueue } from '../sessions/input'
import type { SdkClient, SdkQueryHandle } from '../sessions/sdkClient'
import { SDK_DELIVERY } from '../setups/argv'
import { sessionSetupOptions } from '../setups/options'
import type { RunFiles } from '../setups/runFiles'

/** Slice 49, P12: the whole runless ask, start included, may take this long. */
export const USAGE_ONLY_TIMEOUT_MS = 20_000

/** Slice 76a (B1.3): `windows` is already parsed (a Codex account's `account/rateLimits/read`); the meter does not run `parseUsage` on it. */
export type UsageCallOutcome = { kind: 'value'; value: unknown } | { kind: 'windows'; windows: UsageWindow[] } | { kind: 'failed' } | { kind: 'timeout' }

export interface UsageRunDeps {
  sdk: SdkClient
  claudePath: string
  getAccount(id: AccountId): Account | undefined
  loginShellPath?(): Promise<string | undefined>
  runFiles: RunFiles
  timeoutMs?: number
  /** Default: `chatFolder()`, a folder of Claunes' own. */
  cwd?: () => string
  /** Slice 76a (B1.2): one short `codex app-server` per ask of a Codex account. Without it a Codex account is `failed` and nothing starts. */
  connectCodex?: (account: Account) => CodexConnection
  /** Slice 81a (B1.4): one short Copilot runtime per ask of a Copilot account. Without it a Copilot account is `failed` and nothing starts. */
  openCopilot?: (account: Account) => CopilotAccountClient
  /** The app version, sent to Codex as `clientInfo.version`. */
  appVersion?: string
}

/**
 * Slice 49, B1: the plan usage of an account that has no live run. One short `claude` process under the account's login, bare like a
 * title run (the account env and the telemetry override; no setup, plugin or server) and given NO prompt: it answers the usage control
 * request (`docs/SDK-FACTS.md`, slice 49a probe), writes no transcript, and is closed at once. Never throws; never logs the answer.
 */
export async function askUsageOnce(deps: UsageRunDeps, accountId: AccountId): Promise<UsageCallOutcome> {
  const startedAt = Date.now()
  const account = deps.getAccount(accountId)
  // Slice 76a (B1.2): a Codex account is asked through a short `codex app-server`, never through `claude`.
  if (account && !account.deletedAt && isCodexAccount(account) && deps.connectCodex) {
    const outcome = await askCodexUsage(deps.connectCodex, account, deps.appVersion ?? '0.0.0', deps.timeoutMs)
    log('debug', 'usage', 'runless usage ask', { accountId, outcome: outcome.kind, ms: Date.now() - startedAt })
    return outcome
  }
  // Slice 81a (B1.4): a Copilot account is asked through a short Copilot runtime, never through `claude`.
  if (account && !account.deletedAt && isCopilotAccount(account) && deps.openCopilot) {
    const outcome = await askCopilotUsage(deps.openCopilot, account, deps.timeoutMs ?? COPILOT_USAGE_TIMEOUT_MS)
    log('debug', 'usage', 'runless usage ask', { accountId, outcome: outcome.kind, ms: Date.now() - startedAt })
    return outcome
  }
  // Slice 66, B7.3 and slice 70, B7.3: a Copilot account (and a Codex account without a connector) has no `claude` login to ask; nothing is started for it.
  // Slice 186b (B7.5): a local model account has no plan and no usage; nothing is started for it either.
  if (!account || account.deletedAt || isCodexAccount(account) || isCopilotAccount(account) || isLocalAccount(account)) {
    log('debug', 'usage', 'runless usage ask', { accountId, outcome: 'failed', ms: 0 })
    return { kind: 'failed' }
  }
  const queue = new PromptQueue() // never pushed to
  const abort = new AbortController()
  const sessionId = randomUUID() // the CLI refuses an id that is not a UUID (docs/SDK-FACTS.md, slice 49a)
  const runId = `usage-${sessionId}` // the key of the run folder (decision 80)
  let run: SdkQueryHandle | undefined
  let timer: NodeJS.Timeout | undefined
  let finished = false

  const ask = async (): Promise<UsageCallOutcome> => {
    let loginShellPath: string | undefined
    try {
      loginShellPath = await deps.loginShellPath?.()
    } catch {
      loginShellPath = undefined
    }
    if (finished) return { kind: 'failed' }
    const options: Options = {
      cwd: deps.cwd?.() ?? chatFolder(),
      // Decision 63: the account's env and the telemetry override only; no setup, plugin or server starts for a usage ask.
      ...sessionSetupOptions({
        purpose: 'title',
        profile: { id: '', sharedItems: [], telemetryEnabled: false },
        account,
        sourceDir: '',
        setupDir: '',
        readJson: () => undefined,
        mcpConfigs: () => ({}),
        base: process.env,
        loginShellPath,
        sessionId: runId,
        runFiles: deps.runFiles
      }),
      pathToClaudeCodeExecutable: deps.claudePath,
      ...SDK_DELIVERY,
      permissionMode: 'dontAsk',
      tools: [],
      persistSession: false,
      sessionId,
      abortController: abort
    }
    run = deps.sdk.start({ prompt: queue, options })
    if (finished) return { kind: 'failed' }
    if (!run.usage) return { kind: 'failed' }
    return { kind: 'value', value: await run.usage() }
  }

  let outcome: UsageCallOutcome
  try {
    const timeout = new Promise<UsageCallOutcome>((resolve) => {
      timer = setTimeout(() => resolve({ kind: 'timeout' }), deps.timeoutMs ?? USAGE_ONLY_TIMEOUT_MS)
    })
    outcome = await Promise.race([ask().catch((): UsageCallOutcome => ({ kind: 'failed' })), timeout])
  } catch {
    outcome = { kind: 'failed' }
  } finally {
    finished = true
    if (timer) clearTimeout(timer)
    queue.close()
    try {
      run?.close()
    } catch (error) {
      log('debug', 'usage', 'runless usage run close failed', { error: error instanceof Error ? error.message : String(error) })
    }
    abort.abort()
    deps.runFiles.remove(runId) // decision 80: the settings file of the run goes with the process
  }
  log('debug', 'usage', 'runless usage ask', { accountId, outcome: outcome.kind, ms: Date.now() - startedAt })
  return outcome
}
