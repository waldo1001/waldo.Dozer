import type { Account, UsageWindow } from '../../../shared/contracts'
import type { CodexConnection } from '../../codex/connection'
import { codexHandshake, createRpcPeer } from '../../codex/rpc'
import { log } from '../../platform/log'
import type { UsageCallOutcome } from '../../usage/usageRun'

/**
 * Slice 76a, B1 (decisions 799-802): the usage of a Codex account. `account/rateLimits/read` (idle account) and `account/rateLimits/updated` (a running
 * session) both carry a rate-limit snapshot: `primary` and `secondary` windows (`usedPercent`, `windowDurationMins`, `resetsAt` in Unix seconds),
 * `credits`, ... (CODEX-FACTS L-3). Go has one 30-day window. Nothing here reads or writes the account's Codex home.
 */
export const CODEX_USAGE_TIMEOUT_MS = 20_000

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** P1 (decision 799): the label of a window from its length in minutes. */
export function windowLabel(minutes: number): string {
  if (minutes === 300) return '5-hour'
  if (minutes === 1440) return 'Daily'
  if (minutes === 10080) return 'Weekly'
  if (minutes === 43200) return 'Monthly'
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}-day`
  return `${Math.max(1, Math.floor(minutes / 60))}-hour`
}

function windowOf(key: string, raw: unknown): UsageWindow | undefined {
  if (!isObject(raw)) return undefined
  const used = raw['usedPercent']
  if (typeof used !== 'number' || !Number.isFinite(used)) return undefined
  const minutes = raw['windowDurationMins']
  const resets = raw['resetsAt']
  return {
    key,
    label: typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 ? windowLabel(minutes) : key === 'codex_primary' ? 'Usage' : 'Secondary',
    percent: used,
    resetsAt: typeof resets === 'number' && Number.isFinite(resets) ? new Date(resets * 1000).toISOString() : null
  }
}

/** The snapshot of an answer: `account/rateLimits/read` answers `{ rateLimits, rateLimitsByLimitId }`, the update `{ rateLimits }`. */
const snapshotOf = (raw: unknown): unknown => (isObject(raw) && isObject(raw['rateLimits']) ? raw['rateLimits'] : raw)

/** B1.1: `primary` then `secondary`, each only when it has `usedPercent`. */
export function codexWindows(snapshot: unknown): UsageWindow[] {
  const snap = snapshotOf(snapshot)
  if (!isObject(snap)) return []
  return [windowOf('codex_primary', snap['primary']), windowOf('codex_secondary', snap['secondary'])].filter((w): w is UsageWindow => w !== undefined)
}

/** B1.5 (P3, decision 801): an unlimited login has no plan limits. */
export function isUnlimited(snapshot: unknown): boolean {
  const snap = snapshotOf(snapshot)
  return isObject(snap) && isObject(snap['credits']) && snap['credits']['unlimited'] === true
}

/** B1.4 (P2): `account/rateLimits/updated` is sparse. A field the update leaves out (or sends as null) keeps its value; objects merge field by field. */
export function mergeRateLimits(prev: unknown, update: unknown): unknown {
  const next = snapshotOf(update)
  if (!isObject(next)) return prev
  if (!isObject(prev)) return next
  const merged: Record<string, unknown> = { ...prev }
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined || value === null) continue
    merged[key] = isObject(value) && isObject(merged[key]) ? mergeRateLimits(merged[key], value) : value
  }
  return merged
}

/**
 * B1.2: the usage of an account without a live session: one short `codex app-server` (the `createCodexModels` pattern: connect, handshake, one
 * request, stop), `account/rateLimits/read {}`. Logged out (-32600) or any other error is `failed`; never throws, never logs the answer.
 */
export async function askCodexUsage(connect: (account: Account) => CodexConnection, account: Account, version: string, timeoutMs = CODEX_USAGE_TIMEOUT_MS): Promise<UsageCallOutcome> {
  let connection: CodexConnection | undefined
  try {
    connection = connect(account)
    const peer = createRpcPeer(connection.transport, { defaultTimeoutMs: timeoutMs })
    await codexHandshake(peer, { version, experimentalApi: true })
    const answer = await peer.request<unknown>('account/rateLimits/read', {}, { timeoutMs })
    if (isUnlimited(answer)) return { kind: 'value', value: { rate_limits_available: false } } // the existing "no plan limits" path of the meter
    return { kind: 'windows', windows: codexWindows(answer) }
  } catch (error) {
    log('debug', 'usage', 'codex usage ask failed', { accountId: account.id, error: error instanceof Error ? error.message : String(error) })
    return { kind: 'failed' }
  } finally {
    await connection?.stop().catch((error: unknown) => log('warn', 'codex', 'stopping the usage app-server failed', { error: String(error) }))
  }
}
