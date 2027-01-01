import { statSync } from 'node:fs'
import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { sessionsRepo } from '../db'
import { emitEvent } from '../ipc/registry'
import { getProfileStore } from '../profiles/instance'
import { paths } from '../platform/paths'
import { scheduleRuntime } from '../schedules/instance'
import type { AssistantPort } from '../sessions/manager'
import { sessionManager } from '../sessions/singleton'
import { spacesService } from '../spaces/instance'
import { createAssistantActions, type AssistantActions } from './actions'
import { assistantServer } from './server'
import { readAssistantAccount, writeAssistantAccount } from './store'
import { createAssistantService, type AssistantService } from './service'
import type { TargetDeps } from './targets'

/** Slice 152c (C5): the one Assistant service of the app run, built on first use (the session manager is reached lazily). */

export const assistantFile = (): string => join(paths.home(), 'assistant.json')

let service: AssistantService | undefined

export function assistantService(): AssistantService {
  service ??= createAssistantService({
    manager: () => sessionManager(),
    getAccount: (id) => getProfileStore().getAccount(id),
    readAccountId: () => readAssistantAccount(assistantFile()),
    writeAccountId: (id) => writeAssistantAccount(assistantFile(), id)
  })
  return service
}

/** Slice 152d (D2): what the Assistant may name, read from the running app on each call: the spaces, the profiles and their accounts. */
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

let actions: AssistantActions | undefined

/** The actions behind the six tools, built on first use (the schedule runtime and the manager are reached lazily). */
function assistantActions(): AssistantActions {
  actions ??= (() => {
    const runtime = scheduleRuntime()
    return createAssistantActions({
      targets: targetDeps(),
      store: runtime.store,
      now: () => new Date(),
      summaryOf: (id) => sessionsRepo.get(id),
      ask: (sessionId, toolName, input, opts) => sessionManager().askCard(sessionId, toolName, input, opts),
      // The Scheduled section follows a schedule the Assistant made or changed, as it does for the link tools.
      onChanged: () => void runtime.api.list().then((views) => emitEvent(() => BrowserWindow.getAllWindows(), 'schedules:changed', views)),
      startFromAssistant: (assistantId, input, signal) => sessionManager().startFromAssistant(assistantId, input as never, signal),
      // Slice 258g (B10.6): the lists of another computer.
      otherSpacesLine: () => sessionManager().otherSpacesLine(),
      listOn: (method, computer, signal) => sessionManager().listOn(method, computer, signal)
    })
  })()
  return actions
}

/** Slice 152d (D1): what the session manager is given: one server per Assistant launch, and the targets `start_session` resolves. */
export function assistantPort(): AssistantPort {
  return { serverFor: (sessionId) => assistantServer(assistantActions(), sessionId), targets: () => targetDeps() }
}
