import { BrowserWindow } from 'electron'
import { emitEvent } from '../ipc/registry'
import { bundledClaudePath } from '../platform/cli'
import { SessionManager } from './manager'
import { getProfile } from './profileLookup'
import { InMemorySessionRepository } from './repository'
import { realSdkClient } from './sdkClient'

let manager: SessionManager | undefined

/** The one session manager of the app, created on first use so importing this module has no side effects. */
export function sessionManager(): SessionManager {
  manager ??= new SessionManager({
    sdk: realSdkClient,
    getProfile,
    // Slice 08 swaps in the database-backed repository.
    repository: new InMemorySessionRepository(),
    emit: (event, payload) => emitEvent(() => BrowserWindow.getAllWindows(), event, payload),
    claudePath: bundledClaudePath()
    // TODO(slice 02): loginShellPath: getLoginShellPath
  })
  return manager
}
