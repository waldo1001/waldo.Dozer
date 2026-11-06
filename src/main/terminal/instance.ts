import { join } from 'node:path'
import { BrowserWindow } from 'electron'
import { emitEvent } from '../ipc/registry'
import { paths } from '../platform/paths'
import { getProfileStore } from '../profiles/instance'
import { getLoginShellPath } from '../profiles/loginShell'
import { isChatPath } from '../../shared/chat'
import { chatFolder } from '../sessions/chat'
import { sessionManager } from '../sessions/singleton'
import { realSpawnPty } from './ptyHost'
import { createTerminalService, type TerminalService } from './service'

let service: TerminalService | undefined

/** The one terminal service of the app (slice 24a), created on first use so importing this module has no side effects. */
export function terminalService(): TerminalService {
  service ??= createTerminalService({
    spawnPty: realSpawnPty,
    sessions: () => sessionManager().list(),
    isChat: (path) => isChatPath(path, chatFolder()),
    profileAccountId: (profileId) => getProfileStore().get(profileId)?.accountId ?? undefined,
    getAccount: (id) => getProfileStore().getAccount(id),
    loginShellPath: getLoginShellPath,
    base: process.env,
    initDir: join(paths.home(), 'terminal', 'init'),
    emit: (event, payload) => emitEvent(() => BrowserWindow.getAllWindows(), event, payload)
  })
  return service
}

/** For `endShellsOnQuit`: the running service, or null when no shell was ever asked for. */
export function runningTerminalService(): TerminalService | null {
  return service ?? null
}
