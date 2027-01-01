import { statSync } from 'node:fs'
import { BrowserWindow } from 'electron'
import { appSettings } from '../../appSettings/instance'
import type { TargetDeps } from '../../assistant/targets'
import { sessionsRepo } from '../../db'
import { emitEvent } from '../../ipc/registry'
import { log } from '../../platform/log'
import { getProfileStore } from '../../profiles/instance'
import { scheduleRuntime } from '../../schedules/instance'
import { sessionManager } from '../../sessions/singleton'
import { spacesService } from '../../spaces/instance'
import { operatorOfPath } from '../../../shared/operators'
import { remoteLinks } from '../../remote/peersInstance'
import { operatorStore } from '../instance'
import { operatorService } from '../runtime'
import { createReachActions, type ReachActions } from './actions'
import { pauseOperatorSchedules } from './pause'
import { createOperatorReachPort, type OperatorReachPort } from './port'

/** Slice 212: the reach of operators in the running app, built on first use (the session manager and the schedule runtime are reached lazily). */

function targetDeps(): TargetDeps {
  return {
    spaces: () => spacesService().list(),
    profiles: () => getProfileStore().list(),
    getAccount: (id) => getProfileStore().getAccount(id),
    isDirectory: (path) => {
      try {
        return statSync(path).isDirectory()
      } catch {
        return false
      }
    }
  }
}

/** `schedules:changed` with every schedule, as the schedule runtime sends it. */
function announceSchedules(): void {
  void scheduleRuntime()
    .api.list()
    .then((views) => emitEvent(() => BrowserWindow.getAllWindows(), 'schedules:changed', views))
}

let actions: ReachActions | undefined

/** Slice 214a (B4.2): the same actions, for the tools of a Codex or Copilot conversation. */
export function reachActions(): ReachActions {
  actions ??= createReachActions({
    operators: {
      ofSession: (sessionId) => {
        const summary = sessionsRepo.get(sessionId)
        return summary ? operatorOfPath(operatorStore().list(), summary.projectPath) : undefined
      },
      service: operatorService()
    },
    targets: targetDeps(),
    store: scheduleRuntime().store,
    now: () => new Date(),
    summaryOf: (id) => sessionsRepo.get(id),
    ask: (sessionId, toolName, input, opts) => sessionManager().askCard(sessionId, toolName, input, opts),
    onSchedulesChanged: announceSchedules,
    settings: () => appSettings(),
    openStarted: (operatorId) => sessionManager().openStartedByOperator(operatorId).length,
    startFromOperator: (starterId, operatorId, input, signal) => sessionManager().startFromOperator(starterId, operatorId, input as never, signal),
    // Slice 258g (B10.2, B10.3): spaces of another computer.
    findComputer: (name) => remoteLinks().find(name),
    targetOn: (computer, space, signal) => sessionManager().targetOn(computer, { space }, signal)
  })
  return actions
}

/** Slice 212 (B2.1): what the session manager is given. */
export function operatorReachPort(): OperatorReachPort {
  return createOperatorReachPort({
    operators: () => operatorStore().list(),
    actions: () => reachActions(),
    setAlwaysAllow: (operatorId, path, on, computer) => {
      operatorService()
        .setAlwaysAllow(operatorId, path, on, computer)
        .catch((error: unknown) => log('warn', 'operators', 'saving Always allow for a space failed', { operatorId, error: String(error) }))
    },
    settings: () => appSettings()
  })
}

/** Slice 212 (B1.4, P11): Remove pauses the schedules of the operator and sends one `schedules:changed` when any changed. */
export function pauseSchedulesOf(operatorId: string): void {
  if (pauseOperatorSchedules(scheduleRuntime().store, operatorId) > 0) announceSchedules()
}

/** Slice 212 (B1.2): the user's spaces, for `addSpace`. */
export const spacesOfUser = (): ReturnType<TargetDeps['spaces']> => spacesService().list()
