import { toCommandRows } from '../../shared/slashCommands'
import type { CommandRow } from '../../shared/contracts'
import { log } from '../platform/log'
import type { SdkQueryHandle } from './sdkClient'

/** Decision 279 (P12): the whole list-only run, and the longest wait for a server that is still `pending`. */
export const COMMAND_LIST_TIMEOUT_MS = 45_000
const POLL_MS = 500

export interface CommandListDeps {
  run: Pick<SdkQueryHandle, 'supportedCommands' | 'mcpServerStatus' | 'close'>
  onRows(rows: CommandRow[]): void
  onFailed(reason: string): void
  sleep(ms: number): Promise<void>
  now(): number
  /** `runFiles.remove(id)`. */
  cleanup(): void
}

const TIMED_OUT: unique symbol = Symbol('timed out')
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/**
 * Slice 42, B4. On a process whose prompt never yields: read the list, wait for the MCP servers to leave `pending` (their prompts
 * arrive only after they connect, docs/SDK-FACTS.md), read it again. A failure before the first read is `onFailed`; after it, the rows
 * stay and the reason goes to the debug log. The reason never leaves the log. Always closes the run and removes its files.
 */
export async function runCommandList(deps: CommandListDeps): Promise<void> {
  const started = deps.now()
  const limit = deps.sleep(COMMAND_LIST_TIMEOUT_MS).then((): typeof TIMED_OUT => TIMED_OUT)
  const within = <T>(call: Promise<T>): Promise<T | typeof TIMED_OUT> => Promise.race([call, limit])
  let gotRows = false
  const fail = (reason: string): void => {
    if (gotRows) log('debug', 'sessions', 'command list ended early', { reason })
    else deps.onFailed(reason)
  }
  try {
    const first = await within(deps.run.supportedCommands())
    if (first === TIMED_OUT) return fail(`the list did not arrive within ${COMMAND_LIST_TIMEOUT_MS / 1000} s`)
    deps.onRows(toCommandRows(first))
    gotRows = true

    while (deps.now() - started < COMMAND_LIST_TIMEOUT_MS) {
      const servers = await within(deps.run.mcpServerStatus().catch(() => null))
      if (servers === TIMED_OUT || servers === null || !servers.some((s) => s.status === 'pending')) break
      await deps.sleep(POLL_MS)
    }

    const second = await within(deps.run.supportedCommands())
    if (second === TIMED_OUT) return fail('the second read did not arrive in time')
    deps.onRows(toCommandRows(second))
  } catch (error) {
    fail(messageOf(error))
  } finally {
    try {
      deps.run.close()
    } catch (error) {
      log('debug', 'sessions', 'command list close failed', { error: messageOf(error) })
    }
    try {
      deps.cleanup()
    } catch (error) {
      log('debug', 'sessions', 'command list cleanup failed', { error: messageOf(error) })
    }
  }
}
