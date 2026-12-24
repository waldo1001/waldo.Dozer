import { join } from 'node:path'
import { vi } from 'vitest'
import type { OperatorProvidersDeps } from '../src/main/operators/providers/port'
import { createReachActions, type ReachActions } from '../src/main/operators/reach/actions'
import type { SessionManager } from '../src/main/sessions/manager'
import { operatorOfPath } from '../src/shared/operators'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'
import { NOW, makeWorld, type World } from './reachHelpers'

/**
 * Slice 214a: the world of the reach tests (operator `Tank` in `w.work`, spaces alpha and beta) plus a Codex and a Copilot profile, memory in a temp
 * folder, and the dependencies of the provider port. With a `holder` the reach actions are bound to the real session manager (cards, starts);
 * without one they are the scripted ones of `makeWorld`. Temp dirs and Test-* names only.
 */
export interface ProviderWorld {
  w: World
  deps: OperatorProvidersDeps
  memoryRoot: string
  memoryChanged: ReturnType<typeof vi.fn>
  /** The memory folder of the operator `op1`. */
  memoryDir: string
  /** Moves the operator to `px` (Codex), `pk` (Copilot) or `p1` (Claude). */
  moveTo(profileId: 'px' | 'pk' | 'p1'): Promise<void>
}

export async function makeProviderWorld(options: { holder?: { manager?: SessionManager }; keepMemory?: boolean } = {}): Promise<ProviderWorld> {
  const w = await makeWorld()
  w.accounts.push(
    makeAccount({ id: 'ax', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/ax/codex', provider: 'codex' }),
    makeAccount({ id: 'ak', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/ak/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
  )
  w.profiles.push(makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'ax' }), makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'ak' }))
  if (options.keepMemory !== false) w.store.patch('op1', { keepMemory: true })
  const memoryRoot = join(w.root, 'mem')
  const memoryChanged = vi.fn()
  const holder = options.holder
  let bound: ReachActions | undefined
  const actions = (): ReachActions => {
    if (!holder) return w.actions
    bound ??= createReachActions({
      operators: { ofSession: (sessionId) => operatorOfPath(w.store.list(), holder.manager!.list().find((s) => s.id === sessionId)?.projectPath ?? ''), service: w.service },
      targets: w.targets,
      store: w.schedules,
      now: () => NOW,
      summaryOf: (id) => holder.manager!.list().find((s) => s.id === id),
      ask: (sessionId, toolName, input, opts) => holder.manager!.askCard(sessionId, toolName, input, opts),
      onSchedulesChanged: () => (w.changed as unknown as () => void)(),
      settings: () => w.settings,
      openStarted: (operatorId) => holder.manager!.openStartedByOperator(operatorId).length,
      startFromOperator: (starterId, operatorId, input, signal) => holder.manager!.startFromOperator(starterId, operatorId, input as never, signal)
    })
    return bound
  }
  const deps: OperatorProvidersDeps = { operators: () => w.store.list(), memoryDirOf: (id) => join(memoryRoot, id), onMemoryChanged: memoryChanged, actions, now: () => NOW }
  return {
    w,
    deps,
    memoryRoot,
    memoryChanged,
    memoryDir: join(memoryRoot, 'op1'),
    async moveTo(profileId) {
      const result = await w.service.update('op1', { profileId })
      if (!result.ok) throw new Error(result.error)
    }
  }
}
