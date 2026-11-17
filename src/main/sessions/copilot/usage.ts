import type { Account, UsageWindow } from '../../../shared/contracts'
import { stopCopilotClient } from '../../copilot/client'
import type { CopilotAccountClient } from '../../copilot/connection'
import { log } from '../../platform/log'
import type { UsageCallOutcome } from '../../usage/usageRun'

/**
 * Slice 81a, B1 and B2 (P1 to P5): the plan usage of a Copilot account. `client.rpc.account.getQuota({})` answers `{ quotaSnapshots: { [type]: snapshot } }`;
 * only the `premium_interactions` snapshot is shown, as one window with the percent used (docs/COPILOT-FACTS.md, L-4). Nothing here reads or writes
 * the account's Copilot home.
 */
/** P3: the short runtime of an idle ask gets this long in total (the start of the runtime is slow), like slice 70's login check. */
export const COPILOT_USAGE_TIMEOUT_MS = 30_000
/** B2.2: a running session asks at most once in this window. */
export const COPILOT_QUOTA_MIN_INTERVAL_MS = 60_000
export const COPILOT_PREMIUM_KEY = 'copilot_premium'
/** P2: a reset date that is not further away than this is the call's own time (the probe saw that) and is not shown. */
const MIN_RESET_AHEAD_MS = 60_000

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The `premium_interactions` snapshot of an answer (or of the `quotaSnapshots` map itself). */
function premiumOf(answer: unknown): Record<string, unknown> | null {
  if (!isObject(answer)) return null
  const map = isObject(answer['quotaSnapshots']) ? answer['quotaSnapshots'] : answer
  const snapshot = map['premium_interactions']
  return isObject(snapshot) ? snapshot : null
}

/** B1.1: one window from the premium snapshot, or none. Every other quota type is ignored (P1). */
export function copilotWindows(answer: unknown, nowMs: number): UsageWindow[] {
  const premium = premiumOf(answer)
  const remaining = premium?.['remainingPercentage']
  if (!premium || typeof remaining !== 'number' || !Number.isFinite(remaining)) return []
  const reset = premium['resetDate']
  const resetMs = typeof reset === 'string' ? Date.parse(reset) : Number.NaN
  return [
    {
      key: COPILOT_PREMIUM_KEY,
      label: 'Premium',
      percent: Math.max(0, 100 - remaining),
      resetsAt: Number.isFinite(resetMs) && resetMs > nowMs + MIN_RESET_AHEAD_MS ? new Date(resetMs).toISOString() : null
    }
  ]
}

/** B1.2: an unlimited premium entitlement has no plan limits. */
export function isUnlimitedQuota(answer: unknown): boolean {
  const premium = premiumOf(answer)
  return premium !== null && (premium['isUnlimitedEntitlement'] === true || premium['entitlementRequests'] === -1)
}

/**
 * B1.3: the usage of an account without a live session: one short runtime (start, `account.getQuota`, stop), 30 s in total. Never throws; the answer is
 * never logged.
 */
export async function askCopilotUsage(open: (account: Account) => CopilotAccountClient, account: Account, timeoutMs: number = COPILOT_USAGE_TIMEOUT_MS): Promise<UsageCallOutcome> {
  let client: CopilotAccountClient | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<UsageCallOutcome>((resolve) => {
      timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs)
    })
    const ask = async (): Promise<UsageCallOutcome> => {
      client = open(account)
      await client.start()
      const answer: unknown = await client.rpc.account.getQuota({})
      if (isUnlimitedQuota(answer)) return { kind: 'value', value: { rate_limits_available: false } } // the existing "no plan limits" path of the meter
      return { kind: 'windows', windows: copilotWindows(answer, Date.now()) }
    }
    return await Promise.race([
      ask().catch((error: unknown): UsageCallOutcome => {
        log('debug', 'usage', 'copilot usage ask failed', { accountId: account.id, error: error instanceof Error ? error.message : String(error) })
        return { kind: 'failed' }
      }),
      timeout
    ])
  } catch (error) {
    log('debug', 'usage', 'copilot usage ask failed', { accountId: account.id, error: error instanceof Error ? error.message : String(error) })
    return { kind: 'failed' }
  } finally {
    if (timer) clearTimeout(timer)
    if (client) await stopCopilotClient(client)
  }
}
